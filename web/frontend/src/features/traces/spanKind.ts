// 트레이스 탭과 트레이스 패널의 펼친 상세가 같은 span 종류 표기를 쓴다.
// span 종류(SERVER·CLIENT…)는 상태가 아니라 분류라서 배지도 상태색도 쓰지 않고 색 없는 글자다(DESIGN §5.3, 배지 문단).
// 상태색을 쓰면 `SERVER`가 정상, `PRODUCER`가 확인 필요로 읽혔다.
export const SPAN_KIND_TEXT = 'type-caption text-text-muted';
