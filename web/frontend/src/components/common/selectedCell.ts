// 고른 칸의 공통 모양(DESIGN.md §1.8·§4.1): 한 단 올라온 면(raised-top → raised, 위쪽 highlight, 그림자) + 안쪽 1px 선.
// 선택은 강조색이 아니다(§1.4). 선은 control-border(3:1)다: 옆의 선택지도 옅은 테두리가 있어 진한 선이 있어야 고른 것이 갈린다.
// 트랙 안의 칸만 옅은 edge다(index.css selection-track이 --selected-line을 정한다): 진한 선이 키보드 포커스로 읽혔고, 트랙 안에서는 면과 글자색으로 갈린다.
// 강제 색상 모드에서는 시스템 Highlight로 칠한다. 브라우저가 이 칸의 배경을 Canvas로 덮으면 HighlightText 글자가
// 흰 바탕 위 흰 글자가 되므로, 이 칸만 forced-color-adjust를 끄고 시스템 색을 직접 쓴다(포커스 링 색도 함께).
// 끄면 브라우저가 명암(bg-linear)도 지우지 않아 밝은 명암이 Highlight를 덮는다. 그래서 bg-none으로 걷는다.
// 끄면 자손에도 상속되므로, 개수·상태 문구처럼 자기 글자색을 가진 자손도 HighlightText로 맞춘다.
// 세그먼트 선택 칸·현재 페이지 번호·필터 칩·고르는 카드(choiceClass)·눌린 토글 버튼이 쓴다. 명령 팔레트 선택 줄도 같은 모양이다.
// Tabs.tsx처럼 컴포넌트 파일은 컴포넌트만 export해야 fast refresh가 동작해서 따로 둔다.
export const SELECTED_CELL =
  'bg-raised bg-linear-to-b from-raised-top to-raised text-text shadow-[inset_0_0_0_1px_var(--selected-line,var(--control-border)),inset_0_1px_0_0_var(--highlight),var(--raised-drop)] ' +
  'forced-colors:forced-color-adjust-none forced-colors:bg-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:**:text-[HighlightText] forced-colors:shadow-none forced-colors:outline-[CanvasText]';

/** 다시 눌러 풀 수 있는 고른 칸(필터 칩, 눌린 토글 버튼)의 hover와 누름. 올라온 면 위에 카드의 hover 채움을 겹친다. */
export const SELECTED_HOVER =
  'pressable:hover:from-hover-fill pressable:hover:to-hover-fill pressable:active:from-press-fill pressable:active:to-press-fill';

/** SegmentedControl 한 칸의 크기. 터치 화면은 44px이다. */
export const SEGMENT_SIZES = {
  sm: 'h-11 px-3 type-label sm:h-7 sm:type-label-sm',
  md: 'h-11 px-3 type-label sm:h-9',
} as const;
const SEGMENT_ICON = {
  sm: 'h-11 w-11 sm:h-7 sm:w-7',
  md: 'h-11 w-11 sm:h-9 sm:w-9',
} as const;

/** SegmentedControl 한 칸의 모양. 트랙 끝에 붙는 칸(기간의 달력)도 같은 모양이다. */
export const segmentClass = (size: keyof typeof SEGMENT_SIZES, active: boolean, icon = false) =>
  `inline-flex min-w-0 max-w-full items-center justify-center gap-1.5 tabular-nums ${icon ? SEGMENT_ICON[size] : SEGMENT_SIZES[size]} rounded-control sm:rounded-lg transition-[color,background-color,box-shadow] aria-disabled:cursor-not-allowed aria-disabled:text-text-faint ${
    active ? `cursor-default ${SELECTED_CELL}` : 'text-text-muted not-aria-disabled:hover:text-text not-aria-disabled:active:bg-surface-active'}`;
