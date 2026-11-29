/**
 * 열 우선순위(DESIGN.md §4.5 "열 역할과 우선순위"). 목록 컨테이너(`@container`)가 이 폭보다 좁으면 열을 숨긴다.
 * 뷰포트(sm·md·lg)가 아니라 컨테이너다: 사이드바가 열리면 같은 뷰포트에서도 목록이 240px 좁다.
 * 숨긴 값은 버리지 않고 첫 열 아래 줄로 접는다(`FOLD_ABOVE`). 손으로 만든 표도 이 두 표를 쓴다.
 */
export const HIDE_BELOW = {
  '@lg': 'hidden @lg:table-cell',   // 512
  '@xl': 'hidden @xl:table-cell',   // 576
  '@2xl': 'hidden @2xl:table-cell', // 672
  '@3xl': 'hidden @3xl:table-cell', // 768
  '@4xl': 'hidden @4xl:table-cell', // 896
  '@5xl': 'hidden @5xl:table-cell', // 1024
  '@6xl': 'hidden @6xl:table-cell', // 1152
} as const;
export type HideBelow = keyof typeof HIDE_BELOW;

/** 접은 값: 그 열이 보이기 시작하는 폭부터 숨는다(`HIDE_BELOW`와 짝). */
export const FOLD_ABOVE: Record<HideBelow, string> = {
  '@lg': '@lg:hidden',
  '@xl': '@xl:hidden',
  '@2xl': '@2xl:hidden',
  '@3xl': '@3xl:hidden',
  '@4xl': '@4xl:hidden',
  '@5xl': '@5xl:hidden',
  '@6xl': '@6xl:hidden',
};
