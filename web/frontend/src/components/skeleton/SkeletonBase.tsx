interface SkeletonProps {
  className?: string;
  width?: string;
  height?: string;
  /** 이 자리 하나가 곧 불러오는 중 표시면 낭독할 글자(`최근 로그 불러오는 중…`). 주면 `role=status`가 되고, 없으면 장식이라 숨긴다. */
  label?: string;
}

/**
 * 불러오는 동안 내용이 놓일 자리. 정지된 면이다: 끝없이 깜빡이는 펄스는 머리말 상태 표시 하나만 남긴다(2026-12-07 소유자 결정 3).
 * 바탕은 다른 뼈대 자리와 같은 surface-hover다(선 토큰 border는 면으로 쓰면 테마마다 너무 진하거나 옅었다).
 * data-skeleton은 e2e가 "아직 불러오는 중"을 가리는 표시다. 화면마다 손으로 쓴 `bg-surface-hover` div 대신 이것을 쓴다.
 * 모서리는 className이 정한다(`rounded-lg` 등). 주지 않으면 `rounded`다.
 */
export function Skeleton({ className = '', width, height, label }: SkeletonProps) {
  return (
    <div
      data-skeleton
      role={label ? 'status' : undefined}
      aria-hidden={label ? undefined : true}
      className={`bg-surface-hover ${/\brounded/.test(className) ? '' : 'rounded '}${className}`}
      style={{ width, height }}
    >
      {label && <span className="sr-only">{label}</span>}
    </div>
  );
}
