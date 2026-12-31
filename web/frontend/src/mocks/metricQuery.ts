import type { MetricQueryResult, OtelMetricPoint } from '../services/api';

function seriesID(point: OtelMetricPoint) {
  return point.streamKey ? JSON.stringify({ stream: point.streamKey, attributes: point.attributes ?? {} }) : JSON.stringify(point.attributes ?? {});
}

export function filterMetricPoints(points: OtelMetricPoint[], query: URLSearchParams, applySeries = true) {
  const attributes = JSON.parse(query.get('attributes') || '{}') as Record<string, unknown>;
  const selected = query.has('series') ? JSON.parse(query.get('series')!) as string[] : null;
  return points.filter(point =>
    (!query.get('from') || Date.parse(point.createdAt) >= Date.parse(query.get('from')!)) &&
    (!query.get('to') || Date.parse(point.createdAt) <= Date.parse(query.get('to')!)) &&
    (!query.get('type') || point.metricType === query.get('type') && (point.unit ?? '') === (query.get('unit') ?? '')) &&
    Object.entries(attributes).every(([key, value]) => Object.prototype.hasOwnProperty.call(point.attributes ?? {}, key) && point.attributes?.[key] === value) &&
    (!applySeries || selected === null || selected.includes(seriesID(point))),
  );
}

/** 서버처럼 창 안의 점 간격을 고르게 한다. 데모 표본은 최근일수록 촘촘하다(1분, 5분, 30분). 시리즈의 마지막 점은 늘 남는다. */
export function evenly(points: OtelMetricPoint[], query: URLSearchParams) {
  const span = (Date.parse(query.get('to') ?? '') || Date.now()) - Date.parse(query.get('from') ?? '');
  const gap = span > 25 * 3_600_000 ? 29.5 * 60_000 : span > 2 * 3_600_000 ? 4.5 * 60_000 : 0;
  if (!gap) return points;
  const next = new Map<string, number>();
  return [...points].reverse().filter((point) => {
    const id = seriesID(point), at = Date.parse(point.createdAt);
    if ((next.get(id) ?? Infinity) - at < gap) return false;
    next.set(id, at);
    return true;
  }).reverse();
}

export function mockMetricQuery(points: OtelMetricPoint[], query: URLSearchParams): MetricQueryResult {
  const scoped = filterMetricPoints(points, query, false);
  const ids = [...new Set(scoped.map(point => seriesID(point)))].sort();
  const selectedSeries = query.has('series') ? JSON.parse(query.get('series')!) as string[] : ids.slice(0, 6);
  const selected = scoped.filter(point => selectedSeries.includes(seriesID(point))).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id);
  return {
    series: ids.slice(0, 200).map(id => {
      const point = scoped.find(item => seriesID(item) === id)!;
      return { id, attributes: point.attributes ?? {}, streamKey: point.streamKey, streamLabel: point.streamLabel };
    }),
    selectedSeries,
    seriesTruncated: ids.length > 200,
    points: selected.slice(-5000),
    pointsTruncated: selected.length > 5000,
    pointLimit: 5000,
  };
}
