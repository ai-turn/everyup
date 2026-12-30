// 라벨 있는 액션 버튼의 단일 소스.
// 이전엔 primary 버튼 클래스 문자열만 13종이라 높이·radius·굵기가 화면마다 어긋났다.
//
// 크기는 **높이로 고정**한다 (px/py 조합 금지) — 나란히 놓았을 때 밑변이 맞아야 한다.
// 아이콘 전용 버튼은 IconButton이다.

import { Children, isValidElement, useContext, type ComponentPropsWithRef, type MouseEvent, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { Tooltip } from './Tooltip';
import { ControlDefaultsContext, ViewerLockContext } from './controlSize';
import { SELECTED_CELL } from './selectedCell';
import { LoaderCircle } from 'lucide-react';

// 액션에는 색을 싣는다 (§5.3). 채움도 보더도 없는 버튼이 본문과 같은 회색이면
// 눈에 들어오지 않아 hover 전까지 버튼인지 읽히지 않았다. `action`은 표면·hover
// 배경 위에서 AA를 만족하는 primary 변주다 (§1.4).
// 색 override는 className으로 하지 않는다 — Tailwind가 같은 속성의 유틸리티를
// 알파벳 순으로 내보내서 `text-crit-text`가 `text-text-muted`에 밀렸다.
// 파괴적 액션은 variant로 고른다.
// hover·누름은 pressable:(index.css, 네이티브 disabled도 aria-disabled도 아님)로만 건다. fieldset이 끈 버튼도 hover에 반응하지 않는다.
const OFF_FILL = 'aria-disabled:not-aria-busy:bg-surface-hover disabled:bg-surface-hover';
// 보조 버튼의 올라온 면(DESIGN.md §1.8·§4.1). 테두리는 안쪽 그림자(edge)이고, 진짜 테두리는 강제 색상 모드에서만 둔다
// (늘 투명한 1px을 두면 그 안쪽만 칠해져 옆의 주 버튼보다 2px 작아 보였다). hover는 edge를 control-border로 올리고,
// 누름·hover 채움은 명암(bg-linear)을 걷고 단색으로 칠한다.
const RAISED =
  'forced-colors:border bg-raised bg-linear-to-b from-raised-top to-raised ' +
  'shadow-[inset_0_0_0_1px_var(--edge),inset_0_1px_0_0_var(--highlight),var(--raised-drop)] ' +
  'pressable:hover:shadow-[inset_0_0_0_1px_var(--control-border),inset_0_1px_0_0_var(--highlight),var(--raised-drop)] ' +
  'pressable:hover:bg-none pressable:active:bg-none pressable:active:bg-surface-active';
const VARIANTS = {
  // 투명 테두리: 강제 색상 모드는 채움을 지우고 테두리만 그린다 — 없으면 글자만 남아 버튼으로 안 보인다.
  // 채움은 테마 강조색이다. 강조색은 주 버튼·켜진 토글·포커스 링·차트 주인공 선 네 자리에만 쓴다(DESIGN.md §1.4).
  // hover·누름은 강조색을 글자색 쪽으로 섞은 accent-hover·accent-active(index.css)다. 대비는 check-theme-contrast가 잰다.
  // 꺼진 채움 버튼은 채움을 surface-hover로 바꾼다. 강조색 채움에 text-faint를 올리면 글자가 읽히지 않는다(DESIGN.md §4.1 상태).
  primary: `border border-transparent bg-accent text-accent-text pressable:hover:bg-accent-hover pressable:active:bg-accent-active ${OFF_FILL}`,
  // 올라온 면(RAISED, DESIGN.md §1.8)이다. 아이콘을 text로 고정하므로, 꺼지면 아이콘도 따로 text-faint로 내린다.
  secondary: `${RAISED} text-text [&_svg]:text-text aria-disabled:not-aria-busy:[&_svg]:text-text-faint disabled:[&_svg]:text-text-faint`,
  ghost: 'text-text pressable:hover:bg-text/10 pressable:active:bg-text/15',
  text: 'text-text',
  // secondary와 같은 모양에 글자·아이콘만 빨갛게 — 툴바에 나란히 놓였을 때 모양으로 튀지 않는다.
  destructive: `${RAISED} text-crit-text pressable:hover:bg-crit-bg pressable:active:bg-crit/15`,
  quiet: 'text-text-muted pressable:hover:text-text pressable:hover:bg-text/10 pressable:active:bg-text/15',
  // hover·누름은 crit을 글자색 쪽으로 섞은 불투명 crit-hover·crit-active(index.css)다. 예전의 bg-crit/90·/80은 반투명이라
  // 바탕이 비쳐 글자 대비가 4.5:1 아래로 떨어졌다. 대비는 check-theme-contrast가 잰다.
  danger: `border border-transparent bg-crit text-bg pressable:hover:bg-crit-hover pressable:active:bg-crit-active ${OFF_FILL}`,
} as const;

// 눌린 토글 버튼(aria-pressed)은 고른 필터 칩과 같은 모양이다(SELECTED_CELL: 채움 + 3:1 안쪽 선, 강제 색상에서는 Highlight).
// 중립 variant(secondary·ghost·quiet)만 바꾼다: 그 셋은 눌림을 채움 색 차이로만 말해서, 로그의 `실시간`처럼 variant를 바꾸지 않는
// 토글은 점 색 말고는 눌렸는지 보이지 않았다. primary·destructive로 눌림을 말하는 호출부는 그대로 둔다.
const PRESSED = `forced-colors:border ${SELECTED_CELL} not-forced-colors:pressable:hover:bg-none not-forced-colors:pressable:hover:bg-surface-hover not-forced-colors:pressable:active:bg-surface-active`;
const PRESSABLE: ReadonlySet<Variant> = new Set(['secondary', 'ghost', 'quiet']);

// md는 터치 화면(sm 미만)에서 44px — Apple 44pt·Material 48dp 권장 터치 영역에 맞춘다.
// 입력(FIELD_HEIGHT)·검색·IconButton md·SegmentedControl md가 같은 규칙이라 줄이 맞는다.
// 조밀한 sm도 터치 화면에서는 높이가 44px이다(여백·글자는 그대로라 `-ml-3`로 글자 축을 맞춘 글자 버튼이 흔들리지 않는다). 32px 그대로 두면 로그 행의 `트레이스`가 옆 펼침(44px)과
// 높이가 달랐고, 발송 이력의 `채널 수정`·수집 레벨의 저장이 손가락에 작았다(디자인 점검 K).
const GAPS = { sm: 'gap-1', md: 'gap-1.5' } as const;
const SIZES = {
  sm: `h-8 max-sm:h-11 px-3 text-xs ${GAPS.sm}`,
  md: `h-11 px-4 text-sm ${GAPS.md} sm:h-10`,
} as const;

// 아이콘 쪽 여백은 글자 쪽보다 2px 좁다. 16px 아이콘 상자 안에는 글리프 둘레의 빈 칸이 있어서, 여백이 같으면
// 아이콘 쪽이 더 넓어 보였다. 아이콘 뒤에 오는 버튼(`보기 ›`)은 끝 쪽이 좁다.
const ICON_SIDE = {
  sm: { start: 'ps-2.5', end: 'pe-2.5' },
  md: { start: 'ps-3.5', end: 'pe-3.5' },
} as const;

// focus-visible 링은 index.css의 전역 규칙이 처리한다 — 여기서 중복 정의하지 않는다.
// 이유를 보여 줘야 하는 비활성은 `disabled` 대신 `aria-disabled`를 쓴다 — `disabled`는
// 포커스·hover를 막아 title 툴팁과 스크린리더 안내가 사라진다.
const BASE =
  'inline-flex items-center justify-center shrink-0 rounded-control font-medium transition-colors cursor-pointer ' +
  // 굵은(500) 라벨 옆의 아이콘은 선 2px다(DESIGN.md §4.1 아이콘). 기본 1.5px(main.tsx)는 500 글자 옆에서 가늘었다.
  // 16px 아이콘의 viewBox는 24라 3이 2px로 그려진다.
  '[&_.lucide]:stroke-3 ' +
  // 꺼진 버튼은 글자·아이콘이 text-faint다. opacity는 테마마다 대비가 달라지고 바탕이 비쳐서 쓰지 않는다(§4.1 상태).
  // 네이티브 disabled만 있는 버튼은 fieldset(설정 섹션의 권한 잠금 등)이 끈 경우다.
  'disabled:text-text-faint disabled:cursor-not-allowed ' +
  // 진행 중(aria-busy)은 흐리게 하지 않는다. 방금 누른 버튼이 흐려지면 진행 중이 아니라 꺼진 것으로 읽혔다.
  'aria-disabled:not-aria-busy:cursor-not-allowed aria-disabled:not-aria-busy:text-text-faint aria-busy:cursor-progress';

type Variant = keyof typeof VARIANTS;
type Size = keyof typeof SIZES;

// sm(640px) 미만에서 라벨을 시각적으로 숨기고 아이콘만 남긴다. 라벨은 sr-only로 남아
// 접근 가능한 이름이 되고, 숨긴 동안만 같은 문구를 툴팁으로 준다(`data-overflow`, 글자가 보이는데 되풀이하면 이웃 버튼만 가렸다). 툴바가 좁은 화면에서
// 두세 줄로 쪼개지던 것을 한 줄에 담기 위한 것이라 아이콘이 있는 버튼에만 쓴다.
function collapsible(children: ReactNode) {
  const label = Children.toArray(children).filter((c) => typeof c === 'string' || typeof c === 'number').join('');
  const content = Children.map(children, (c) =>
    typeof c === 'string' || typeof c === 'number' ? <span data-overflow className="max-sm:sr-only">{c}</span> : c,
  );
  return { label, content, className: 'max-sm:w-11 max-sm:px-0' };
}

// 글자 앞뒤의 아이콘(lucide 컴포넌트)을 찾아 그쪽 여백만 줄인다. CSS `:has(>svg:first-child)`는 글자 노드를 세지 않아
// `보기 ›`의 아이콘도 첫 자식으로 잡는다.
function iconPadding(children: ReactNode, size: Size) {
  const kids = Children.toArray(children);
  if (kids.length < 2) return '';
  const isIcon = (k: unknown) => isValidElement(k) && typeof k.type !== 'string';
  return `${isIcon(kids[0]) ? ICON_SIDE[size].start : ''} ${isIcon(kids[kids.length - 1]) ? ICON_SIDE[size].end : ''}`;
}

/** Button·ButtonLink가 같이 쓰는 기본값(ControlDefaultsContext)·라벨 접기·아이콘 쪽 여백. */
function useButtonShape(children: ReactNode, variant: Variant | undefined, size: Size | undefined, collapseLabel: boolean, className: string, pressed = false) {
  const defaults = useContext(ControlDefaultsContext);
  const s = size ?? defaults.size ?? 'md';
  const v = variant ?? defaults.variant ?? 'primary';
  const c = collapseLabel ? collapsible(children) : null;
  const look = pressed && PRESSABLE.has(v) ? PRESSED : VARIANTS[v];
  return {
    size: s,
    label: c?.label,
    content: c ? c.content : children,
    className: `${BASE} ${look} ${SIZES[s]} ${iconPadding(children, s)} ${c?.className ?? ''} ${className}`,
  };
}

/** 진행 중인 버튼의 내용: 스피너가 라벨 자리 가운데에 겹치고 라벨은 투명해져 폭과 위치가 그대로다. */
function BusyContent({ size, children }: { size: Size; children: ReactNode }) {
  return (
    <>
      {/* 절대 위치라 flex 배치에서 빠지고, 버튼의 justify·items가 가운데에 놓는다. */}
      <LoaderCircle className="absolute animate-spin" />
      {/* opacity라 글자가 접근 가능한 이름에 남는다(visibility:hidden은 이름에서 빠진다). */}
      <span className={`inline-flex items-center opacity-0 ${GAPS[size]}`}>{children}</span>
    </>
  );
}

const isTrue = (value: unknown) => value === true || value === 'true';

// ComponentPropsWithRef: React 19는 ref를 일반 prop으로 넘긴다 (forwardRef 불필요).
interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: Variant;
  size?: Size;
  /**
   * 진행 중: 스피너가 라벨 위에 겹친다(폭이 흔들리지 않는다). 네이티브 disabled 대신 aria-disabled + aria-busy를 달고
   * 클릭·Enter 제출을 무시한다. disabled는 포커스를 body로 떨어뜨렸다.
   */
  loading?: boolean;
  /** sm 미만에서 아이콘만 — 상세 툴바처럼 한 줄에 여러 개가 놓이는 자리 */
  collapseLabel?: boolean;
  children: ReactNode;
}

