import logo from '../../assets/logo.webp';

/** 제품 표기는 이것 하나다: 24px 로고 + 16px 상호(DESIGN.md §3.4). 사이드바, 모바일 상단 줄, 로그인 카드가 같은 모양을 쓴다. */
export function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2 text-text">
      <img src={logo} alt="" className="h-6 w-6 rounded object-contain" />
      <span className="type-card-title">EveryUp</span>
    </span>
  );
}
