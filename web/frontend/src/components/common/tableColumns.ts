import { useLayoutEffect, useState, type RefObject } from 'react';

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

/**
 * 칸 안에서 주 값 아래에 쌓는 보조 줄(이메일, 대상, 마지막 사용). 주 값과 4px(intra), 12px 글자의 줄 높이는 쌓기용 18px이다.
 * 이전에는 화면마다 `type-caption`만 붙여 줄 사이가 0px, 줄 높이 16px로 붙었다.
 */
export const CELL_SECONDARY = 'mt-intra type-caption-stack';

/**
 * 손으로 만든 표의 `colSpan`이 보이는 열 수를 따르게 한다. 숨은 열(`hideBelow`)까지 걸치면 table-fixed가 폭 없는 숨은 열에
 * 남는 폭을 나눠 준다. 첫 머리 줄에서 `display: none`이 아닌 칸을 센다.
 */
export function useVisibleColumnCount(tableRef: RefObject<HTMLTableElement | null>, total: number, enabled = true) {
  const [span, setSpan] = useState(total);
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!enabled || !table?.tHead) return;
    const head = table.tHead;
    const count = () => setSpan([...head.rows[0].cells].filter((th) => getComputedStyle(th).display !== 'none').length);
    count();
    const observer = new ResizeObserver(count);
    observer.observe(table.parentElement ?? table);
    return () => observer.disconnect();
  }, [tableRef, total, enabled]);
  return span;
}

/** 표 머리 칸(DESIGN.md §4.5, ResourceTable과 같다). 손으로 만든 표(알림 규칙·이력·채널, Endpoint, API 요청, 트레이스, 업타임 장애 이력)가 이 두 상수를 쓴다.
 * 각자 `py-3`·`py-2`·`text-text-muted`를 조합해 표마다 머리 높이와 색이 달랐다. */
export const HEAD_CELL = 'px-4 pt-2.5 pb-2 text-left type-label-sm text-text-faint';
/** 숫자·시간·작업 열의 머리 칸. 정렬을 덧붙이지 않고 따로 둔다(text-left와 text-right가 한 칸에 겹치지 않게). */
export const HEAD_CELL_END = 'px-4 pt-2.5 pb-2 text-right type-label-sm text-text-faint';
