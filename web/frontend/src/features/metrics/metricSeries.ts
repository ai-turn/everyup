import { metricDisplayUnit, splitGaps } from '../../components/charts/chartTheme';
import type { OtelMetricPoint } from '../../services/api';

export const MAX_METRIC_SERIES = 6;

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, canonicalValue(item)]));
  }
  return value;
}

// 한 시리즈의 표본은 Attribute 객체를 나눠 갖는다(unpackMetricQuery). 표본마다 다시 만들면 차트 하나에 수천 번이다.
const identities = new WeakMap<Record<string, unknown>, string>();
export function metricSeriesIdentity(attributes: Record<string, unknown> = {}) {
  let id = identities.get(attributes);
  if (id === undefined) identities.set(attributes, id = JSON.stringify(canonicalValue(attributes)));
  return id;
}

export function metricSeriesLabel(attributes: Record<string, unknown>, streamKey = '', streamLabel = '') {
  const label = Object.entries(JSON.parse(metricSeriesIdentity(attributes))).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(', ') || 'Attribute 없음';
  return streamKey ? `${streamLabel || 'stream'} [${streamKey.slice(0, 8)}], ${label}` : label;
}

export function pointIdentity(point: OtelMetricPoint) {
  return `${point.streamKey ?? ''}|${metricSeriesIdentity(point.attributes)}`;
}

// Cumulative sums require a previous point from the same uninterrupted stream.
// Unknown starts, resets, overlaps and legacy metadata produce a gap, never 0.
export function metricRates(points: OtelMetricPoint[]) {
  const previous = new Map<string, OtelMetricPoint>();
  return [...points].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id).map(point => {
    const id = pointIdentity(point);
    const last = previous.get(id);
    previous.set(id, point);
    const end = Date.parse(point.createdAt);
    const start = (point.startTimeUnixNano ?? 0) / 1_000_000;
    let value = Number.NaN;
    if (point.metricType === 'sum' && point.isMonotonic && start > 0 && start < end && Number.isFinite(point.value) && point.value >= 0) {
      if (point.temporality === 1 && (!last || start >= Date.parse(last.createdAt))) {
        value = point.value / ((end - start) / 1000);
      } else if (point.temporality === 2 && last?.isMonotonic && last.temporality === 2 && last.startTimeUnixNano === point.startTimeUnixNano && Number.isFinite(last.value) && last.value >= 0 && point.value >= last.value && Date.parse(last.createdAt) < end) {
        value = (point.value - last.value) / ((end - Date.parse(last.createdAt)) / 1000);
      }
    }
    return { ...point, value };
  });
}

/** 버킷에서 분위수 하나 — 백엔드 `bucketQuantile`과 같은 버킷 안 선형 보간이다. 관측이 없으면 NaN. */
export function bucketQuantile(bounds: number[], counts: number[], q: number) {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (!total || !bounds.length) return Number.NaN;
  const rank = q * total;
  let below = 0;
  for (const [i, count] of counts.entries()) {
    if (!count) continue;
    if (below + count < rank) { below += count; continue; }
    if (i >= bounds.length) return bounds[bounds.length - 1];
    const lower = i > 0 ? bounds[i - 1] : 0;
    return lower + (bounds[i] - lower) * ((rank - below) / count);
  }
  return bounds[bounds.length - 1];
}

/** 모든 표본이 버킷을 가진 histogram이면 격자 선과 대표 수치는 평균이 아니라 p95다(평균은 꼬리 지연을 숨긴다). */
export const hasBuckets = (points: OtelMetricPoint[]) =>
  points.length > 0 && points.every(point => point.metricType === 'histogram' && point.bucketBounds?.length && point.bucketCounts?.length === point.bucketBounds.length + 1);

/**
 * 표본마다 그 구간의 p95. 누적(temporality 2)은 같은 스트림·같은 시작의 앞 표본을 빼서 그 구간의 분포를 얻는다.
 * 앞 표본이 없거나 재시작(건수 감소)이면 NaN(선이 끊긴다), 그 구간에 관측이 없어도 NaN이다.
 */
