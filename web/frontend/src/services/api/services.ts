import { request } from './base';
import type { ServiceHistoryPoint, TimelineIncident } from './agents';
import type { ActiveMaintenance } from './maintenance';

// --- Types ---

export type LogLevel = 'error' | 'warn' | 'info' | 'debug' | 'trace';

export interface LogHistogramBucket {
  time: string;
  error: number;
  warn: number;
  info: number;
  debug: number;
  trace: number;
}

export interface LogSample {
  level: LogLevel;
  message: string;
  createdAt: string;
}

/** One log service's last 24h, keyed like ingest: direct by serviceId, Docker by agentId + serviceName. */
export interface LogServiceSummary {
  serviceId?: string;
  agentId?: string;
  serviceName: string;
  error: number;
  warn: number;
  /** Newest error in the window, else the newest warn. */
  latest?: LogSample;
  /** When logs of any level last arrived — also for services quiet all day. */
  lastReceivedAt?: string;
  /** Hourly error/warn counts; empty hours are omitted. */
  buckets: LogHistogramBucket[];
}

/** Error/warn logs that differ only in numbers or ids, counted over the last 24h. */
export interface LogPattern {
  fingerprint: string;
  level: LogLevel;
  serviceId?: string;
  agentId?: string;
  serviceName: string;
  /** The newest occurrence, verbatim. */
  message: string;
  count: number;
  /** Over everything retained, so a pattern first seen inside the window is new. */
  firstSeen: string;
  lastSeen: string;
}

export interface LinkedRequest {
  id: number;
  method: string;
  path: string;
  statusCode: number;
  isError: boolean;
}

export interface LogEntry {
  id: number;
  serviceId: string;
  agentId?: string;
  serviceName?: string;
  level: LogLevel;
  message: string;
  metadata?: Record<string, unknown>;
  source?: 'internal' | 'otlp';
  fingerprint?: string;
  traceId?: string;
  spanId?: string;
  createdAt: string;
  linkedRequest?: LinkedRequest;
}

export interface ApiRequest {
  id: number;
  serviceId: string;
  requestId: string;
  method: string;
  path: string;
  pathTemplate: string;
  route?: string;
  serviceName?: string;
  traceId?: string;
  spanId?: string;
  statusCode: number;
  durationMs: number;
  clientIp?: string;
  error?: string;
  isError: boolean;
  createdAt: string;
}

export interface TraceSpanEvent {
  name: string;
  timeUnixNano?: number;
  attributes?: Record<string, unknown>;
}

export interface TraceSpan {
  id: number;
  serviceId?: string;
  serviceName?: string;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: string;
  startUnixNano: number;
  endUnixNano: number;
  durationMs: number;
  statusCode?: string;
  statusMessage?: string;
  attributes?: Record<string, unknown>;
  events?: TraceSpanEvent[];
  resource?: Record<string, unknown>;
  createdAt: string;
}

export interface TraceDetail {
  traceId: string;
  spans: TraceSpan[];
  logs: LogEntry[];
  apiRequests: ApiRequest[];
}

export interface AuditEvent {
  id: number;
  userId: number;
  username: string;
  action: string;
  traceId?: string;
  metadata?: string;
  createdAt: string;
}

/** push는 하트비트다. EveryUp이 확인하지 않고, 정기 작업이 보내는 신호를 기다린다. */
export type UptimeMonitorType = 'http' | 'tcp' | 'icmp' | 'push';
/** HTTP 키워드 조건. contains = 응답에 있어야 성공, absent = 없어야 성공. */
export type UptimeKeywordMode = 'contains' | 'absent';

/** HTTP만 쓰는 요청·응답 검사 설정. 비어 있으면 GET에 키워드 검사 없음이다. */
export interface UptimeHttpOptions {
  method?: string;
  /** 인증류 헤더 값은 서버가 `***`로 가린다. 그대로 돌려보내면 저장된 값이 유지된다. */
  headers?: Record<string, string>;
  body?: string;
  keyword?: string;
  keywordMode?: UptimeKeywordMode;
  keywordCaseSensitive?: boolean;
}
export type UptimeMonitorStatus = 'healthy' | 'unhealthy' | 'unknown';

export interface UptimeMonitor extends UptimeHttpOptions {
  id: string;
  name: string;
  serverId: string;
  type: UptimeMonitorType;
  isActive: boolean;
  url: string;
  port?: number;
  method: string;
  expectedStatus: number;
  timeout: number;
  interval: number;
  status: UptimeMonitorStatus;
  lastCheckAt?: string;
  /** 최근 24시간. 체크가 없으면 없다 — 0은 모두 실패했다는 뜻이다. */
  uptime?: number;
  /** 최근 24시간 성공한 체크의 평균(ms). 성공한 체크가 없으면 없다. */
  responseTime?: number;
  /** 최근 성공한 체크의 응답 시간(ms), 오래된 것부터. 목록 스파크라인용. */
  latencyHistory?: number[];
  /** HTTPS 체크가 마지막으로 본 인증서 만료 시각. 주소를 바꾸면 비워진다. */
  certExpiresAt?: string;
  /** 목록에서 요청한 최근 10회 체크. []는 기록 없음, 생략은 상세 확인 불가. */
  recentChecks?: UptimeMonitorMetric[];
  activeIncident?: TimelineIncident;
  /** 지금 들어 있는 점검(점검 중). 없으면 점검 중이 아니다. */
  maintenance?: ActiveMaintenance;
  /** 하트비트만. 신호 주소의 비밀 부분(`/api/v1/push/{pushToken}`). */
  pushToken?: string;
  /** 하트비트만. 신호가 늦어도 되는 시간(초). */
  gracePeriod?: number;
  /** 하트비트만. 마지막으로 신호를 받은 시각. */
  lastPushAt?: string;
}

