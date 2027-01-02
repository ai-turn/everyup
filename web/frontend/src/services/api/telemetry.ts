import type { TrafficOwner } from './services';

/** 로그와 요청을 읽을 곳: 앱 하나, 컨테이너 하나, 또는 서버의 모든 앱과 컨테이너. 셋의 주소는 끝이 같다. */
export type TrafficSource =
  | { kind: 'direct'; observedServiceId: string }
  | { kind: 'agent'; agentId: string; serviceKey: string }
  | { kind: 'server'; serverId: string };

export const trafficPath = (source: TrafficSource) => source.kind === 'direct' ? `/observed-services/${source.observedServiceId}`
  : source.kind === 'agent' ? `/agents/${source.agentId}/services/${encodeURIComponent(source.serviceKey)}`
    : `/servers/${source.serverId}`;

// Shared OpenTelemetry read models used by Agent-discovered and direct
// Observed Services.
export interface OtelMetricName {
  metricName: string;
  metricType: 'gauge' | 'sum' | 'histogram';
  unit?: string;
  lastAt: string;
  lastReceivedAt?: string;
  description?: string;
  breached?: boolean;
  conflicting?: boolean;
  freshSeries?: number;
}

export interface OtelMetricHealth {
  metrics: OtelMetricName[];
  checkedAt: string;
  freshnessSeconds: number;
  /** 하루에 새로 저장하는 시리즈의 상한. 앱이 이 수를 넘었을 때만 있다. */
  seriesLimit?: number;
  /** 컨테이너가 도는 서버의 코어 수. 컨테이너가 아니거나 모르면 없다. */
  cores?: number;
}

export interface ObservedServiceMetricName extends OtelMetricName {
  /** 직접 연결 앱. Docker 컨테이너의 메트릭은 빈 문자열이고 agentId·serviceKey가 대상을 말한다. */
  serviceId: string;
  agentId?: string;
  serviceKey?: string;
}

export interface OtelMetricPoint {
  id: number;
  metricName: string;
  metricType: string;
  unit?: string;
  attributes?: Record<string, unknown>;
  value: number;
  count?: number;
  total?: number;
  createdAt: string;
  receivedAt?: string;
  description?: string;
  resource?: Record<string, string>;
  scope?: { name?: string; version?: string };
  streamKey?: string;
  streamLabel?: string;
  temporality?: number;
  isMonotonic?: boolean;
  startTimeUnixNano?: number;
  /** 명시적 버킷 histogram만: N개의 상한과 N+1개의 버킷 건수(마지막은 +Inf). 격자 차트가 표본마다 p95를 계산한다. */
  bucketBounds?: number[];
  bucketCounts?: number[];
}

export interface MetricQuery {
  name: string;
  from?: string;
  to?: string;
  type?: string;
  unit?: string;
  attributes?: string;
  series?: string;
  /** 차트가 기간을 몇 칸으로 그리는가. 서버가 칸마다 필요한 표본만 보낸다. */
  samples?: number;
}

export interface MetricQueryResult {
  points: OtelMetricPoint[];
  series: { id: string; attributes: Record<string, unknown>; streamKey?: string; streamLabel?: string }[];
  selectedSeries: string[];
  seriesTruncated: boolean;
  pointsTruncated: boolean;
  pointLimit: number;
}

/** `samples`를 준 조회의 응답. 시리즈마다 같은 것은 `streams`에 한 번만 있고, 표본은 `s`번째 시리즈의 것이다. */
export interface PackedMetricQueryResult extends MetricQueryResult {
  streams?: Omit<OtelMetricPoint, 'id' | 'value' | 'createdAt' | 'bucketCounts'>[];
  samples?: { s: number; t: string; v: number; c?: number; sum?: number; start?: number; b?: number[] }[];
}

export function unpackMetricQuery({ streams, samples, ...result }: PackedMetricQueryResult): MetricQueryResult {
  if (!streams || !samples) return result;
  return {
    ...result,
    points: samples.map(({ s, t, v, c, sum, start, b }, id) => ({
      ...streams[s], id, createdAt: t, value: v, count: c, total: sum, startTimeUnixNano: start,
      bucketBounds: b && streams[s].bucketBounds, bucketCounts: b,
    })),
  };
}

export function metricQueryString(params: MetricQuery) {
  return new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined) as [string, string][]);
}

// Latency distribution recovered from an explicit histogram's stored buckets.
// Null when the metric is not an explicit-bucket histogram — an average-only
// shape (gauge, sum, exponential histogram, summary) has no recoverable tail.
export interface MetricExemplar {
  traceId: string;
  spanId?: string;
  value: number;
  time: string;
}

export interface OtelHistogramQuantiles {
  truncated?: boolean;
  metricName: string;
  unit?: string;
  count: number;
  p50: number;
  p95: number;
  p99: number;
  // Tail measurements that carry a trace ID, slowest first.
  exemplars?: MetricExemplar[];
}

