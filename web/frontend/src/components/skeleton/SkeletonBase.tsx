interface SkeletonProps {
  className?: string;
  width?: string;
  height?: string;
}

/**
 * 불러오는 동안 내용이 놓일 자리. 정지된 면이다: 끝없이 깜빡이는 펄스는 머리말 상태 표시 하나만 남긴다(2026-12-07 소유자 결정 3).
 * 바탕은 다른 뼈대 자리와 같은 surface-hover다(선 토큰 border는 면으로 쓰면 테마마다 너무 진하거나 옅었다).
 * data-skeleton은 e2e가 "아직 불러오는 중"을 가리는 표시다.
 */
export function Skeleton({ className = '', width, height }: SkeletonProps) {
  return (
    <div
      data-skeleton
      aria-hidden="true"
      className={`bg-surface-hover rounded ${className}`}
      style={{ width, height }}
    />
  );
}
