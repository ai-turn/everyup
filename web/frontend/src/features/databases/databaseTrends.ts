import { splitGaps } from '../../components/charts/chartTheme';
import { windowOf, type GlobalTimeRange } from '../../components/common/timeRange';
import { api, type DatabaseBlock, type DatabasePoint, type DatabaseTrends, type DatabaseValues } from '../../services/api';

const WEEK = 7 * 86_400_000;
/** `평소보다 높음`을 정하는 최근의 길이. API 요청의 최근 10분과 같다. */
const RECENT = 600_000;

export type ValueKey = Exclude<keyof DatabaseValues, 'at'>;
/** 그래프의 점 하나: 값, 지난주 같은 시간, (시간 단위 기록이면) 그 시간의 최대. */
export interface TrendRow { t: number; v?: number; w?: number; max?: number }

interface Point extends DatabasePoint { t: number }
const withTime = (points: DatabasePoint[]): Point[] => points.map((point) => ({ ...point, t: Date.parse(point.at) }));

export interface DatabaseHistory {
  range: GlobalTimeRange;
  window: [number, number];
  step: number;
  points: Point[];
  /** 7일 앞의 같은 시간. 기록이 없으면 비어 있다. */
  lastWeek: Point[];
  /** null은 조회 실패. */
  blocks: DatabaseBlock[] | null;
}

/** 그래프 셋과 그 밖의 지표가 함께 쓰는 기록. 지금과 지난주를 함께 받아 한꺼번에 바꾼다: 따로 오면 점선이 늦게 나타나 그래프가 두 번 바뀐다. */
export async function loadHistory(id: string, range: GlobalTimeRange): Promise<DatabaseHistory> {
  const window = windowOf(range);
  const [from, to] = window;
  const [trends, past, blocks] = await Promise.all([
    api.getDatabaseTrends(id, range),
    // 7일보다 길면 지난주가 보고 있는 시간과 겹친다.
    to - from <= WEEK ? api.getDatabaseTrends(id, [from - WEEK, to - WEEK]).catch((): DatabaseTrends | null => null) : null,
    api.getDatabaseBlocks(id, range).catch(() => null),
  ]);
  return { range, window, step: trends.stepSeconds * 1000, points: withTime(trends.points ?? []), lastWeek: withTime(past?.points ?? []), blocks };
}

/** 시각 `t`의 값. 앞뒤 점 사이를 잇고, 점이 `reach`보다 멀면(수집하지 않은 구간) 없다. */
function valueAt(points: Point[], key: ValueKey, t: number, reach: number): number | undefined {
  let low = 0, high = points.length;
  while (low < high) { const mid = (low + high) >>> 1; if (points[mid].t < t) low = mid + 1; else high = mid; }
  const [before, after] = [points[low - 1], points[low]];
  const [a, b] = [before && t - before.t <= reach ? before[key] : undefined, after && after.t - t <= reach ? after[key] : undefined];
  if (a === undefined || b === undefined) return a ?? b;
  return after.t === before.t ? b : a + (b - a) * (t - before.t) / (after.t - before.t);
}

/**
 * 그 값을 그리는 데 필요한 점만: 구간마다 가장 낮은 값과 높은 값. 서버는 모든 값의 최저와 최고를 함께 남겨 한 그래프에는 네 배쯤 많다.
 * 폭이 300px인 그래프에 점이 1,000개면 7일을 고를 때 그리는 시간이 응답보다 길었다.
 */
export function thin(points: Point[], key: ValueKey, step: number): Point[] {
  const kept: Point[] = [];
  for (let i = 0; i < points.length;) {
    const slot = Math.floor(points[i].t / step);
    let low: Point | undefined, high: Point | undefined;
    for (; i < points.length && Math.floor(points[i].t / step) === slot; i++) {
      const value = points[i][key];
      if (value === undefined) continue;
      if (!low || value < low[key]!) low = points[i];
      if (!high || value >= high[key]!) high = points[i];
    }
    if (low && high) kept.push(...(low === high ? [low] : low.t < high.t ? [low, high] : [high, low]));
  }
  return kept;
}

/** 그래프 하나의 점. 시간 단위 기록이면 최대를 함께 그리고, 그때는 지난주를 겹치지 않는다(선이 셋이면 읽기 어렵다). */
export function trendRows({ points, lastWeek, step }: DatabaseHistory, key: ValueKey): { rows: TrendRow[]; lastWeek: boolean; hourly: boolean } {
  const hourly = points.some((point) => point.max !== undefined);
  const rows = (hourly ? points.filter((point) => point[key] !== undefined) : thin(points, key, step)).map((point): TrendRow => ({
    t: point.t, v: point[key], ...(hourly ? { max: point.max?.[key] } : { w: valueAt(lastWeek, key, point.t - WEEK, 2 * step) }),
  }));
  return { rows: splitGaps(rows, step).rows, lastWeek: rows.some((row) => row.w !== undefined), hourly };
}

/** 기간의 평균과 최대. 응답 시간은 쿼리 수로 가중한다: 쿼리가 몇 개뿐인 새벽의 값이 낮의 값과 같은 무게가 되지 않게. */
export function summaryOf(points: Point[], key: ValueKey): { avg: number; max: number; sum: number } | null {
  let sum = 0, weighted = 0, weights = 0, max = -Infinity;
  for (const point of points) {
    const value = point[key];
    if (value === undefined) continue;
    const weight = key === 'responseMs' ? point.queriesPerSecond ?? 0 : 1;
    sum += value; weighted += value * weight; weights += weight;
    max = Math.max(max, point.max?.[key] ?? value);
  }
  if (max === -Infinity) return null;
  return { avg: weights > 0 ? weighted / weights : 0, max, sum };
}

/** 최근 10분의 평균과 지난주 같은 10분의 평균. 점이 10분보다 성기면 마지막 점 둘의 길이를 본다. */
export function recentPair({ points, lastWeek, step, window: [, to] }: DatabaseHistory, key: ValueKey): { recent?: number; baseline?: number } {
  const length = Math.max(RECENT, 2 * step);
  const avg = (list: Point[], end: number) => summaryOf(list.filter(({ t }) => t > end - length && t <= end), key)?.avg;
  return { recent: avg(points, to), baseline: avg(lastWeek, to - WEEK) };
}

export function lastPoint(points: Point[], key: ValueKey): Point | undefined {
  for (let i = points.length - 1; i >= 0; i--) if (points[i][key] !== undefined) return points[i];
  return undefined;
}

/** 눈에 띄게 솟은 기간에만 최대의 이름표를 단다. 늘 달면 평범한 흔들림을 가리킨다. */
export function peakRow(rows: TrendRow[]): (TrendRow & { v: number }) | undefined {
  const known = rows.filter((row): row is TrendRow & { v: number } => row.v !== undefined);
  if (known.length < 3) return undefined;
  const median = known.map((row) => row.v).sort((a, b) => a - b)[known.length >> 1];
  const top = known.reduce((best, row) => row.v > best.v ? row : best);
  return top.v >= 2 * median && top.v > 0 ? top : undefined;
}
