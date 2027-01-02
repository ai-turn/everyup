import { metricQueryString, requestGroupQuery, unpackMetricQuery, type MetricQuery, type PackedMetricQueryResult, type RequestGroupParams } from './telemetry';
import type { LogEntry, ApiRequest, LogHistogram } from './services';
import type { DirectApiRequestQuery } from './observedServices';
import type {
  ApiEndpointStats,
  ApiRequestErrorGroups,
  ApiRequestStats,
  ApiRequestStatusSummary,
  TraceListQuery,
  TraceSummary,
  OtelHistogramQuantiles,
  OtelMetricName,
  OtelMetricHealth,
  OtelMetricPoint,
} from './telemetry';
import { request } from './base';
import { rangeQuery, type GlobalTimeRange } from '../../components/common/timeRange';
import type { UsageSummary } from './hosts';
import type { MergeInfrastructure } from './servers';

function traceQuery(params?: TraceListQuery): URLSearchParams {
  const query = new URLSearchParams();
  if (params?.from) query.set('from', params.from);
  if (params?.to) query.set('to', params.to);
  if (params?.minDurationMs) query.set('minDurationMs', String(params.minDurationMs));
  if (params?.errorsOnly) query.set('errorsOnly', 'true');
  if (params?.sort === 'slowest') query.set('sort', 'slowest');
  if (params?.limit) query.set('limit', String(params.limit));
  return query;
}

export interface ConnectedAgent {
  id: string;
  name: string;
  /** The server this Docker environment is stored as (ADR 0012, same id). */
  serverId?: string;
  version?: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
  profile?: AgentProfile;
  capabilities?: AgentCapabilityReport;
}

export type AgentProfileKind = 'all-in-one' | 'basic' | 'custom';
export type AgentCollectionCapability = 'uptime' | 'logs' | 'infrastructure' | 'api' | 'metrics';

export interface AgentProfile {
  kind: AgentProfileKind;
  capabilities: AgentCollectionCapability[];
}

export type AgentCapabilityState = 'available' | 'degraded' | 'unavailable';

export interface AgentCapabilityStatus {
  state: AgentCapabilityState;
  reason?: string;
  detail?: string;
}

export interface AgentCapabilityReport {
  checkedAt: string;
  host: {
    os?: string;
    arch?: string;
    kernelVersion?: string;
    btf: boolean;
    lockdown?: string;
  };
  containerMonitoring: AgentCapabilityStatus;
  hostMetrics: AgentCapabilityStatus;
  automaticTracing: AgentCapabilityStatus;
  contextPropagation: AgentCapabilityStatus;
}

export interface AgentJoinCode {
  joinCode: string;
  expiresAt: string;
}

export interface SignalReceipt {
  serviceName: string;
  signal: string;
  firstReceivedAt: string;
  lastReceivedAt: string;
}

/** 데이터를 거절한 이유(백엔드 internal/rejection의 Reason). */
export type RejectionReason = 'json' | 'unreadable' | 'too_large' | 'signal_off' | 'metrics_only' | 'reissued_key' | 'inactive';

/** 직접 연결(앱, OpenTelemetry Collector)이 받은 데이터와 거절한 데이터. */
export interface DirectSetupStatus {
  signals: SignalReceipt[];
  /** 데이터마다 마지막 거절 하나. 정상으로 받으면 사라진다. */
  rejections: { signal: string; reason: RejectionReason; at: string }[];
  /** API Key가 틀리거나 없어서 누가 보냈는지 모르는 거절. 관리자에게만 온다. */
  unidentified?: { source: string; reason: 'invalid_key' | 'missing_key'; at: string }[];
}

export interface CollectorSetupStatus {
  connected: boolean;
  lastContactAt?: string;
  lastEnrolledAt?: string;
  desiredHash: string;
  appliedHash: string;
  configApplied: boolean;
  profile: AgentProfile;
  signals: SignalReceipt[];
}

export interface AgentServiceSnapshot {
  agentId: string;
  key: string;
  name: string;
  checkType: string;
  endpoint: string;
  /** Agent-detected language runtime ("java", "node", "python", "go", "dotnet"). */
  runtime?: string;
  /** Container image ref incl tag (docker-discovered services only). */
  image?: string;
  /** Docker container restart count; >0 hints a crash/restart loop. */
  restartCount?: number;
  /** 컨테이너에 정해 둔 CPU 한도(코어 수)와 메모리 한도(바이트). 한도가 없거나 옛 Docker Collector면 없다. */
  cpuLimit?: number;
  memoryLimit?: number;
  /** Container start time (ISO); UI derives uptime. Absent/zero for non-container services. */
  startedAt?: string;
  healthy: boolean;
  seen: boolean;
  silenced: boolean;
  lastError?: string;
  lastStatus?: number;
  lastLatency?: string;
  updatedAt?: string;
  observedAt: string;
}

