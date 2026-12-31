import { cloneElement, useLayoutEffect, useState, type HTMLAttributes, type ReactElement, type ReactNode, type Ref } from 'react';
import {
  autoUpdate, flip, FloatingDelayGroup, FloatingPortal, hide, offset, safePolygon, shift,
  useClick, useDelayGroup, useDismiss, useFloating, useFocus, useHover, useInteractions, useMergeRefs, useRole,
} from '@floating-ui/react';

type TriggerProps = HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement>; 'data-hint'?: string };
interface TooltipProps {
  content?: string;
  children: ReactElement<TriggerProps>;
  /** 독립된 읽기 전용 힌트에만 Tab 지점을 추가한다. 버튼·링크는 자체 포커스를 쓴다. */
  focusable?: boolean;
  /**
   * 말줄임(`truncate`·`line-clamp-*`)한 자식의 전체 글자. 실제로 잘렸을 때만 힌트가 생기고, 그때만 Tab 지점이 된다(링크·버튼은 자기 포커스).
   * 다 보이는 글자에 같은 글자의 힌트를 띄우지 않는다(DESIGN.md §7).
   * 자식이 링크·버튼이고 그 안의 일부 글자만 잘리면, 잘리는 요소에 `data-overflow`를 단다. 그 요소들 중 하나라도 잘리면 힌트가 생긴다.
   * 글자만 자를 때는 아래 `Truncate`가 이 모드를 감싼다.
   */
  overflow?: boolean;
  /** 위에 두면 이웃을 가리는 자리만 옆(메뉴 항목)이나 아래(펼친 로그의 값)로 연다. */
  placement?: 'top' | 'left' | 'bottom';
}

export function TooltipProvider({ children }: { children: ReactNode }) {
  return <FloatingDelayGroup delay={{ open: 400, close: 100 }}>{children}</FloatingDelayGroup>;
}

/** DOM 래퍼를 추가하지 않아 표 셀·말줄임·flex 배치를 유지한다. */
export function Tooltip({ content, children, focusable = false, overflow = false, placement = 'top' }: TooltipProps) {
  return content ? <TooltipHint content={content} focusable={focusable} overflow={overflow} placement={placement}>{children}</TooltipHint> : children;
}

const CLAMP = { 1: 'block truncate', 2: 'line-clamp-2 wrap-anywhere', 3: 'line-clamp-3 wrap-anywhere' } as const;

/**
 * 잘림 복구 도우미. 글자를 `lines`줄로 자르고, 실제로 잘렸을 때만 전체 글자 힌트를 붙인다. 그 힌트는 마우스 hover,
 * 키보드 포커스(잘린 글자가 Tab 지점이 된다), 터치 탭으로 열린다. 다 보이면 힌트도 Tab 지점도 없다.
 * 행의 주인공(이름, 오류 문장)은 자르지 말고 줄을 바꾼다(`wrap-anywhere`). 한 줄로 둘 보조 값(IP, 만든 사람, 엔드포인트)에 쓴다.
 * 링크·버튼 안의 글자는 이것 대신 링크를 `<Tooltip content overflow>`로 감싸고 잘리는 글자에 `data-overflow`를 단다(Tab 지점이 겹치지 않게).
 */
export function Truncate({ text, lines = 1, as: Tag = 'span', className = '' }: {
  text: string;
  lines?: keyof typeof CLAMP;
  as?: 'span' | 'p';
  className?: string;
}) {
  return <Tooltip content={text} overflow><Tag className={`min-w-0 ${CLAMP[lines]} ${className}`}>{text}</Tag></Tooltip>;
}

/** 기본으로 포커스를 받는 요소. 이런 자식에는 Tab 지점을 더하지 않는다. */
const NATIVE_FOCUS = 'a[href], button, input, select, textarea, summary, [contenteditable="true"]';

/**
 * 요소의 글자가 상자를 넘쳤는가. 크기 변화와 웹 글꼴 로드 뒤에 다시 잰다(글꼴이 바뀌면 상자는 그대로여도 글자 폭이 바뀐다).
 * `overflow`가 아니면 늘 잘린 것으로 본다(힌트가 늘 있다).
 */
function useTruncated(el: HTMLElement | null, enabled: boolean, content: string) {
  const [state, setState] = useState({ truncated: false, native: false });
  useLayoutEffect(() => {
    if (!enabled || !el) return;
    // 링크·버튼 안의 글자는 그 링크·버튼이 포커스를 갖는다. 안쪽 글자에 Tab 지점을 또 만들면 대화형 요소가 겹친다.
    const native = el.matches(NATIVE_FOCUS) || el.parentElement?.closest('a[href], button') != null;
    const marked = [...el.querySelectorAll<HTMLElement>('[data-overflow]')];
    const targets = marked.length > 0 ? marked : [el];
    const check = () => {
      const truncated = targets.some((target) => target.scrollWidth > target.clientWidth || target.scrollHeight > target.clientHeight);
      setState((prev) => prev.truncated === truncated && prev.native === native ? prev : { truncated, native });
    };
    check();
    const observer = new ResizeObserver(check);
    for (const target of new Set([el, ...targets])) observer.observe(target);
    void document.fonts?.ready.then(check);
    return () => observer.disconnect();
  }, [el, enabled, content]);
  return enabled ? state : { truncated: true, native: false };
}

