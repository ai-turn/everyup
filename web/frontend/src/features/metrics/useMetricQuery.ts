import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { parseTimeRange, type GlobalTimeRange } from '../../components/common';

export interface MetricWindow {
  range: GlobalTimeRange;
  from: string;
  to: string;
}

function createWindow(range: GlobalTimeRange): MetricWindow {
  const to = Date.now();
  return { range, from: new Date(to - Number.parseInt(range) * 3_600_000).toISOString(), to: new Date(to).toISOString() };
}

export function useMetricWindow(range: GlobalTimeRange, refreshKey = 0): MetricWindow {
  return useMemo(() => {
    void refreshKey;
    return createWindow(range);
  }, [range, refreshKey]);
}

type MetricChanges = { range?: GlobalTimeRange; metricTarget?: string | null; metricSearch?: string | null; metricType?: string | null; metricUnit?: string | null; metric?: string | null; metricAttributes?: string | null; metricSeries?: string | null; metricMode?: string | null };
const DETAIL_KEYS = ['metricTarget', 'metric', 'metricType', 'metricUnit', 'metricAttributes', 'metricSeries', 'metricMode'] as const;

export function useMetricQuery() {
  const [params, setParams] = useLiveSearchParams();
  const navigate = useNavigate();
  // 상세 보기를 연 뒤 쌓은 기록 수(router state). 닫기는 그만큼 뒤로 가서, 닫은 뒤 뒤로 가기가 상세를 다시 열지 않는다.
  // 링크로 바로 연 상세는 0이라 메트릭 조건만 지운다(replace).
  const depth = (useLocation().state as { metricDepth?: number } | null)?.metricDepth ?? 0;
  const open = params.has('metric');
  const update = useCallback((changes: MetricChanges, replace = false) => {
    const opened = 'metric' in changes ? Boolean(changes.metric) : open;
    const metricDepth = !opened ? 0 : open ? (depth ? depth + (replace ? 0 : 1) : 0) : (replace ? 0 : 1);
    setParams(current => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value); else next.delete(key);
      }
      return next;
    }, { replace, state: metricDepth ? { metricDepth } : null });
  }, [setParams, open, depth]);
  const closeDetail = useCallback(() => {
    if (depth) navigate(-depth);
    else update(Object.fromEntries(DETAIL_KEYS.map(key => [key, null])), true);
  }, [depth, navigate, update]);

  return {
    range: parseTimeRange(params.get('range')) ?? '6h',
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
    update,
    /** 상세 보기(대화 상자)를 닫는다. */
    closeDetail,
  };
}
