import logo from '../../assets/logo.webp';

/** 제품 표기는 이것 하나다: 28px 폭 마스코트 + 16px 상호(DESIGN.md §3.4). 사이드바, 모바일 상단 줄, 로그인 카드가 같은 모양을 쓴다.
 *  그림 파일에는 투명한 여백이 없다(7:6). 그래서 적은 크기가 보이는 크기이고, 왼쪽 끝이 메뉴 아이콘 칸의 왼쪽 끝과 맞는다. */
export function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2 text-text">
      <img src={logo} alt="" width={28} height={24} className="shrink-0" />
      <span className="type-section-title">EveryUp</span>
    </span>
  );
}
