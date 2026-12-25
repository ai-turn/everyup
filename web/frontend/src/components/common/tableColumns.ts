import { isValidElement, useLayoutEffect, useState, type RefObject } from 'react';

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
};

/**
 * 열이 적은 표(글자 열이 이름 하나, 나머지는 고정 열)의 이름 열. 이름 열이 남는 폭을 모두 가지면 상태가 오른쪽 끝 가까이 떨어져
 * 이름과 상태 사이가 비었다(서버의 API 요청 탭, 앱 하나). 이름 열은 목록의 1/3(로그 탭 앱 표의 수집 열과 거의 같은 자리)이고 남는 폭은 폭을 주지 않은 끝 열이 갖는다.
 * 끝 열이 숨는 폭(휴대폰)에서는 폭을 주지 않는다: 모든 열에 폭이 있으면 table-fixed가 남는 폭을 열마다 나눠 준다.
 */
export const LEAD_COLUMN_FEW = '@xl:w-1/3';

/**
 * 칸 안에서 주 값 아래에 쌓는 보조 줄(이메일, 대상, 마지막 사용). 주 값과 4px(intra), 12px 글자의 줄 높이는 쌓기용 18px이다.
 * 이전에는 화면마다 `type-caption`만 붙여 줄 사이가 0px, 줄 높이 16px로 붙었다.
 */
export const CELL_SECONDARY = 'mt-intra type-caption-stack';

/**
 * 날짜로 묶은 표의 머리 칸. 첫 묶음은 열 이름 가까이에 둔다. 내려가는 동안 지금 날짜가 본문 스크롤러의 맨 위에 붙고 다음 날짜가 덮는다.
 * 첫 묶음은 1px 위에 붙는다: 병합 테두리만큼 배경이 아래에서 시작해 지나가는 글자가 비쳤다. 둘째 묶음부터는 위 여백에서 6px만 남기고 붙는다. 그래서 붙은 띠는 늘 28px이고, 포커스가 그 밑에 숨지 않게
 * `MainLayout`의 scroll-padding이 `data-sticky-head`를 보고 그만큼 비켜 둔다.
 * 아래 선은 이 칸이 그린다(`after`). 행의 테두리는 표에 그려져(병합 테두리) 붙은 칸을 따라오지 않는다. 두 겹이 되지 않게 바로 다음 행의 위 테두리는 없앤다.
 */
export const GROUP_HEADER_CELL = 'sticky z-raised bg-bg after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border [tr:has(>&)+tr]:border-t-0 px-4 pb-1.5 text-left type-caption text-text-muted in-[tbody:first-of-type]:-top-px in-[tbody:first-of-type]:pt-1.5 not-in-[tbody:first-of-type]:-top-2.5 not-in-[tbody:first-of-type]:pt-4 @lg:not-in-[tbody:first-of-type]:-top-4.5 @lg:not-in-[tbody:first-of-type]:pt-6';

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

/**
 * 1열 표의 머리(DESIGN.md §4.5 "1열 모드"). 목록이 `@lg`보다 좁아 글자 열이 하나만 남은 표는 머리 줄을 화면에서 지우고 낭독기에는 남긴다.
 * 390px에서 `서버` 한 칸뿐인 머리 줄이 35px을 차지했다. `<thead>`에 주고, 머리 칸의 글자는 `<span>`으로 감싼다:
 * 칸이 아니라 글자를 sr-only로 빼야 칸이 표 구조에 남는다(머리-칸 관계 유지). 위 패딩 10px은 남긴다: `table-bleed`가 그만큼 위로 당기므로
 * 머리 줄이 0이면 첫 행이 제목·툴바 쪽으로 10px 붙었다.
 */
export const STACKED_HEAD = '@max-lg:[&_th]:pb-0 @max-lg:[&_th>span]:sr-only';

/**
 * `ResourceTable`이 1열 모드인가. `@lg`보다 좁으면 `hideBelow`가 있는 열은 모두 숨는다(가장 작은 단계가 `@lg`). 남는 열 가운데 이름이
 * 보이는 열이 하나뿐이면 행이 카드처럼 쌓인다. 작업 열은 이름이 sr-only 요소라 세지 않는다. 이름이 요소여도 보이면 센다(로그 표의 error·warn). 글자 열이 둘 남는 표(역할별 권한)는 머리를 둔다.
 */
export const isStacked = (columns: ReadonlyArray<{ label: unknown; hideBelow?: HideBelow }>) =>
  columns.filter(({ hideBelow, label }) => !hideBelow && !(isValidElement<{ className?: string }>(label) && label.props.className === 'sr-only')).length <= 1;
