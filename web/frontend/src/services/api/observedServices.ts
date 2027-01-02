import { metricQueryString, requestGroupQuery, trafficPath, unpackMetricQuery, type MetricQuery, type PackedMetricQueryResult, type RequestGroupParams } from './telemetry';
import { request } from './base';
import type { ApiRequest, LogEntry, LogHistogram, LogLevel, LogPattern } from './services';
import type { DirectSetupStatus } from './agents';
import type {
  ApiEndpointStats,
  ApiRequestCount,
  ApiRequestErrorGroups,
  ApiRequestStats,
  ApiRequestStatusSummary,
  TrafficSource,
  TraceListQuery,
  TraceSummary,
  OtelHistogramQuantiles,
  OtelMetricName,
  OtelMetricHealth,
  OtelMetricPoint,
  ObservedServiceMetricName,
} from './telemetry';

export type TelemetrySignal = 'logs' | 'metrics' | 'traces';

export interface ObservedService {
  id: string;
  name: string;
  serverId: string;
  signals: TelemetrySignal[];
  logLevelFilter?: LogLevel[];
  apiExcludePaths?: string[];
  /** 앱을 연결할 때 고른 방법. 언어면 서비스를 명령으로 연결할 수 있고, server-logs와 auto는 서버의 Collector가 보낸다. */
  setup?: 'server-logs' | 'auto' | 'node' | 'python' | 'java' | 'dotnet' | 'go';
  isActive: boolean;
  apiKeyMasked?: string;
  lastSeenAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ObservedServiceInput {
  name: string;
  /** 수정 요청에서도 필수다. */
  serverId: string;
  signals: TelemetrySignal[];
  /** 만들 때만 정한다. */
  setup?: ObservedService['setup'];
}

export interface ObservedServiceSetup extends ObservedService {
  apiKey: string;
}

export interface LogQuery {
  level?: LogLevel;
  search?: string;
  // Exact match on one structured attribute, e.g. http.route=/orders.
  attrKey?: string;
  attrValue?: string;
  traceId?: string;
  // One LogPattern, from the logs page.
  fingerprint?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface DirectMetricPointQuery {
  name: string;
  from?: string;
  to?: string;
  limit?: number;
}

export interface DirectApiRequestQuery {
  search?: string;
  errorsOnly?: boolean;
  traceId?: string;
  from?: string;
  to?: string;
  minStatus?: number;
  maxStatus?: number;
  /** One endpoint from the endpoint table: exact method + template match. */
  method?: string;
  pathTemplate?: string;
  /** Exact error-group message. Empty means the group with no message. */
  errorMessage?: string;
  limit?: number;
  offset?: number;
}

function logQuery(params?: LogQuery): URLSearchParams {
  const query = new URLSearchParams();
  query.set('limit', String(params?.limit ?? 100));
  if (params?.offset) query.set('offset', String(params.offset));
  if (params?.level) query.set('level', params.level);
  if (params?.search) query.set('search', params.search);
  if (params?.attrKey) { query.set('attrKey', params.attrKey); query.set('attrValue', params.attrValue ?? ''); }
  if (params?.traceId) query.set('traceId', params.traceId);
  if (params?.fingerprint) query.set('fingerprint', params.fingerprint);
  if (params?.from) query.set('from', params.from);
  if (params?.to) query.set('to', params.to);
  return query;
}

function apiRequestQuery(params?: DirectApiRequestQuery): URLSearchParams {
  const query = new URLSearchParams();
  query.set('limit', String(params?.limit ?? 100));
  if (params?.offset) query.set('offset', String(params.offset));
  if (params?.search) query.set('search', params.search);
  if (params?.errorsOnly) query.set('errorsOnly', 'true');
  if (params?.traceId) query.set('traceId', params.traceId);
  if (params?.from) query.set('from', params.from);
  if (params?.to) query.set('to', params.to);
  if (params?.minStatus) query.set('minStatus', String(params.minStatus));
  if (params?.maxStatus) query.set('maxStatus', String(params.maxStatus));
  if (params?.method) query.set('method', params.method);
  if (params?.pathTemplate) query.set('pathTemplate', params.pathTemplate);
  if (params?.errorMessage !== undefined) query.set('errorMessage', params.errorMessage);
  return query;
}

export const observedServicesApi = {
  getObservedServices: (signal?: TelemetrySignal) =>
    request<ObservedService[]>(`/observed-services${signal ? `?signal=${signal}` : ''}`),

  getObservedService: (id: string) =>
    request<ObservedService>(`/observed-services/${id}`),

  createObservedService: (data: ObservedServiceInput) =>
    request<ObservedServiceSetup>('/observed-services', { method: 'POST', body: JSON.stringify(data) }),

  updateObservedService: (id: string, data: ObservedServiceInput) =>
    request<ObservedService>(`/observed-services/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  deleteObservedService: (id: string) =>
    request<void>(`/observed-services/${id}`, { method: 'DELETE' }),

  rotateObservedServiceKey: (id: string) =>
    request<ObservedServiceSetup>(`/observed-services/${id}/rotate-key`, { method: 'POST' }),

  revokeObservedServiceKey: (id: string) =>
    request<ObservedService>(`/observed-services/${id}/revoke-key`, { method: 'POST' }),

  // 앱, 컨테이너, 서버(그 앱과 컨테이너 모두)의 로그는 같은 조건을 받고 같은 모양으로 답한다.
  getLogs: (source: TrafficSource, params?: LogQuery) =>
    request<{ data: LogEntry[]; total: number }>(`${trafficPath(source)}/logs?${logQuery(params)}`),

  getLogHistogram: (source: TrafficSource, params?: Omit<LogQuery, 'limit' | 'offset'>) => {
    const query = logQuery(params);
    query.delete('limit');
    return request<LogHistogram>(`${trafficPath(source)}/log-histogram?${query}`);
  },

  /** 숫자·ID만 다른 오류·경고를 하나로 센다. 오류 먼저, 많은 순으로 50개까지다. */
  getFrequentLogs: (source: TrafficSource, params?: Omit<LogQuery, 'limit' | 'offset'>) => {
    const query = logQuery(params);
    query.delete('limit');
    return request<{ patterns: LogPattern[]; total: number }>(`${trafficPath(source)}/log-patterns?${query}`);
  },

  getObservedServiceLogFilter: (id: string) =>
    request<{ levels: LogLevel[] }>(`/observed-services/${id}/log-filter`),

  setObservedServiceLogFilter: (id: string, levels: LogLevel[]) =>
    request<{ levels: LogLevel[] }>(`/observed-services/${id}/log-filter`, {
      method: 'PUT',
      body: JSON.stringify({ levels }),
    }),

  getObservedServiceMetricCatalog: () =>
    request<ObservedServiceMetricName[]>('/observed-services/metric-catalog'),

  /** 모든 앱과 컨테이너의 요청 수와 오류 수를 한 번에 받는다(서버 상태 판정용). 창은 1시간까지다. */
  getRequestCounts: ({ from, to }: { from: string; to: string }) =>
    request<ApiRequestCount[]>(`/observed-services/request-counts?${new URLSearchParams({ from, to })}`),

  getObservedServiceMetricHealth: (id: string) =>
    request<OtelMetricHealth>(`/observed-services/${id}/otel-metrics/health`),
  getObservedServiceOtelMetricNames: (id: string) =>
    request<OtelMetricName[]>(`/observed-services/${id}/otel-metrics`),

  getObservedServiceOtelMetricPoints: (id: string, params: DirectMetricPointQuery) => {
    const query = new URLSearchParams({ name: params.name });
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.limit) query.set('limit', String(params.limit));
    return request<OtelMetricPoint[]>(`/observed-services/${id}/otel-metrics/points?${query}`);
  },

  queryObservedServiceMetric: (id: string, params: MetricQuery, signal?: AbortSignal) =>
    request<PackedMetricQueryResult>(`/observed-services/${id}/otel-metrics/query?${metricQueryString(params)}`, { signal }).then(unpackMetricQuery),

  // Trace discovery: the only path to a trace api_requests did not project.
  getObservedServiceTraces: (id: string, params?: TraceListQuery) => {
    const query = new URLSearchParams();
    if (params?.from) query.set('from', params.from);
    if (params?.to) query.set('to', params.to);
    if (params?.minDurationMs) query.set('minDurationMs', String(params.minDurationMs));
    if (params?.errorsOnly) query.set('errorsOnly', 'true');
    if (params?.sort === 'slowest') query.set('sort', 'slowest');
    if (params?.limit) query.set('limit', String(params.limit));
    return request<TraceSummary[]>(`/observed-services/${id}/traces?${query}`);
  },
  // p50/p95/p99 from an explicit histogram's buckets; null for other shapes.
  getObservedServiceOtelMetricQuantiles: (id: string, params: MetricQuery, signal?: AbortSignal) =>
    request<OtelHistogramQuantiles | null>(`/observed-services/${id}/otel-metrics/quantiles?${metricQueryString(params)}`, { signal }),

  getObservedServiceRequests: (id: string, params?: DirectApiRequestQuery) =>
    request<{ data: ApiRequest[]; total: number }>(`/observed-services/${id}/requests?${apiRequestQuery(params)}`),

  getObservedServiceRequestStats: (
    id: string,
    params?: { from?: string; to?: string; bucketMins?: number },
  ) => {
    const query = new URLSearchParams();
    if (params?.from) query.set('from', params.from);
    if (params?.to) query.set('to', params.to);
    if (params?.bucketMins) query.set('bucketMins', String(params.bucketMins));
    return request<ApiRequestStats>(`/observed-services/${id}/request-stats?${query}`);
  },

  getObservedServiceRequestStatusSummary: (
    id: string,
    params?: { from?: string; to?: string },
  ) => {
    const query = new URLSearchParams();
    if (params?.from) query.set('from', params.from);
    if (params?.to) query.set('to', params.to);
    return request<ApiRequestStatusSummary>(`/observed-services/${id}/request-status-summary?${query}`);
  },

  getObservedServiceRequestEndpoints: (id: string, params: RequestGroupParams) => {
    const query = requestGroupQuery(params);
    return request<ApiEndpointStats>(`/observed-services/${id}/request-endpoints?${query}`);
  },

  // 오류 유형(Endpoint + 상태 코드 + 메시지), 5xx 먼저 많은 순.
  getObservedServiceRequestErrors: (id: string, params: RequestGroupParams) => {
    const query = requestGroupQuery(params);
    return request<ApiRequestErrorGroups>(`/observed-services/${id}/request-errors?${query}`);
  },

  // Per data type receipts; the list and detail read 'traces' from it.
  getObservedServiceSetupStatus: (id: string) =>
    request<DirectSetupStatus>(`/observed-services/${id}/setup-status`),

  getObservedServiceApiExclusions: (id: string) =>
    request<{ paths: string[] }>(`/observed-services/${id}/api-exclusions`),

  setObservedServiceApiExclusions: (id: string, paths: string[]) =>
    request<{ paths: string[] }>(`/observed-services/${id}/api-exclusions`, {
      method: 'PUT',
      body: JSON.stringify({ paths }),
    }),
};
