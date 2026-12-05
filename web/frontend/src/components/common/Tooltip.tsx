import { cloneElement, useLayoutEffect, useState, type HTMLAttributes, type ReactElement, type ReactNode, type Ref } from 'react';
import {
  autoUpdate, flip, FloatingDelayGroup, FloatingPortal, hide, offset, safePolygon, shift,
  useClick, useDelayGroup, useDismiss, useFloating, useFocus, useHover, useInteractions, useMergeRefs, useRole,
} from '@floating-ui/react';

type TriggerProps = HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement> };
interface TooltipProps {
  content?: string;
  children: ReactElement<TriggerProps>;
  /** 독립된 읽기 전용 힌트에만 Tab 지점을 추가한다. 버튼·링크는 자체 포커스를 쓴다. */
  focusable?: boolean;
  /**
   * 말줄임(`truncate`·`line-clamp-*`)한 자식의 전체 글자. 실제로 잘렸을 때만 힌트가 생기고, 그때만 Tab 지점이 된다(링크·버튼은 자기 포커스).
   * 다 보이는 글자에 같은 글자의 힌트를 띄우지 않는다(DESIGN.md §7).
   */
  overflow?: boolean;
}

export function TooltipProvider({ children }: { children: ReactNode }) {
  return <FloatingDelayGroup delay={{ open: 400, close: 100 }}>{children}</FloatingDelayGroup>;
}

/** DOM 래퍼를 추가하지 않아 표 셀·말줄임·flex 배치를 유지한다. */
export function Tooltip({ content, children, focusable = false, overflow = false }: TooltipProps) {
  return content ? <TooltipHint content={content} focusable={focusable} overflow={overflow}>{children}</TooltipHint> : children;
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
    const native = el.matches(NATIVE_FOCUS);
    const check = () => {
      const truncated = el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
      setState((prev) => prev.truncated === truncated && prev.native === native ? prev : { truncated, native });
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    void document.fonts?.ready.then(check);
    return () => observer.disconnect();
  }, [el, enabled, content]);
  return enabled ? state : { truncated: true, native: false };
}

function TooltipHint({ content, children, focusable, overflow }: Required<Omit<TooltipProps, 'content'>> & { content: string }) {
  const [open, setOpen] = useState(false);
  const { refs: { setReference, setFloating }, elements, floatingStyles, context, middlewareData } = useFloating<HTMLElement>({
    open,
    onOpenChange: (nextOpen, event) => {
      // Escape는 힌트만 닫는다. 네이티브 dialog의 기본 닫기도 막아야 한다.
      if (!nextOpen && event instanceof KeyboardEvent && event.key === 'Escape') event.preventDefault();
      setOpen(nextOpen);
    },
    placement: 'top',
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
  const describedBy = [...new Set([
    existingDescription, referenceProps['aria-describedby'],
  ].filter(Boolean).join(' ').split(/\s+/))].filter(Boolean).join(' ') || undefined;

  return <>
    {cloneElement(children, {
      ...referenceProps,
      ref,
      title: undefined,
      tabIndex: children.props.tabIndex ?? (hint ? 0 : undefined),
      'aria-describedby': describedBy,
    })}
    {open && active && <FloatingPortal root={elements.domReference?.closest('dialog') ?? undefined}>
      <div
        ref={setFloating}
        style={{ ...floatingStyles, visibility: middlewareData.hide?.referenceHidden ? 'hidden' : undefined }}
        className="z-tooltip max-h-[calc(100dvh-16px)] w-max max-w-[min(20rem,calc(100vw-16px))] overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-border bg-surface px-3 py-2 text-xs font-normal leading-5 text-text shadow-lg"
        {...getFloatingProps({ onClick: (event: React.MouseEvent) => event.stopPropagation() })}
      >{content}</div>
    </FloatingPortal>}
  </>;
}
