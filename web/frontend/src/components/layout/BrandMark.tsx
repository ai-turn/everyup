import logo from '../../assets/logo.webp';

/** 제품 표기는 이것 하나다: 24px 로고 + 16px 상호(DESIGN.md §3.4). 사이드바, 모바일 상단 줄, 로그인 카드가 같은 모양을 쓴다.
 *  로고 그림에 투명한 여백이 있어 간격은 4px이다. 사이드바에서 상호가 메뉴 글자와 같은 세로선(50px)에 선다. */
export function BrandMark() {
  return (
    <span className="inline-flex items-center gap-1 text-text">
      <img src={logo} alt="" className="h-6 w-6 object-contain" />
      <span className="type-section-title">EveryUp</span>
    </span>
  );
}
