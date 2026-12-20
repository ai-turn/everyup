import type { GlobalTimeRange } from './TimeRangePicker';

/** A `?range=` value, when it is one of the presets — so a link can open a detail view on the window it summarized. */
export function parseTimeRange(value: string | null): GlobalTimeRange | undefined {
  return value === '1h' || value === '6h' || value === '24h' ? value : undefined;
}

/** 주소에 `range`를 붙인다(쿼리가 있으면 이어서). 링크가 이 화면의 기간으로 다음 화면을 연다(장애 화면의 `대상 보기`, DESIGN.md §4.13). */
export function withRange(path: string, range: GlobalTimeRange): string {
  return `${path}${path.includes('?') ? '&' : '?'}range=${range}`;
}