export function histogramP95(points: OtelMetricPoint[]) {
  const previous = new Map<string, OtelMetricPoint>();
  return [...points].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id).map(point => {
    const id = pointIdentity(point);
    const last = previous.get(id);
    previous.set(id, point);
    let counts = point.bucketCounts ?? [];
    if (point.temporality === 2) {
      const before = last && last.startTimeUnixNano === point.startTimeUnixNano && last.bucketCounts?.length === counts.length ? last.bucketCounts : undefined;
      counts = before ? counts.map((count, i) => count - before[i]) : [];
      if (counts.some(count => count < 0)) counts = [];
    }
    return { ...point, value: bucketQuantile(point.bucketBounds ?? [], counts, 0.95) };
  });
}

// Display labels are never data keys: dots, quotes and separators in attributes
// must not merge different series or be interpreted as a Recharts object path.
export function buildMetricSeries(points: OtelMetricPoint[], unit = '', mode: 'raw' | 'rate' = 'raw', { cores = 0, mean = false }: {
  /** 코어 수를 이 수에 대한 비율로 바꾼다. */ cores?: number; /** 버킷이 있어도 수신 평균을 그린다. */ mean?: boolean;
} = {}) {
  const p95 = mode === 'raw' && !mean && hasBuckets(points);
  const resolved = mode === 'rate' ? metricRates(points) : p95 ? histogramP95(points) : points;
  const display = cores > 0 ? { unit: '%', factor: 100 / cores } : metricDisplayUnit(unit, Math.max(0, ...resolved.map(point => Math.abs(point.value)).filter(Number.isFinite)));
  if (mode === 'rate') display.unit = display.unit ? `${display.unit}/s` : '/s';
  const examples = new Map(resolved.map(point => [pointIdentity(point), point]));
  const identities = [...examples.keys()].sort();
  const series = identities.slice(0, MAX_METRIC_SERIES).map((signature, index) => {
    const example = examples.get(signature)!;
    return {
      signature,
      key: `series_${index}`,
      label: metricSeriesLabel(example.attributes ?? {}, example.streamKey, example.streamLabel),
    };
  });
  // 모든 시리즈가 같은 Attribute 하나로만 갈리면 값만 쓴다(`operation.name="batch.commit"` → `batch.commit`). 이름표와 범례가 짧아진다.
  const attrs = series.map(item => examples.get(item.signature)!).map(point => point.streamKey ? [] : Object.entries(point.attributes ?? {}));
  if (series.length > 1 && attrs.every(entries => entries.length === 1 && entries[0][0] === attrs[0][0]?.[0])) {
    const short = attrs.map(entries => typeof entries[0][1] === 'string' ? entries[0][1] : JSON.stringify(entries[0][1]));
    if (new Set(short).size === short.length) series.forEach((item, index) => { item.label = short[index]; });
  }
  const byIdentity = new Map(series.map(item => [item.signature, item.key]));
  const byTime = new Map<number, { t: number } & Record<string, number>>();
  for (const point of resolved) {
    const key = byIdentity.get(pointIdentity(point));
    if (!key) continue;
    // One export can stamp its attribute series milliseconds apart.
    const t = mode === 'rate' ? Date.parse(point.createdAt) : Math.round(Date.parse(point.createdAt) / 1000) * 1000;
    const row = byTime.get(t) ?? { t };
    row[key] = point.value * display.factor;
    byTime.set(t, row);
  }
  const chartData = [...byTime.values()].sort((a, b) => a.t - b.t);
  return {
    chartData,
    series,
    truncatedSeries: identities.length - series.length,
    gaps: splitGaps(chartData).gaps,
    display,
    skippedRatePoints: mode === 'rate' ? resolved.filter(point => !Number.isFinite(point.value)).length : 0,
    /** 선이 무엇인가: 버킷 histogram은 p95, 버킷 없는 histogram은 수신 평균, 그 밖은 원값·초당 증가량. */
    stat: p95 ? 'p95' as const : points[0]?.metricType === 'histogram' ? '평균' as const : undefined,
  };
}

/** 공백 [a, b]마다 가운데에 값 없는 행을 넣는다. connectNulls가 꺼진 선은 거기서 끊긴다. */
export function breakAtGaps<T extends { t: number }>(rows: T[], gaps: [number, number][]): T[] {
  const breaks = gaps.filter(([a, b]) => rows.some(row => row.t <= a) && rows.some(row => row.t >= b)).map(([a, b]) => ({ t: (a + b) / 2 }) as T);
  return breaks.length ? [...rows, ...breaks].sort((x, y) => x.t - y.t) : rows;
}