// AgentServiceFlat adds agentName from the joined agents table.
export interface AgentServiceFlat extends AgentServiceSnapshot {
  agentName: string;
  /** 응답하지 않은 시간(초). 진행 중 장애(AgentIncident.durationSec)와 같은 시작에서 잰다. 정상이거나 체크 기록이 없으면 없다. */
  outageSec?: number;
}

export interface AgentEvent {
  id: number;
  agentId: string;
  time: string;
  type: string;
  serviceName?: string;
  targetKey?: string;
  message?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

/** 컨테이너 사용량을 견줄 서버의 크기. 이 값을 보내지 않는 옛 Docker Collector면 0이다. */
interface HostCapacity {
  cores: number;
  /** 바이트. */
  memoryTotal: number;
}

/** 목록의 작은 선 하나. `now`는 최근 10분에 받은 마지막 값이고, 없거나 지난 기간이면 null이다. 기간을 정해 물으면 그 기간의 평균과 최대도 있다. */
export interface ContainerUsageLine extends Partial<UsageSummary> {
  now: number | null;
  values: (number | null)[];
}

/** 컨테이너마다 최근 6시간의 CPU(코어 수)와 메모리(바이트). */
export interface ContainerUsageList extends HostCapacity {
  /** 기간을 정해 물었을 때 첫 칸의 시작(epoch ms)과 한 칸의 길이(초). `values`는 그 칸의 가장 큰 값이다. */
  from?: number;
  stepSeconds?: number;
  containers: { serviceName: string; cpu?: ContainerUsageLine; memory?: ContainerUsageLine }[];
}

/** 컨테이너 하나의 CPU(코어 수)와 메모리(바이트) 표본. 시각은 epoch ms다. */
export interface ContainerServiceUsage extends HostCapacity {
  /** 긴 기간에서는 `[시각, 평균, 최대]`다. */
  cpu: [t: number, value: number, max?: number][];
  memory: [t: number, value: number, max?: number][];
  /** 서버가 표본을 줄인 구간의 길이(초). */
  stepSeconds?: number;
  /** 기간 전체의 평균과 최대. */
  summary?: { cpu?: UsageSummary | null; memory?: UsageSummary | null };
}

// One time-bucketed data point for the response-time chart.
export interface ServiceHistoryPoint {
  time: string;
  latencyMs: number;
  uptimePct: number;
  /** 점검 중 체크를 뺀 수. */
  total: number;
  /** 업타임 모니터만. 그 구간의 점검 중 체크 수(업타임에 세지 않는다). */
  maintenance?: number;
  /** 그 구간의 성공한 체크(원시 값)의 nearest-rank p95. 성공이 20회 미만이면 없다(사실상 최대값이라). */
  p95Ms?: number;
}

/** 응답 시간 카드(`…/response-history`): 버킷과, 기간 전체의 성공한 체크 p95(20회 미만이면 없다). */
export interface ResponseHistory {
  points: ServiceHistoryPoint[];
  p95Ms?: number;
  /** 버킷 하나의 길이(초). */
  stepSeconds?: number;
}

// Per-day uptime for the 90-day calendar.
export interface ServiceUptimeDay {
  date: string;
  uptimePct: number;
  healthyChecks: number;
  totalChecks: number;
}

// One unhealthy episode derived from service history (project dashboard).
export interface AgentIncident {
  agentId?: string; // set on cross-agent queries so the episode can be linked
  key: string;
  serviceName: string;
  startedAt: string;
  endedAt?: string; // absent while still unhealthy
  durationSec: number;
  active: boolean;
}

// Which subsystem recorded a timeline episode. `uptime` episodes come from the
// checker with an explicit start/end; `docker` episodes are derived from health
// samples, so their edges are only as precise as the sampling interval.
export type IncidentSource = 'uptime' | 'docker' | 'rule';

/**
 * One outage episode in the cross-target overview timeline.
 *
 * Direct-connection services never appear: they keep only a last-seen
 * timestamp and no history, so there is nothing to derive an episode from.
 * Label the timeline's scope rather than implying it covers every target.
 */
export interface TimelineIncident {
  source: IncidentSource;
  targetName: string;
  targetPath: string; // server-built route, so the client need not branch on source
  startedAt: string;
  endedAt?: string; // absent while still down
  durationSec: number;
  active: boolean;
  message?: string; // uptime episodes and rule breaches
  /** 업타임 장애만. 확인 버튼과 알림 링크가 쓴다. */
  id?: number;
  ack?: import('./incidents').Acknowledgement;
  /** 진행 중이고 반복 알림이 켜진 규칙이 알렸을 때만 */
  repeat?: import('./incidents').RepeatState;
  /** 규칙 위반(source `rule`)만: 알린 규칙과 그 심각도. targetPath는 `/incidents/b-N`, targetName은 서버 이름이다 */
  rule?: string;
  severity?: 'critical' | 'warning' | 'info';
}

export const agentsApi = {
	getCollectorSetupStatus: (id: string) => request<CollectorSetupStatus>(`/agents/${id}/setup-status`),
	/** `infrastructure: 'docker'`는 인프라를 추가할 때 서버의 OpenTelemetry Collector 리소스 연결을 중지한다(서버당 출처 하나, ADR 0012). */
	updateAgentProfile: (id: string, profile: AgentProfile, infrastructure?: 'docker') =>
		request<AgentProfile>(`/agents/${id}/profile${infrastructure ? `?infrastructure=${infrastructure}` : ''}`, { method: 'PUT', body: JSON.stringify(profile) }),
  /**
   * Docker Collector를 만든다. `serverId`가 있으면 그 서버에 설치하고(새 서버를 만들지 않는다), 서버에 OpenTelemetry Collector
   * 인프라가 있으면 `infrastructure`로 인프라 출처를 하나 고른다.
   */
  createAgent: (name: string, profile: AgentProfile, target?: { serverId: string; infrastructure?: MergeInfrastructure }) =>
    request<{ id: string; name: string; profile: AgentProfile } & AgentJoinCode>('/agents', {
      method: 'POST',
      body: JSON.stringify({ name, profile, ...target }),
    }),
  createAgentJoinCode: (agentId: string) =>
    request<AgentJoinCode>(`/agents/${agentId}/join-code`, { method: 'POST' }),
  deleteAgent: (agentId: string) =>
    request<void>(`/agents/${agentId}`, { method: 'DELETE' }),
  // Reveal the full API key. available=false for projects created before key storage existed.
  getAgentKey: (agentId: string) =>
    request<{ apiKey: string; available: boolean }>(`/agents/${agentId}/key`),
  rotateAgentKey: (agentId: string) =>
    request<{ apiKey: string }>(`/agents/${agentId}/rotate-key`, { method: 'POST' }),
  getAgents: () => request<ConnectedAgent[]>('/agents'),
  // Home project cards: per-agent KPI rollup in one call (no N+1).
  getAgentServices: (agentId: string) => request<AgentServiceSnapshot[]>(`/agents/${agentId}/services`),
  // Container rollouts since `from` (chart markers). Omit key for every service.
  getAgentDeploys: (agentId: string, params: { from: string; to?: string; key?: string; restarts?: boolean }) => {
    const p = new URLSearchParams({ from: params.from });
    if (params.to) p.set('to', params.to);
    if (params.key) p.set('key', params.key);
    if (params.restarts) p.set('restarts', '1');
    return request<AgentEvent[]>(`/agents/${agentId}/deploys?${p}`);
  },
  // Docker container detail (uptime overview, logs, …)
  getAllAgentServicesFlat: () => request<AgentServiceFlat[]>('/agents/services/all'),
  getAgentServiceHistory: (agentId: string, key: string, range = '24h') =>
    request<ServiceHistoryPoint[]>(`/agents/${agentId}/services/${encodeURIComponent(key)}/history?range=${range}`),
  getAgentServiceResponseHistory: (agentId: string, key: string, range: GlobalTimeRange) =>
    request<ResponseHistory>(`/agents/${agentId}/services/${encodeURIComponent(key)}/response-history?${rangeQuery(range)}`),
  getAgentServiceUptime: (agentId: string, key: string, days = 90) =>
    request<ServiceUptimeDay[]>(`/agents/${agentId}/services/${encodeURIComponent(key)}/uptime?days=${days}`),
  getAgentServiceKeyEvents: (agentId: string, key: string, limit = 50) =>
    request<AgentEvent[]>(`/agents/${agentId}/services/${encodeURIComponent(key)}/events?limit=${limit}`),
  getAgentServiceLogs: (
    agentId: string, key: string,
    params?: { level?: string; search?: string; attrKey?: string; attrValue?: string; traceId?: string; fingerprint?: string; from?: string; to?: string; limit?: number; offset?: number },
  ) => {
    const p = new URLSearchParams();
    p.set('limit', String(params?.limit ?? 100));
    if (params?.offset) p.set('offset', String(params.offset));
    if (params?.level) p.set('level', params.level);
    if (params?.search) p.set('search', params.search);
    if (params?.attrKey) { p.set('attrKey', params.attrKey); p.set('attrValue', params.attrValue ?? ''); }
    if (params?.traceId) p.set('traceId', params.traceId);
    if (params?.fingerprint) p.set('fingerprint', params.fingerprint);
    if (params?.from) p.set('from', params.from);
    if (params?.to) p.set('to', params.to);
    return request<{ data: LogEntry[]; total: number }>(`/agents/${agentId}/services/${encodeURIComponent(key)}/logs?${p}`);
  },
  // Per-level log counts bucketed over time (logs-tab volume histogram).
  getAgentServiceLogHistogram: (
    agentId: string, key: string,
    params?: { level?: string; search?: string; attrKey?: string; attrValue?: string; fingerprint?: string; from?: string; to?: string },
  ) => {
    const p = new URLSearchParams();
    if (params?.level) p.set('level', params.level);
    if (params?.search) p.set('search', params.search);
    if (params?.attrKey) { p.set('attrKey', params.attrKey); p.set('attrValue', params.attrValue ?? ''); }
    if (params?.fingerprint) p.set('fingerprint', params.fingerprint);
    if (params?.from) p.set('from', params.from);
    if (params?.to) p.set('to', params.to);
    return request<LogHistogram>(`/agents/${agentId}/services/${encodeURIComponent(key)}/log-histogram?${p}`);
  },
  getAgentServiceRequests: (
    agentId: string, key: string,
    params?: Omit<DirectApiRequestQuery, 'limit'> & { limit?: number },
  ) => {
    const p = new URLSearchParams();
    p.set('limit', String(params?.limit ?? 100));
    if (params?.offset) p.set('offset', String(params.offset));
    if (params?.search) p.set('search', params.search);
    if (params?.errorsOnly) p.set('errorsOnly', 'true');
    if (params?.traceId) p.set('traceId', params.traceId);
    if (params?.from) p.set('from', params.from);
    if (params?.to) p.set('to', params.to);
    if (params?.minStatus) p.set('minStatus', String(params.minStatus));
    if (params?.maxStatus) p.set('maxStatus', String(params.maxStatus));
    if (params?.method) p.set('method', params.method);
    if (params?.pathTemplate) p.set('pathTemplate', params.pathTemplate);
    if (params?.errorMessage !== undefined) p.set('errorMessage', params.errorMessage);
    return request<{ data: ApiRequest[]; total: number }>(`/agents/${agentId}/services/${encodeURIComponent(key)}/requests?${p}`);
  },
  getAgentServiceRequestEndpoints: (agentId: string, key: string, params: RequestGroupParams) => {
    const p = requestGroupQuery(params);
    return request<ApiEndpointStats>(`/agents/${agentId}/services/${encodeURIComponent(key)}/request-endpoints?${p}`);
  },
  getAgentServiceRequestErrors: (agentId: string, key: string, params: RequestGroupParams) => {
    const p = requestGroupQuery(params);
    return request<ApiRequestErrorGroups>(`/agents/${agentId}/services/${encodeURIComponent(key)}/request-errors?${p}`);
  },
  getAgentServiceRequestStats: (
    agentId: string, key: string,
    params?: { from?: string; to?: string; bucketMins?: number },
  ) => {
    const p = new URLSearchParams();
    if (params?.from) p.set('from', params.from);
    if (params?.to) p.set('to', params.to);
    if (params?.bucketMins) p.set('bucketMins', String(params.bucketMins));
    return request<ApiRequestStats>(`/agents/${agentId}/services/${encodeURIComponent(key)}/request-stats?${p}`);
  },
  // Project-level Requests trend: rolls up all of an agent's services.
  getAgentRequestStats: (
    agentId: string,
    params?: { from?: string; to?: string; bucketMins?: number },
  ) => {
    const p = new URLSearchParams();
    if (params?.from) p.set('from', params.from);
    if (params?.to) p.set('to', params.to);
    if (params?.bucketMins) p.set('bucketMins', String(params.bucketMins));
    return request<ApiRequestStats>(`/agents/${agentId}/request-stats?${p}`);
  },
  // Status-class distribution + top 5xx endpoint. Omit key for the agent rollup.
  getRequestStatusSummary: (
    agentId: string, key?: string,
    params?: { from?: string; to?: string },
  ) => {
    const p = new URLSearchParams();
    if (params?.from) p.set('from', params.from);
    if (params?.to) p.set('to', params.to);
    const base = key
      ? `/agents/${agentId}/services/${encodeURIComponent(key)}/request-status-summary`
      : `/agents/${agentId}/request-status-summary`;
    return request<ApiRequestStatusSummary>(`${base}?${p}`);
  },
  // Project-level uptime rollup across all of the agent's services.
  getAgentUptime: (agentId: string, days = 90) =>
    request<ServiceUptimeDay[]>(`/agents/${agentId}/uptime?days=${days}`),
  // Outage episodes across uptime monitors and Docker services, newest first.
  // Direct-connection services are absent by construction — see TimelineIncident.
  getIncidentTimeline: (days = 7, limit = 20) =>
    request<TimelineIncident[]>(`/incidents/timeline?days=${days}&limit=${limit}`),
  // Unhealthy episodes derived from service history, newest first.
  getAgentIncidents: (agentId: string, days = 30, limit = 20) =>
    request<AgentIncident[]>(`/agents/${agentId}/incidents?days=${days}&limit=${limit}`),
  /** 지난 기간에 걸친 장애. 모든 컨테이너를 한 번에 준다. */
  getAgentIncidentsIn: (agentId: string, { from, to }: { from: string; to: string }) =>
    request<AgentIncident[]>(`/agents/${agentId}/incidents?${new URLSearchParams({ from, to, limit: '100' })}`),
  // Names of the containers whose app sent a metric in the last 15 minutes.
  getMetricContainers: (agentId: string) =>
    request<string[]>(`/agents/${agentId}/metric-containers`),
  // CPU and memory of every container in one call: 6 hours in 5-minute steps and the latest value, or the average and maximum of `range`.
  getContainerUsage: (agentId: string, range?: GlobalTimeRange) =>
    request<ContainerUsageList>(`/agents/${agentId}/container-usage${range ? `?${rangeQuery(range)}` : ''}`),
  getAgentServiceUsage: (agentId: string, key: string, range: GlobalTimeRange) =>
    request<ContainerServiceUsage>(`/agents/${agentId}/services/${encodeURIComponent(key)}/usage?${rangeQuery(range)}`),
  getAgentServiceMetricHealth: (agentId: string, key: string) =>
    request<OtelMetricHealth>(`/agents/${agentId}/services/${encodeURIComponent(key)}/otel-metrics/health`),
  getAgentServiceOtelMetricNames: (agentId: string, key: string) =>
    request<OtelMetricName[]>(`/agents/${agentId}/services/${encodeURIComponent(key)}/otel-metrics`),
  getAgentServiceOtelMetricPoints: (
    agentId: string, key: string,
    params: { name: string; from?: string; to?: string; limit?: number },
  ) => {
    const p = new URLSearchParams();
    p.set('name', params.name);
    if (params.from) p.set('from', params.from);
    if (params.to) p.set('to', params.to);
    if (params.limit) p.set('limit', String(params.limit));
    return request<OtelMetricPoint[]>(`/agents/${agentId}/services/${encodeURIComponent(key)}/otel-metrics/points?${p}`);
  },
  queryAgentServiceMetric: (agentId: string, key: string, params: MetricQuery, signal?: AbortSignal) =>
    request<PackedMetricQueryResult>(`/agents/${agentId}/services/${encodeURIComponent(key)}/otel-metrics/query?${metricQueryString(params)}`, { signal }).then(unpackMetricQuery),
  // Trace discovery: the only path to a trace api_requests did not project.
  getAgentServiceTraces: (agentId: string, key: string, params?: TraceListQuery) =>
    request<TraceSummary[]>(`/agents/${agentId}/services/${encodeURIComponent(key)}/traces?${traceQuery(params)}`),
  // p50/p95/p99 from an explicit histogram's buckets; null for other shapes.
  getAgentServiceOtelMetricQuantiles: (agentId: string, key: string, params: MetricQuery, signal?: AbortSignal) =>
    request<OtelHistogramQuantiles | null>(`/agents/${agentId}/services/${encodeURIComponent(key)}/otel-metrics/quantiles?${metricQueryString(params)}`, { signal }),
  // Per-service OTLP ingest filter: which log levels are stored. [] = accept all.
  getAgentServiceLogFilter: (agentId: string, key: string) =>
    request<{ levels: string[] }>(`/agents/${agentId}/services/${encodeURIComponent(key)}/log-filter`),
  setAgentServiceLogFilter: (agentId: string, key: string, levels: string[]) =>
    request<{ levels: string[] }>(`/agents/${agentId}/services/${encodeURIComponent(key)}/log-filter`, {
      method: 'PUT',
      body: JSON.stringify({ levels }),
    }),
};
