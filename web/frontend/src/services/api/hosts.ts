import { request } from './base';
import { rangeParams, type GlobalTimeRange } from '../../components/common/timeRange';

// --- Types ---

export interface SystemInfo {
  hostname: string;
  os: string;
  platform: string;
  kernel?: string;
  uptime: number;
  ip: string;
  cpu: { cores: number; usage: number };
  memory: { total: number; used: number; usage: number };
  disk: { total: number; used: number; usage: number; readSpeed: number; writeSpeed: number };
  network: { in: number | null; out: number | null }; // MB/s. 잴 수 없으면 null이다.
}

export interface SystemMetricPoint {
  timestamp: string;
  cpu: number;
  memUsage: number;
  diskUsage: number;
  netIn: number | null;
  netOut: number | null;
  loadAverage?: number;
  swapUsed?: number;
  diskMount?: string;
  netErrors?: number;
  netDrops?: number;
  /** 긴 기간에서만: 이 점이 대신하는 동안의 최대다. 위의 값은 평균이다. */
  max?: { cpu: number; memUsage: number; diskUsage: number; netIn: number | null; netOut: number | null };
}

export interface UsageSummary { avg: number; max: number }

export interface SystemMetricsHistory {
  range: string;
  /** 서버가 측정값을 줄인 구간의 길이(초). */
  stepSeconds?: number;
  points: SystemMetricPoint[];
  /** 기간 전체의 평균과 최대. 값이 없으면 null이다. */
  summary?: { [K in 'cpu' | 'memUsage' | 'diskUsage' | 'netIn' | 'netOut']?: UsageSummary | null };
  /** 곧 가득 찰 디스크만. 없으면 빈다. */
  diskForecasts?: DiskForecast[];
  /** `disk`로 물은 디스크 하나의 사용률. points에는 가장 많이 찬 디스크만 있다. */
  disk?: { mount: string; points: { timestamp: string; usage: number; max?: number }[] };
}

/** 최근에 늘어난 속도로 계산한 한 디스크의 앞날. mount는 디스크를 하나만 재는 서버에서 비어 있다. */
export interface DiskForecast {
  mount: string;
  percent: number;
  bytesPerHour: number;
  hoursLeft: number;
}

export type InfrastructureAdapter = 'everyup-agent' | 'otel-collector';

export interface InfrastructureResource {
  id: string;
  name: string;
  /** Docker 환경에서 온 리소스(everyup-agent)에는 없다. */
  serverId?: string;
  adapter: InfrastructureAdapter;
  isActive: boolean;
  apiKeyMasked?: string;
  lastSeenAt?: string;
  cpuUsage?: number;
  memoryUsage?: number;
  diskUsage?: number;
  createdAt: string;
  updatedAt: string;
}

export interface InfrastructureResourceInput {
  name: string;
  /** 수정 요청에서도 필수다(ObservedServiceInput과 같은 이유). */
  serverId: string;
  /** `otel`: 서버의 Docker Collector가 인프라를 수집하면 그 수집을 빼고 이 리소스를 출처로 남긴다(ADR 0012). */
  infrastructure?: 'otel';
}

export interface InfrastructureResourceSetup extends InfrastructureResource {
  apiKey: string;
}

// --- API ---

export const hostsApi = {
  // System Resource Monitoring (host-scoped)
  getSystemInfo: (hostId: string) =>
    request<SystemInfo>(`/hosts/${hostId}/system/info`),

  getSystemMetricsHistory: (hostId: string, range?: GlobalTimeRange, disk?: string) => {
    const query = new URLSearchParams({ ...(range && rangeParams(range)), ...(disk !== undefined && { disk }) }).toString();
    return request<SystemMetricsHistory>(`/hosts/${hostId}/system/metrics${query && `?${query}`}`);
  },

  getInfrastructureResources: () =>
    request<InfrastructureResource[]>('/infrastructure-resources'),

  getInfrastructureResource: (id: string) =>
    request<InfrastructureResource>(`/infrastructure-resources/${id}`),

  createInfrastructureResource: (data: InfrastructureResourceInput) =>
    request<InfrastructureResourceSetup>('/infrastructure-resources', { method: 'POST', body: JSON.stringify(data) }),

  updateInfrastructureResource: (id: string, data: InfrastructureResourceInput) =>
    request<InfrastructureResource>(`/infrastructure-resources/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  rotateInfrastructureResourceKey: (id: string) =>
    request<InfrastructureResourceSetup>(`/infrastructure-resources/${id}/rotate-key`, { method: 'POST' }),

  revokeInfrastructureResourceKey: (id: string) =>
    request<InfrastructureResource>(`/infrastructure-resources/${id}/revoke-key`, { method: 'POST' }),

  deleteInfrastructureResource: (id: string) =>
    request<void>(`/infrastructure-resources/${id}`, { method: 'DELETE' }),
};
