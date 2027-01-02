import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { useTimeRange } from '../../hooks/useTimeRange';
import { windowOf, type GlobalTimeRange } from '../../components/common/timeRange';

export interface MetricWindow {
  range: GlobalTimeRange;
  from: string;
  to: string;
}

function createWindow(range: GlobalTimeRange): MetricWindow {
  const [from, to] = windowOf(range).map((time) => new Date(time).toISOString());
  return { range, from, to };
}

export function useMetricWindow(range: GlobalTimeRange, refreshKey = 0): MetricWindow {
  return useMemo(() => {
    void refreshKey;
    return createWindow(range);
  }, [range, refreshKey]);
}

const KEYS = ['metricTarget', 'metric', 'metricType', 'metricUnit', 'metricAttributes', 'metricSeries', 'metricMode'] as const;
export type MetricChanges = Partial<Record<(typeof KEYS)[number] | 'metricSearch', string | null>>;

/** 고른 조회 조건(주소의 값). */
export interface MetricFilter { attributes: string; series: string; mode: 'raw' | 'rate' | null }
export const NO_FILTER: MetricFilter = { attributes: '', series: '', mode: null };

export function readFilters(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}

export const filterCount = ({ attributes, series, mode }: MetricFilter) => Object.keys(readFilters(attributes)).length + Number(Boolean(series)) + Number(mode !== null);

function change(current: URLSearchParams, changes: MetricChanges) {
  for (const [key, value] of Object.entries(changes)) {
    if (value) current.set(key, value); else current.delete(key);
  }
  return current;
}

export function useMetricQuery() {
  const [params, setParams] = useLiveSearchParams();
  const navigate = useNavigate();
  const { range } = useTimeRange();
  // 그래프를 펼치면 기록이 하나 쌓이고 이 표시가 남는다. 펼친 채 다른 그래프로 바꾸거나 조건을 고르면 그 기록을 고쳐 써서
  // 뒤로 가기 한 번이면 접힌다.
  const state = useLocation().state as { metricOpened?: true } | null;
  const opened = params.has('metric');

  /** 그래프를 펼친다(openMetricChanges). */
  const open = useCallback((changes: MetricChanges) =>
    setParams(current => change(current, changes), opened ? { replace: true, state } : { state: { metricOpened: true } }), [setParams, opened, state]);
  /** 펼친 그래프의 조회 조건을 바꾼다. */
  const tune = useCallback((changes: MetricChanges) => setParams(current => change(current, changes), { replace: true, state }), [setParams, state]);
  const close = useCallback(() => {
    if (state?.metricOpened) navigate(-1);
    else setParams(current => change(current, Object.fromEntries(KEYS.map(key => [key, null]))), { replace: true });
  }, [state, navigate, setParams]);
  // 표시를 지운다: 펼친 채 검색어를 바꾸고 접었을 때 뒤로 가면 앞의 검색어로 돌아간다.
  const setSearch = useCallback((value: string | null) => setParams(current => change(current, { metricSearch: value }), { replace: true }), [setParams]);

  return {
    range,
    // Docker service tabs also use q for logs and requests.
    search: params.get('metricSearch') ?? '',
    metricTarget: params.get('metricTarget'),
    metric: params.get('metric'),
    metricType: params.get('metricType'),
    metricUnit: params.get('metricUnit'),
    attributes: params.get('metricAttributes') ?? '',
    series: params.get('metricSeries') ?? '',
    // null = not chosen: a sum shows its rate when one can be computed.
    mode: params.get('metricMode') === 'rate' ? 'rate' as const : params.get('metricMode') === 'raw' ? 'raw' as const : null,
    open, tune, close, setSearch,
  };
}
