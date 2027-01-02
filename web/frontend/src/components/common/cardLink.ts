/** 카드 전체를 누르는 링크(카드에 `relative`): 라벨이 링크이고 ::after가 카드를 덮는다. 포커스 링도 글자가 아니라 카드를 두른다.
 * 카드 안에서 따로 누를 것(띠, 다시 시도)은 `relative`로 이 위에 올리고, 누를 것이 아닌 차트는 `pointer-events-none`으로 비킨다. */
export const CARD_LINK = 'after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-focus';

/** 바탕에도 카드 안에도 놓이는 줄의 hover와 누름(DESIGN.md §3.6). 바탕 위는 surface-hover, 카드나 떠 있는 면 위는 그 면에 겹치는 hover-fill이다: 불투명한
 * surface-hover는 어두운 테마의 카드와 1.05~1.11:1이라 바뀐 줄 몰랐다. */
export const ROW_HOVER =
  'transition-colors hover:bg-surface-hover active:bg-surface-active in-[:is(.surface-card,.surface-float)]:hover:bg-hover-fill in-[:is(.surface-card,.surface-float)]:active:bg-press-fill';
