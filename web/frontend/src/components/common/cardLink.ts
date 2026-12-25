/** 카드 전체를 누르는 링크(카드에 `relative`): 라벨이 링크이고 ::after가 카드를 덮는다. 포커스 링도 글자가 아니라 카드를 두른다.
 * 카드 안에서 따로 누를 것(띠, 다시 시도)은 `relative`로 이 위에 올리고, 누를 것이 아닌 차트는 `pointer-events-none`으로 비킨다. */
export const CARD_LINK = 'after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-focus';