export function Button({
  variant,
  size,
  loading = false,
  collapseLabel = false,
  disabled,
  className = '',
  children,
  title,
  onClick,
  'aria-disabled': ariaDisabled,
  ...props
}: ButtonProps) {
  const shape = useButtonShape(children, variant, size, collapseLabel, className, isTrue(props['aria-pressed']));
  // 읽기 전용 계정이면 감싼 ViewerLock의 이유. 버튼은 포커스를 지키고 툴팁이 이유를 말한다.
  const locked = useContext(ViewerLockContext);
  // 진행 중이거나 호출부가 aria-disabled로 끈 버튼은 눌러도 아무 일이 없다. preventDefault가 폼 제출(Enter의 암묵 제출 포함)도 막는다.
  const inert = loading || isTrue(ariaDisabled) || locked !== undefined;
  return (
    <Tooltip content={locked ?? title ?? shape.label} overflow={(locked ?? title) === undefined}><button
      className={shape.className}
      // 진행 중에는 네이티브 disabled를 걸지 않는다(포커스를 지킨다). 함께 넘긴 disabled는 진행이 끝나면 다시 건다.
      // 읽기 전용으로 잠긴 버튼도 걸지 않는다: Tab으로 닿아야 툴팁이 이유를 말한다.
      disabled={loading || locked !== undefined ? undefined : disabled}
      aria-disabled={inert || disabled || undefined}
      aria-busy={loading || undefined}
      onClick={(event: MouseEvent<HTMLButtonElement>) => { if (inert) event.preventDefault(); else onClick?.(event); }}
      {...props}
    >
      {loading ? <BusyContent size={shape.size}>{shape.content}</BusyContent> : shape.content}
    </button></Tooltip>
  );
}

/** 다른 화면으로 가는 버튼 모양 — 이동은 `<a href>`여야 새 탭·주소 미리보기·"링크" 낭독이 된다. */
export function ButtonLink({
  variant,
  size,
  collapseLabel = false,
  className = '',
  children,
  title,
  ...props
}: LinkProps & { variant?: Variant; size?: Size; collapseLabel?: boolean }) {
  const shape = useButtonShape(children, variant, size, collapseLabel, className);
  return (
    <Tooltip content={title ?? shape.label} overflow={title === undefined}><Link className={shape.className} {...props}>
      {shape.content}
    </Link></Tooltip>
  );
}
