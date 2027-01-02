import { request } from './base';
import { rangeQuery, type GlobalTimeRange } from '../../components/common/timeRange';
import { env } from '../../config/env';
import { ApiError } from '../../utils/errors';
import type { ResponseHistory, ServiceHistoryPoint, TimelineIncident } from './agents';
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

export interface LogHistogram {
  /** 버킷 하나의 길이(초). */
  stepSeconds: number;
  buckets: LogHistogramBucket[];
  /** 서버를 물었을 때만: 같은 로그를 앱과 컨테이너마다 센 것. 맞는 로그가 없는 대상은 빠진다. */
  targets?: LogTargetCount[];
}

/** 누구의 로그·요청인가: 앱은 serviceId, 컨테이너는 agentId + serviceName. */
export interface TrafficOwner { serviceId?: string; agentId?: string; serviceName?: string }

export interface LogTargetCount extends TrafficOwner {
  count: number; error: number; warn: number;
  /** 구간별 건수. 순서와 길이가 `buckets`와 같다. */
  errors: number[]; warns: number[];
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
  /** Errors in the last 60 minutes. The hourly buckets start on the hour, so they cannot tell. */
  errorLastHour: number;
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
  /** API 요청 탭의 Endpoint(`/orders/:id`). 비어 있으면 path다. */
  pathTemplate: string;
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
  agentId?: string;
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

/** 감사 로그 한 줄(환경 설정 › 감사 로그). username은 주체 이름이다: 사용자 이름, 토큰 이름, 또는 로그인 실패에서 입력한 아이디. */
export interface AuditEvent {
  id: number;
  actorKind: 'user' | 'token' | 'system' | 'anonymous';
  userId: number;
  username: string;
  /** 토큰이면 그 토큰을 만든 사람 */
  ownerName?: string;
  kind: AuditKind;
  action: string;
  target?: string;
  targetId?: string;
  /** 바뀐 칸만. 비밀값은 after가 `(바뀜)`이고 before는 없다. */
  changes?: AuditChange[];
  ip?: string;
  traceId?: string;
  metadata?: string;
  createdAt: string;
}

export type AuditKind = 'auth' | 'user' | 'token' | 'alert' | 'monitor' | 'settings' | 'body' | 'incident';

export interface AuditChange {
  field: string;
  before?: unknown;
  after?: unknown;
}

export interface AuditActorOption {
  /** `user:<id>`, `token:<이름>`, `system` */
  value: string;
  kind: AuditEvent['actorKind'];
  name: string;
}

export interface AuditQuery {
  period: '24h' | '7d' | '30d' | '90d' | '180d' | '365d';
  kind?: string;
  actor?: string;
  /** 검색 낱말. 모두 맞아야 한다(features/audit/auditDisplay의 auditTerms). */
  terms?: AuditTerm[];
  limit?: number;
}

/** 검색 낱말 하나와, 화면에서 그 말로 보이는 기록의 코드들. 원문이나 코드 중 하나만 맞으면 된다. */
export interface AuditTerm {
  q: string;
  actions?: string[];
  actors?: string[];
  fields?: string[];
  parts?: string[];
}

export interface AuditPage {
  events: AuditEvent[];
  total: number;
  actors?: AuditActorOption[];
}

export function auditQueryString(params: AuditQuery): string {
  const query = new URLSearchParams({ period: params.period });
  if (params.kind) query.set('kind', params.kind);
  if (params.actor) query.set('actor', params.actor);
  if (params.terms?.length) query.set('terms', JSON.stringify(params.terms));
  if (params.limit) query.set('limit', String(params.limit));
  return query.toString();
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
  /** 90일 업타임(대표 수치, 상세의 90일 띠와 같은 값). 체크가 없으면 없다. */
  uptime90d?: number;
  /** 90일 업타임을 계산한 기록이 있는 날 수(최대 90). 상세의 `기록 8/90일`과 같은 수다. */
  uptimeDays?: number;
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
  /** 하트비트만. 하트비트 URL의 비밀 부분(`/api/v1/push/{pushToken}`). */
  pushToken?: string;
  /** 하트비트만. 신호가 늦어도 되는 시간(초). */
  gracePeriod?: number;
  /** 하트비트만. 마지막으로 신호를 받은 시각. */
  lastPushAt?: string;
  /** 하트비트만. 신호가 오지 않으면 서버가 실패를 기록할 시각. 일시정지했거나 첫 신호 전이면 없다. */
  pushDueAt?: string;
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
  /** 추가할 때만. true면 서버가 이 모니터의 장애 알림 규칙을 함께 만든다. */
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
  // 여러 모니터의 버킷을 한 번에({id: 버킷}). 개요의 띠와 주인공 차트가 갱신마다 모니터 수만큼 요청하지 않게 한다.
  getUptimeBucketsBatch: (ids: string[], range: '1h' | '6h' | '24h') =>
    request<Record<string, ServiceHistoryPoint[]>>(`/metrics/history?range=${range}&ids=${ids.map(encodeURIComponent).join(',')}`),
  getUptimeMonitorResponseHistory: (id: string, range: GlobalTimeRange) =>
    request<ResponseHistory>(`/services/${id}/metrics/response-history?${rangeQuery(range)}`),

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

  /** 하트비트의 하트비트 URL을 새로 만든다. 이전 주소는 바로 멈춘다. */
  regeneratePushToken: (id: string) =>
    request<{ pushToken: string }>(`/services/${id}/push-token`, { method: 'POST' }),

  // Both cover the last 24 hours.
  getLogSummary: (serverId?: string) =>
    request<LogServiceSummary[]>(`/logs/summary?${rangeQuery('24h')}${serverId ? `&serverId=${encodeURIComponent(serverId)}` : ''}`),
  /** One Docker environment's patterns, or all direct connections' without it. */
  getLogPatterns: ({ agentId, limit }: { agentId?: string; limit: number }) =>
    request<LogPattern[]>(`/logs/patterns?${rangeQuery('24h')}&limit=${limit}${agentId ? `&agentId=${encodeURIComponent(agentId)}` : ''}`),

  getTrace: (traceId: string) =>
    request<TraceDetail>(`/traces/${traceId}`),

  /** 관리자 로그인만 읽는다(읽기 전용·API 토큰은 403). actors는 `사용자` 거르기의 선택지다. */
  getAuditLog: (params: AuditQuery) =>
    request<AuditPage>(`/audit?${auditQueryString(params)}&with=actors`),

  /**
   * 지금 거르기에 맞는 기록 전부를 CSV로. 내보내기 자체도 감사 로그에 남는다. `count`는 파일에 든 행 수다.
   * 서버가 나눠 보내는 도중에 실패하면 연결이 끊겨 여기서 오류가 난다(잘린 파일을 다 받은 것처럼 저장하지 않는다).
   */
  exportAuditCsv: async (params: AuditQuery): Promise<{ blob: Blob; count: number | null }> => {
    const path = `/audit/export?${auditQueryString(params)}`;
    if (env.useMock) {
      const text = await request<string>(path);
      return { blob: new Blob([text], { type: 'text/csv' }), count: text.trim().split('\n').length - 1 };
    }
    const response = await fetch(`${env.apiBaseUrl}${path}`, { credentials: 'include' });
    if (!response.ok) {
      // 아는 거절(로그인 만료, 권한)은 사전 문구로, 나머지는 무엇을 못 했는지 말하는 한국어 문구로 보인다(getErrorMessage).
      const code = response.status === 401 ? 'UNAUTHORIZED' : response.status === 403 ? 'FORBIDDEN' : '';
      throw new ApiError('CSV를 내보내지 못했습니다. 잠시 후 다시 시도하세요.', code, response.status);
    }
    const count = response.headers.get('X-Audit-Count');
    try {
      return { blob: await response.blob(), count: count === null ? null : Number(count) };
    } catch {
      throw new ApiError('CSV를 끝까지 받지 못했습니다. 잠시 후 다시 시도하세요.', '', response.status);
    }
  },
};
