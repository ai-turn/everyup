import { useContext, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  autoUpdate, flip, FloatingFocusManager, FloatingPortal, offset, shift,
  useClick, useDismiss, useFloating, useInteractions, useListNavigation, useRole,
} from '@floating-ui/react';
import { Tooltip } from './Tooltip';
import { ControlDefaultsContext } from './controlSize';
import { useIsAdmin } from '../../contexts/AuthContext';
import { EllipsisVertical, type LucideIcon } from 'lucide-react';

export interface OverflowMenuItem {
  label: string;
  icon?: LucideIcon;
  /** 누르면 실행한다. `to`와 둘 중 하나. */
  onSelect?: () => void;
  /** 다른 화면으로 가는 항목. */
  to?: string;
  /** 파괴적 항목(삭제, 비활성화, 연결 해제). 글자가 붉다. 메뉴 끝에 둔다. */
  danger?: boolean;
  disabled?: boolean;
  /** 비활성인 이유. 툴팁과 스크린리더 설명으로 보인다. */
  disabledReason?: string;
}

/**
 * 상세 머리말의 `더보기` 메뉴(DESIGN.md §4.1 상세 헤더). 드물게 쓰는 조작과 파괴적 조작을 여기에 둔다 — 머리말에는 주 조작
 * 하나와 이 메뉴만 보인다. 버튼은 `IconButton`과 같은 40px(터치 44px) 정사각이다. 메뉴는 `role="menu"`이고 화살표로 옮기며
 * Esc나 바깥을 누르면 닫히고 포커스가 버튼으로 돌아온다.
 */
export function OverflowMenu({ items, label = '더보기', textTrigger }: {
  items: OverflowMenuItem[];
  label?: string;
  /** 아이콘 대신 `label`을 글자로 보이는 버튼. 연결 줄의 `연결 추가`처럼 문장 안의 조작에 쓴다. 값은 그 버튼의 클래스다. */
  textTrigger?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const listRef = useRef<(HTMLElement | null)[]>([]);
  const { refs: { setReference, setFloating }, floatingStyles, context, elements } = useFloating({
    open, onOpenChange: setOpen, placement: 'bottom-end', whileElementsMounted: autoUpdate,
    middleware: [offset(4), flip({ padding: 8 }), shift({ padding: 8 })],
  });
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([
    useClick(context), useDismiss(context), useRole(context, { role: 'menu' }),
    // 비활성 항목도 화살표로 멈춘다. 건너뛰면 그 이유(툴팁)를 키보드로는 볼 수 없다. 실행은 onClick이 막는다.
    useListNavigation(context, { listRef, activeIndex: active, onNavigate: setActive, loop: true, disabledIndices: [] }),
  ]);
  // 버튼 높이는 같은 줄의 다른 조작과 같다: 데스크톱 머리말(sm)은 32px, 본문은 40px. 터치 화면에서는 둘 다 44px이다.
  const size = useContext(ControlDefaultsContext).size ?? 'md';
  const reasonId = useId();
  // 더보기의 항목은 모두 바꾸는 조작이다. 읽기 전용 계정에게는 메뉴째 숨긴다(서버도 막는다).
  const isAdmin = useIsAdmin();
  if (items.length === 0 || !isAdmin) return null;
  // 고른 항목이 대화 상자를 열면, 닫힐 때 포커스가 사라진 메뉴 항목이 아니라 이 버튼으로 돌아오게 먼저 버튼에 둔다.
  const choose = (item: OverflowMenuItem) => { setOpen(false); (elements.domReference as HTMLElement | null)?.focus(); item.onSelect?.(); };
  // 항목 모서리는 메뉴 상자(8px)에서 테두리·안쪽 여백(5px)을 뺀 값에 가까운 4px이다(겹친 모서리가 나란하다).
  // 비활성은 흐린 글자(text-faint, 4.5:1) 하나다. 투명도를 낮추면 붉은 파괴 항목이 2.3:1까지 떨어져 이름부터 읽기 어려웠다.
  const itemClass = (item: OverflowMenuItem) => `flex min-h-11 w-full items-center gap-2 rounded-sm px-3 text-left type-control transition-colors sm:min-h-9 focus-visible:bg-surface-hover ${
    item.disabled ? 'cursor-not-allowed text-text-faint' : `hover:bg-surface-hover active:bg-surface-active ${item.danger ? 'text-crit-text' : 'text-text'}`}`;
  return (
    <>
      {textTrigger !== undefined
        ? <button ref={setReference} type="button" className={`${textTrigger} cursor-pointer`} {...getReferenceProps()}>{label}</button>
        : <Tooltip content={label}>
          <button ref={setReference} type="button" aria-label={label}
            className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text active:bg-surface-active aria-expanded:bg-surface-hover aria-expanded:text-text ${size === 'sm' ? 'h-8 w-8 max-sm:h-11 max-sm:w-11' : 'h-11 w-11 sm:h-10 sm:w-10'}`}
            {...getReferenceProps()}>
            <EllipsisVertical />
          </button>
        </Tooltip>}
      {open && (
        <FloatingPortal root={elements.domReference?.closest('dialog') ?? undefined}>
          <FloatingFocusManager context={context} modal={false} initialFocus={0}>
            <div ref={setFloating} style={floatingStyles} aria-label={label}
              className="z-popover min-w-44 rounded-lg border border-border bg-surface p-1 shadow-lg"
              {...getFloatingProps()}>
              {items.map((item, index) => {
                const setItem = (node: HTMLElement | null) => { listRef.current[index] = node; };
                const props = getItemProps({
                  role: 'menuitem',
                  tabIndex: active === index ? 0 : -1,
                  'aria-disabled': item.disabled || undefined,
                  // 이유는 툴팁(포커스·hover에 열림)과 함께 늘 있는 설명으로도 단다. 툴팁이 열리기 전에 읽어도 이유가 들린다.
                  'aria-describedby': item.disabled && item.disabledReason ? `${reasonId}-${index}` : undefined,
                  onClick: (event) => { if (item.disabled) { event.preventDefault(); return; } choose(item); },
                });
                const body = <>{item.icon && <item.icon />}<span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.disabled && item.disabledReason && <span id={`${reasonId}-${index}`} hidden>{item.disabledReason}</span>}</>;
                const node = item.to && !item.disabled
                  ? <Link key={item.label} ref={setItem} to={item.to} className={itemClass(item)} {...props}>{body}</Link>
                  : <button key={item.label} ref={setItem} type="button" className={itemClass(item)} {...props}>{body}</button>;
                return item.disabled && item.disabledReason
                  ? <Tooltip key={item.label} content={item.disabledReason}>{node}</Tooltip>
                  : node;
              })}
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}
