import { request } from './base';

/** 테스트 발송은 서버가 채널 응답을 기다린다(SMTP는 최대 20초, backend alerter/email.go smtpTimeout). */
const TEST_SEND_TIMEOUT_MS = 30_000;

// --- Alert Rule Types ---

export type AlertRuleType = 'resource' | 'service' | 'log' | 'system' | 'request';
export type AlertMetric = 'cpu' | 'memory' | 'disk' | 'status_change' | 'http_status' | 'response_time' | 'log_level' | 'api_status_code' | 'otel_metric' | 'error_rate' | 'latency_p95' | 'latency_p99' | 'cert_days_left' | 'no_report' | 'container_down';
export type AlertOperator = 'gt' | 'lt' | 'gte' | 'lte' | 'eq';
export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface AlertRule {
  id: string;
  name: string;
  type: AlertRuleType;
  agentId?: string | null;
  serviceKey?: string | null;
  serviceId?: string | null;
  metric: AlertMetric;
  metricName?: string;
  metricUnit?: string;
  operator: AlertOperator;
  threshold: number;
  duration: number;
  severity: AlertSeverity;
  isEnabled: boolean;
  isSystem: boolean;
  cooldown: number;
  message?: string;
  channelIds: string[];
  /** 반복 알림 주기(초). 0이나 없으면 끔. 업타임 규칙만 */
  repeatInterval?: number;
  /** 반복 최대 횟수. 0이면 복구될 때까지 */
  repeatMax?: number;
  lastTriggeredAt?: string;
  /** 지금 발동 중이면 가장 오래된 열린 위반·장애의 시작. 인프라·API 요청 규칙과 업타임 상태 규칙만 서버가 안다 */
  firingSince?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAlertRuleData {
  name: string;
  type: AlertRuleType;
  agentId?: string | null;
  serviceKey?: string | null;
  serviceId?: string | null;
  metric: AlertMetric;
  metricName?: string;
  metricUnit?: string;
  operator?: AlertOperator;
  threshold: number;
  duration?: number;
  severity?: AlertSeverity;
  isEnabled?: boolean;
  cooldown?: number;
  message?: string;
  channelIds?: string[];
  repeatInterval?: number;
  repeatMax?: number;
}

export interface UpdateAlertRuleData {
  name?: string;
  agentId?: string | null;
  serviceKey?: string | null;
  serviceId?: string | null;
  metric?: AlertMetric;
  metricName?: string;
  metricUnit?: string;
  operator?: AlertOperator;
  threshold?: number;
  duration?: number;
  severity?: AlertSeverity;
  isEnabled?: boolean;
  cooldown?: number;
  message?: string;
  channelIds?: string[];
  repeatInterval?: number;
  repeatMax?: number;
}

// --- Notification Channel Types ---

export type NotificationChannelType = 'telegram' | 'discord' | 'slack' | 'webhook' | 'email' | 'ntfy';

export interface NotificationChannel {
  id: string;
  name: string;
  type: NotificationChannelType;
  config: string; // JSON string
  isEnabled: boolean;
  createdAt: string;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

export interface DiscordConfig {
  webhookUrl: string;
}

export interface SlackConfig {
  webhookUrl: string;
}

/** 범용 Webhook. 비밀 헤더(headerName/headerValue)는 선택이다. url·headerValue는 서버가 `***`로 가린다. */
export interface WebhookConfig {
  url: string;
  headerName?: string;
  headerValue?: string;
}

export type SmtpSecurity = 'starttls' | 'tls' | 'none';

/** SMTP 메일. port를 비우면 보안 방식의 기본 포트(587, TLS는 465)다. password는 서버가 가린다. */
export interface EmailConfig {
  host: string;
  port?: number;
  security: SmtpSecurity;
  username?: string;
  password?: string;
  from: string;
  to: string[];
}

/** ntfy. serverUrl을 비우면 https://ntfy.sh다. token은 서버가 가린다. */
export interface NtfyConfig {
  serverUrl?: string;
  topic: string;
  token?: string;
}

export interface CreateNotificationChannelData {
  name: string;
  type: NotificationChannelType;
  config: TelegramConfig | DiscordConfig | SlackConfig | WebhookConfig | EmailConfig | NtfyConfig;
}

// --- Notification History Types ---

export interface NotificationChannelHealth {
  channelId: string;
  lastSentAt?: string;
  successCount: number;
  failedCount: number;
  ruleCount: number;
}

export type NotificationStatus = 'sent' | 'failed' | 'pending';
export type NotificationAlertType = 'resource' | 'uptime' | 'log' | 'endpoint' | 'api_request' | 'otel_metric' | 'system';

export interface NotificationHistory {
  id: number;
  ruleId?: string;
  channelId: string;
  channelName: string;
  channelType: string;
  alertType: NotificationAlertType;
  severity?: string;
  hostId?: string;
  hostName?: string;
  serviceId?: string;
  serviceName?: string;
  message: string;
  status: NotificationStatus;
  errorMessage?: string;
  retryCount: number;
  createdAt: string;
  sentAt?: string;
  /** `최초`, `반복 2/6`, `확인 알림`, `확인으로 중지 (반복 1/6 뒤)`. 반복이 꺼진 규칙의 첫 알림은 없다 */
  note?: string;
  /** 이 알림을 만든 장애(`12`)나 규칙 위반(`b-5`). 행이 `/incidents/:id`로 간다. 복구·확인 알림과 시스템 알림은 없다 */
  incidentId?: string;
}

export interface NotificationHistoryFilter {
  channel_id?: string;
  alert_type?: string;
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface NotificationHistoryResponse {
  items: NotificationHistory[];
  total: number;
  limit: number;
  offset: number;
}

export interface NotificationStats {
  totalSent: number;
  totalFailed: number;
  successRate: number;
  byChannel: Record<string, number>;
  byAlertType: Record<string, number>;
}

// --- Settings Types ---

export interface AppSettings {
  alerts: {
    consecutiveFailures: number;
    /** 확인하면 같은 채널에 "<이름>이 확인했습니다"를 한 번 보낸다(전역, 기본 켬) */
    ackNotify?: boolean;
    /** 연속 실패를 바꾸면 함께 바뀔 알림 규칙 수. 읽기 전용 */
    followingRules: number;
  };
  retention: {
    metrics: string;
    logs: string;
    /** API 요청, 트레이스, 앱이 보낸 메트릭의 보존 기간(일) */
    apiRequestsDays: number;
    spansDays: number;
    otelMetricsDays: number;
    /** 인프라(서버의 CPU·메모리 등) 기록 */
    systemMetrics: string;
    /** 보존 기간이 지난 데이터를 지우는 다음 시각. 읽기 전용 */
    nextCleanupAt: string;
    /** 감사 로그 보존 기간(일): 30·90·180·365, 기본 90 */
    auditDays?: number;
  };
  system: {
    collectInterval: number; // seconds
    /** 지금 쓰는 수집 주기(초). 수집기는 시작할 때만 설정을 읽어, 바꾼 값과 다르면 다시 시작해야 적용된다. 읽기 전용 */
    runningCollectInterval?: number;
  };
  /** 환경변수가 정한 값의 이름(`retention.metrics`). 바꿔 저장해도 다시 시작하면 환경변수 값이다. 읽기 전용 */
  fromEnv?: string[];
}

/** PUT /settings 본문. 서버는 보낸 필드만 바꾸므로 바꾼 필드만 담는다. */
export type SettingsPatch = { [G in Exclude<keyof AppSettings, 'fromEnv'>]?: Partial<AppSettings[G]> };

// --- API ---

export const alertsApi = {
  // Alert Rules
  getAlertRules: async () => {
    const data = await request<AlertRule[]>('/alert-rules');
    return data || [];
  },

  getAlertRuleById: (id: string) =>
    request<AlertRule>(`/alert-rules/${id}`),

  createAlertRule: (data: CreateAlertRuleData) =>
    request<AlertRule>('/alert-rules', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateAlertRule: (id: string, data: UpdateAlertRuleData) =>
    request<AlertRule>(`/alert-rules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteAlertRule: (id: string) =>
    request<void>(`/alert-rules/${id}`, { method: 'DELETE' }),

  toggleAlertRule: (id: string) =>
    request<{ id: string; isEnabled: boolean }>(`/alert-rules/${id}/toggle`, {
      method: 'POST',
    }),

  // Notification Channels
  getNotificationChannels: async () => {
    const data = await request<NotificationChannel[]>('/notifications');
    return data || [];
  },

  getNotificationChannelHealth: async (days = 7) => {
    const data = await request<NotificationChannelHealth[]>(
      `/notifications/health?days=${days}`,
    );
    return data || [];
  },

  createNotificationChannel: (data: CreateNotificationChannelData) =>
    request<NotificationChannel>('/notifications', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateNotificationChannel: (id: string, data: CreateNotificationChannelData) =>
    request<NotificationChannel>(`/notifications/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  toggleNotificationChannel: (id: string) =>
    request<{ id: string; isEnabled: boolean }>(`/notifications/${id}/toggle`, {
      method: 'POST',
    }),

  testNotificationChannel: (id: string) =>
    request<{ message: string }>(`/notifications/${id}/test`, {
      method: 'POST',
    }, { timeoutMs: TEST_SEND_TIMEOUT_MS }),

  /** `channelId`: 편집 중인 채널 — 비워 둔 비밀값을 서버가 저장된 값으로 채운다. */
  testNotificationChannelConfig: (data: CreateNotificationChannelData, channelId?: string) =>
    request<{ message: string }>(`/notifications/test${channelId ? `?channelId=${encodeURIComponent(channelId)}` : ''}`, {
      method: 'POST',
      body: JSON.stringify(data),
    }, { timeoutMs: TEST_SEND_TIMEOUT_MS }),

  deleteNotificationChannel: (id: string) =>
    request<void>(`/notifications/${id}`, { method: 'DELETE' }),

  // Notification History
  getNotificationHistory: (filter?: NotificationHistoryFilter) => {
    const params = new URLSearchParams();
    if (filter?.channel_id) params.append('channel_id', filter.channel_id);
    if (filter?.alert_type) params.append('alert_type', filter.alert_type);
    if (filter?.status) params.append('status', filter.status);
    if (filter?.q) params.append('q', filter.q);
    if (filter?.from) params.append('from', filter.from);
    if (filter?.to) params.append('to', filter.to);
    if (filter?.limit) params.append('limit', filter.limit.toString());
    if (filter?.offset) params.append('offset', filter.offset.toString());

    const queryString = params.toString();
    const endpoint = queryString
      ? `/notification-history?${queryString}`
      : '/notification-history';
    return request<NotificationHistoryResponse>(endpoint);
  },

  getNotificationHistoryStats: (days: number = 7) =>
    request<NotificationStats>(`/notification-history/stats?days=${days}`),

  // Settings
  getSettings: () => request<AppSettings>('/settings'),

  updateSettings: (settings: SettingsPatch) =>
    request<AppSettings>('/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  resetAccount: () => request<void>('/auth/reset', { method: 'POST' }),
};
