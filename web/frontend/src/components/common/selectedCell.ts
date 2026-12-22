// 고른 칸의 공통 모양(DESIGN.md §1.8·§4.1): 한 단 올라온 면(raised-top → raised, 위쪽 highlight, 그림자) + 안쪽 1px control-border 선.
// 선택은 강조색이 아니다(§1.4). 올라온 면은 다크·Mocha에서 hover 바탕과 거의 같아 채움만으로는 선택이 보이지 않으므로 3:1 선이 선택을 말한다.
// 강제 색상 모드에서는 시스템 Highlight로 칠한다. 브라우저가 이 칸의 배경을 Canvas로 덮으면 HighlightText 글자가
// 흰 바탕 위 흰 글자가 되므로, 이 칸만 forced-color-adjust를 끄고 시스템 색을 직접 쓴다(포커스 링 색도 함께).
// 끄면 자손에도 상속되므로, 개수·상태 문구처럼 자기 글자색을 가진 자손도 HighlightText로 맞춘다.
// 세그먼트 선택 칸·현재 페이지 번호·필터 칩·고르는 카드(choiceClass)·눌린 토글 버튼이 쓴다. 명령 팔레트 선택 줄도 같은 모양이다.
// Tabs.tsx처럼 컴포넌트 파일은 컴포넌트만 export해야 fast refresh가 동작해서 따로 둔다.
export const SELECTED_CELL =
  'bg-raised bg-linear-to-b from-raised-top to-raised text-text shadow-[inset_0_0_0_1px_var(--control-border),inset_0_1px_0_0_var(--highlight),var(--raised-drop)] ' +
  'forced-colors:forced-color-adjust-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText] forced-colors:**:text-[HighlightText] forced-colors:shadow-none forced-colors:outline-[CanvasText]';
