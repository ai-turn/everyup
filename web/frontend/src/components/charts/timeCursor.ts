import { createContext, useContext, type MouseEvent } from 'react';
import { CHART_MARGIN } from './chartTheme';

/*
 * 동시 커서 — 한 보드의 모든 시간축 차트가 같은 절대 시각에 세로선과 값을 띄운다(Recharts syncId 대체).
 * syncId는 행 번호·값으로 맞춰 표본 간격이 다른 차트끼리는 다른 시각을 가리켰다. 여기는 시각 하나를 나눠 갖는다.
 * 커서가 움직이면 오버레이(TimeReadout)만 다시 그린다: 시각과 설정 함수를 다른 컨텍스트에 둔 이유다.
 */
export const CursorTime = createContext<number | null>(null);
export const SetTime = createContext<((time: number | null) => void) | null>(null);

/**
 * 눌러서 고정한 시각. 고정된 동안에는 마우스를 움직여도 모든 그래프의 커서가 그 시각에 머문다. `owner`는 누른 그래프다.
 */
export interface Moment { t: number; owner: string }
export const PinnedMoment = createContext<{ moment: Moment | null; pin: (next: (now: Moment | null) => Moment | null) => void }>({ moment: null, pin: () => {} });

const noop = () => {};
export const useTimeCursor = () => useContext(SetTime) ?? noop;

/** 플롯 영역의 테두리 — Y축 폭(yAxisProps 44px)과 X축 높이(30px)를 뺀 자리. 오버레이는 이 상자에 맞춘다. */
export const plotInset = (margin: { top: number; right: number; left: number; bottom?: number } = CHART_MARGIN, yWidth = 44, xAxisHeight = 30) =>
  ({ left: yWidth + margin.left, right: margin.right, top: margin.top, bottom: xAxisHeight + (margin.bottom ?? 0) });
export type PlotInset = ReturnType<typeof plotInset>;

/** 작은 추세선(Sparkline의 `trend`)의 여백. 위 6px은 0~100% 축의 70% 선 위에 이름표(20px)가 들어가는 자리다. */
export const TREND_MARGIN = { top: 6, right: 2, left: 0, bottom: 4 } as const;
export const TREND_INSET = plotInset(TREND_MARGIN, 0, 0);

/** 포인터 x → 플롯 위 시각. 플롯 밖(Y축 눈금 위)이면 null. */
export function pointerTime(event: MouseEvent<HTMLElement>, inset: PlotInset, [from, to]: [number, number]) {
  const rect = event.currentTarget.getBoundingClientRect();
  const width = rect.width - inset.left - inset.right;
  const fraction = (event.clientX - rect.left - inset.left) / width;
  return width > 0 && fraction >= 0 && fraction <= 1 ? from + fraction * (to - from) : null;
}

/** 시각에 가장 가까운 행. `rows`는 t 오름차순. 가장 가까운 행도 `tolerance`보다 멀면 없음(수집 공백). */
export function nearestRow<T extends { t: number }>(rows: T[], time: number, tolerance = Infinity): T | undefined {
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].t < time) lo = mid + 1;
    else hi = mid;
  }
  const row = lo > 0 && (lo === rows.length || time - rows[lo - 1].t <= rows[lo].t - time) ? rows[lo - 1] : rows[lo];
  return row && Math.abs(row.t - time) <= tolerance ? row : undefined;
}