export interface UptimeMonitorInput extends UptimeHttpOptions {
  name: string;
  serverId?: string;
  type: UptimeMonitorType;
  url?: string;
  host?: string;
  port?: number;
  expectedStatus?: number;
  timeout?: number;
  interval?: number;
  isActive?: boolean;
  /** 하트비트만(초). */
  gracePeriod?: number;
  /** 추가할 때만. true면 서버가 이 모니터의 다운 알림 규칙을 함께 만든다. */
  alertOnDown?: boolean;
}

export interface UptimeMonitorMetric {
  id: number;
  serviceId: string;
  status: 'success' | 'failure';
  responseTime: number;
  statusCode?: number;
  errorMessage?: string;
  /** errorMessage 뒤의 원문 오류. 상세 툴팁에서만 보인다. 이전 기록에는 없다. */
  errorDetail?: string;
  checkedAt: string;
}

export interface UptimeMonitorSummary {
  serviceId: string;
  totalChecks: number;
  successfulChecks: number;
  failedChecks: number;
  uptime: number;
  avgResponseTime: number;
  minResponseTime: number;
  maxResponseTime: number;
}

export interface UptimeMonitorDay {
  date: string;
  /** maintenance = 그날 체크가 모두 점검 중이었다(업타임 없음). */
  status: 'up' | 'partial' | 'down' | 'maintenance';
  /** 점검 중 체크를 뺀 업타임. 그날 체크가 모두 점검 중이면 없다. */
  uptime?: number;
  /** 점검 중 체크를 뺀 체크 수와 성공 수. */
  checks?: number;
  success?: number;
  /** 점검 중 체크 수와 그 가운데 실패 수. 업타임에 세지 않는다. */
  maintenance?: number;
  maintenanceFailures?: number;
}

export interface UptimeMonitorHistory {
  percentage: number;
  days: UptimeMonitorDay[];
}

// --- API ---

export const servicesApi = {
  getUptimeMonitors: (includeChecks = false) => request<UptimeMonitor[]>(`/services?type=http,tcp,icmp,push${includeChecks ? '&include=checks' : ''}`),

  getUptimeMonitor: (id: string) =>
    request<UptimeMonitor>(`/services/${id}`),

  getUptimeMonitorMetrics: (id: string, limit = 100) =>
    request<UptimeMonitorMetric[]>(`/services/${id}/metrics?limit=${limit}`),

  getUptimeMonitorSummary: (id: string, duration = '30d') =>
    request<UptimeMonitorSummary | null>(`/services/${id}/metrics/summary?duration=${duration}`),

  getUptimeMonitorHistory: (id: string, days = 90) =>
    request<UptimeMonitorHistory>(`/services/${id}/uptime?days=${days}`),

  // Docker 서비스 이력과 같은 범위·버킷이다(1h 2분 · 6h 5분 · 24h 20분).
  getUptimeMonitorBuckets: (id: string, range: '1h' | '6h' | '24h') =>
    request<ServiceHistoryPoint[]>(`/services/${id}/metrics/history?range=${range}`),

  getUptimeMonitorIncidents: (id: string, days = 90, limit = 20) =>
    request<TimelineIncident[]>(`/services/${id}/incidents?days=${days}&limit=${limit}`),

  // 장애로 이어지지 않은 실패 체크만. 장애 구간과 그 장애를 연 연속 실패는 서버가 뺀다.
  getUptimeMonitorFailures: (id: string, days = 90, limit = 50) =>
    request<UptimeMonitorMetric[]>(`/services/${id}/failures?days=${days}&limit=${limit}`),

  createUptimeMonitor: (data: UptimeMonitorInput) =>
    request<UptimeMonitor>('/services', { method: 'POST', body: JSON.stringify(data) }),

  updateUptimeMonitor: (id: string, data: UptimeMonitorInput) =>
    request<UptimeMonitor>(`/services/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  deleteUptimeMonitor: (id: string) =>
    request<void>(`/services/${id}`, { method: 'DELETE' }),

  /** 하트비트의 신호 주소를 새로 만든다. 이전 주소는 바로 멈춘다. */
  regeneratePushToken: (id: string) =>
    request<{ pushToken: string }>(`/services/${id}/push-token`, { method: 'POST' }),

  // Logs page: both cover the last 24 hours.
  getLogSummary: (serverId?: string) =>
    request<LogServiceSummary[]>(`/logs/summary${serverId ? `?serverId=${encodeURIComponent(serverId)}` : ''}`),
  /** One Docker environment's or one server's patterns, or all direct connections' without either. */
  getLogPatterns: ({ agentId, serverId, limit = 10 }: { agentId?: string; serverId?: string; limit?: number } = {}) =>
    request<LogPattern[]>(`/logs/patterns?limit=${encodeURIComponent(limit)}${agentId ? `&agentId=${encodeURIComponent(agentId)}` : ''}${serverId ? `&serverId=${encodeURIComponent(serverId)}` : ''}`),

  getTrace: (traceId: string) =>
    request<TraceDetail>(`/traces/${traceId}`),

  getAuditEvents: (params?: { action?: string; limit?: number }) => {
    const query = new URLSearchParams();
    if (params?.action) query.set('action', params.action);
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return request<AuditEvent[]>(`/audit${qs ? `?${qs}` : ''}`);
  },
};