/** 모달 밖에서 모달 안으로 들어온 포커스인가: 모달이 열리며 옮긴 첫 포커스다(모달은 Tab을 가두므로 다른 길이 없다). */
function focusEnteredModal(event?: Event) {
  if (!(event instanceof FocusEvent) || !(event.target instanceof Element)) return false;
  const modal = event.target.closest('dialog, [aria-modal="true"]');
  return modal !== null && !(event.relatedTarget instanceof Node && modal.contains(event.relatedTarget));
}

function TooltipHint({ content, children, focusable, overflow, placement }: Required<Omit<TooltipProps, 'content'>> & { content: string }) {
  const [open, setOpen] = useState(false);
  const { refs: { setReference, setFloating }, elements, floatingStyles, context, middlewareData } = useFloating<HTMLElement>({
    open,
    onOpenChange: (nextOpen, event) => {
      // 모달이 열리며 첫 조작(닫기 버튼)에 옮겨 준 포커스는 사용자가 고른 것이 아니다. 거기서 힌트를 열면 첫 Escape가
      // 대화 상자 대신 힌트를 닫았다(2026-12-06 점검). 모달 안에서 Tab으로 옮긴 포커스는 그대로 연다.
      if (nextOpen && focusEnteredModal(event)) return;
      // Escape는 힌트만 닫는다. 네이티브 dialog의 기본 닫기도 막아야 한다.
      if (!nextOpen && event instanceof KeyboardEvent && event.key === 'Escape') event.preventDefault();
      setOpen(nextOpen);
    },
    placement,
    strategy: 'fixed',
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 }), hide()],
    whileElementsMounted: autoUpdate,
  });
  const element = elements.domReference as HTMLElement | null;
  const { truncated: active, native } = useTruncated(element, overflow, content);
  // 잘린 읽기 전용 글자는 Tab 지점이 된다. 링크·버튼은 자기 포커스로 힌트를 연다.
  const hint = focusable || (overflow && active && !native);
  const { delay } = useDelayGroup(context);
  const hover = useHover(context, { enabled: active, delay, move: false, mouseOnly: true, handleClose: safePolygon() });
  const focus = useFocus(context, { enabled: active });
  // 터치에는 hover가 없다. 읽기 전용 힌트는 탭으로 열고 닫는다(마우스는 hover가 맡는다). 링크·버튼은 누르면 제 동작을 한다.
  const click = useClick(context, { enabled: hint, ignoreMouse: true, keyboardHandlers: false });
  const dismiss = useDismiss(context, { referencePress: !hint, referencePressEvent: 'click', bubbles: { escapeKey: false } });
  const role = useRole(context, { role: 'tooltip' });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, click, dismiss, role]);
  const ref = useMergeRefs([setReference, children.props.ref]);
  const { 'aria-describedby': existingDescription, ...triggerProps } = children.props;
  const referenceProps = getReferenceProps({
    ...triggerProps,
    onClick(event: React.MouseEvent<HTMLElement>) {
      children.props.onClick?.(event);
      // 힌트를 연 탭은 거기서 끝난다: 행 링크 표(tableRowLink)가 같은 탭으로 행을 열지 않게 한다. 마우스 클릭은 그대로 행을 연다.
      // click은 PointerEvent라 누른 도구를 안다(모르는 옛 브라우저는 그대로 둔다).
      const pointer = (event.nativeEvent as PointerEvent).pointerType;
      if (hint && pointer && pointer !== 'mouse') event.preventDefault();
    },
    onFocus(event: React.FocusEvent<HTMLElement>) {
      children.props.onFocus?.(event);
      // hover 중 Escape로 닫은 뒤에도 새로 받은 키보드 포커스는 힌트를 연다.
      if (active && !event.defaultPrevented && event.currentTarget.matches(':focus-visible')) {
        context.onOpenChange(true, event.nativeEvent, 'focus');
      }
    },
  });
  // 힌트 글자가 트리거의 이름과 같으면(아이콘 버튼의 label, 접힌 라벨) 설명으로 다시 잇지 않는다: 낭독기가 같은 말을 두 번 읽었다.
  const name = element?.getAttribute('aria-label') ?? element?.textContent;
  const own = name?.trim() === content.trim() ? undefined : referenceProps['aria-describedby'];
  const describedBy = [...new Set([
    existingDescription, own,
  ].filter(Boolean).join(' ').split(/\s+/))].filter(Boolean).join(' ') || undefined;

  return <>
    {cloneElement(children, {
      ...referenceProps,
      ref,
      title: undefined,
      // 잘린 글자의 전체가 힌트로 열린다는 표시(e2e no-overflow의 잘림 검사가 읽는다).
      'data-hint': active ? '' : undefined,
      tabIndex: children.props.tabIndex ?? (hint ? 0 : undefined),
      'aria-describedby': describedBy,
    })}
    {open && active && <FloatingPortal root={elements.domReference?.closest('dialog') ?? undefined}>
      <div
        ref={setFloating}
        style={{ ...floatingStyles, visibility: middlewareData.hide?.referenceHidden ? 'hidden' : undefined }}
        className="z-tooltip max-h-[calc(100dvh-16px)] w-max max-w-[min(20rem,calc(100vw-16px))] overflow-y-auto overscroll-contain whitespace-pre-wrap break-words rounded-lg surface-float px-3 py-2 type-caption-stack text-text"
        {...getFloatingProps({ onClick: (event: React.MouseEvent) => event.stopPropagation() })}
      >{content}</div>
    </FloatingPortal>}
  </>;
}
