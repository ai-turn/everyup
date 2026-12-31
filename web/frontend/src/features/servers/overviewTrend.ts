import { splitGaps } from '../../components/charts/chartTheme';
import type { SparkTrend } from '../../components/charts/Sparkline';
import type { ChartData } from '../../types/infra';

/** 기준선은 지금이나 최근 6시간 안에 기준을 넘은 카드에만 긋는다. 넘은 적 없는 카드의 선은 사건처럼 보이지 않게 둔다. */
export const thresholdBase = (values: (number | null | undefined)[], limit: number): SparkTrend['base'] =>
  values.some((value) => value != null && value >= limit) ? { value: limit, label: `기준 ${limit}%` } : undefined;

/** 사용률 카드의 선. 0~100%로 그려 CPU·메모리·디스크를 서로 견준다. 끝은 카드의 값(`current`)이고, 수집이 끊긴 구간은 잇지 않는다. */
export function usageTrend(chart: ChartData, current: number, limit: number): SparkTrend {
  const key = chart.series[0].key;
  const window = chart.window ?? [chart.data[0]?.t ?? 0, chart.data[chart.data.length - 1]?.t ?? 1];
  const past = chart.data.filter((row) => row.t < window[1]).map((row) => ({ t: row.t, v: Number(row[key]) }));
  const points: SparkTrend['points'] = splitGaps([...past, { t: window[1], v: current }], chart.step).rows;
  return { points, window, yMax: 100, base: thresholdBase(points.map((point) => point.v), limit) };
}

/** 네트워크 카드의 선: 수신 실선, 송신 파선. */
export function networkTrend(chart: ChartData): SparkTrend {
  const rows = chart.data.map((row) => ({ t: row.t, v: row.netIn, v2: row.netOut }));
  return { points: splitGaps(rows, chart.step).rows, window: chart.window ?? [rows[0]?.t ?? 0, rows[rows.length - 1]?.t ?? 1], yMax: Math.max(...rows.flatMap(({ v, v2 }) => [v ?? 0, v2 ?? 0]), 0) || 1 };
}