// One trace collapsed to a row. Reachable regardless of whether the trace was
// projected into api_requests, which only keeps HTTP server spans.
export interface TraceSummary {
  traceId: string;
  name: string;
  kind: string;
  serviceName?: string;
  startTime: string;
  durationMs: number;
  spanCount: number;
  errorCount: number;
}

export interface TraceListQuery {
  from?: string;
  to?: string;
  minDurationMs?: number;
  errorsOnly?: boolean;
  sort?: 'recent' | 'slowest';
  limit?: number;
}

// Shared API trace projections used by Agent-discovered and direct Observed
// Services.
export interface ApiRequestStatBucket {
  time: string;
  count: number;
  errorCount: number;
  // 상태 코드 분류별 건수(쌓은 막대). errorCount는 그대로 5xx 또는 OTel ERROR다.
  count2xx: number;
  count3xx: number;
  count4xx: number;
  count5xx: number;
  p50: number;
  p95: number;
  p99: number;
  timed: number;
}

export interface ApiRequestStats {
  buckets: ApiRequestStatBucket[];
  /** 서버를 물었을 때만: 같은 요청을 앱과 컨테이너마다 센 것. 요청이 없던 대상은 오지 않는다. */
  targets?: ApiRequestTargetCount[];
}

export interface ApiRequestTargetCount extends TrafficOwner {
  count: number; errorCount: number; p95: number; timed: number;
  /** 구간별 값. 순서와 길이가 `buckets`와 같다. p95가 0이면 측정한 요청이 없다. */
  series: { count: number[]; errorCount: number[]; p95: number[] };
}

export interface ApiRequestStatusSummary {
  count2xx: number;
  count3xx: number;
  count4xx: number;
  count5xx: number;
  countOther: number;
  // Same definitions as the trends chart: 5xx or OTel ERROR, p95 over timed requests only.
  errorCount: number;
  p95: number;
  timed: number;
}

/**
 * 창 안의 요청 수와 오류 수. 직접 연결 앱(serviceId), 컨테이너(agentId + serviceKey), 그 Docker Collector가 받은 요청 전체(agentId만)다.
 * 요청이 없던 대상은 오지 않는다.
 */
export interface ApiRequestCount {
  serviceId?: string;
  agentId?: string;
  serviceKey?: string;
  count: number;
  errorCount: number;
}

/** Endpoint 표 스파크라인의 한 구간. 요청이 있던 구간만 온다. */
export interface ApiEndpointPoint {
  time: string;
  count: number;
  errorCount: number;
  p95: number;
}

// One method + path template over a window; path is the raw path when there is no template.
// 서버를 물었으면 누구의 Endpoint인지도 온다. 같은 경로라도 앱이 다르면 다른 줄이다.
export interface ApiEndpointStat extends TrafficOwner {
  method: string;
  path: string;
  count: number;
  errorCount: number;
  p50: number;
  p95: number;
  p99: number;
  timed: number;
  /** 구간별 오류·p95. */
  series?: ApiEndpointPoint[];
}

/** 오류 유형: 같은 Endpoint가 같은 상태 코드·메시지로 실패한 요청들. 서버를 물었으면 누구의 것인지도 온다. */
export interface ApiRequestErrorGroup extends TrafficOwner {
  method: string;
  path: string;
  statusCode: number;
  message: string;
  count: number;
  firstAt: string;
  lastAt: string;
  /** 구간별 건수. 비어 있는 구간은 오지 않는다. */
  series: { time: string; count: number }[];
}

/** 앞의 200개까지만 온다. 나머지 값은 자르지 않은 전체의 합계다. */
export interface ApiRequestErrorGroups {
  groups: ApiRequestErrorGroup[];
  /** 오류 유형의 전체 개수. */
  total: number;
  count5xx: number;
  count4xx: number;
  /** 400 미만으로 응답했지만 OpenTelemetry가 오류로 기록한 요청. */
  countOtel: number;
}

// Problem first (errors, then p95). 앞의 200개까지만 온다.
export interface ApiEndpointStats {
  endpoints: ApiEndpointStat[];
  /** Endpoint의 전체 개수. */
  total: number;
  /** 모든 Endpoint의 요청과 오류. */
  count: number;
  errorCount: number;
}

/** 오류 유형과 Endpoint 조회. from~to의 묶음을 세고, 추이는 series 창(없으면 같은 창)에서 구간별로 센다. */
export interface RequestGroupParams { from: string; to: string; series?: { from: string; to: string } }

export function requestGroupQuery({ from, to, series }: RequestGroupParams): URLSearchParams {
  return new URLSearchParams({ from, to, ...(series ? { seriesFrom: series.from, seriesTo: series.to } : {}) });
}

/** 한 기간의 요청 추이, 오류 유형, Endpoint. */
export interface ApiRequestOverview { stats: ApiRequestStats; errors: ApiRequestErrorGroups; endpoints: ApiEndpointStats }
