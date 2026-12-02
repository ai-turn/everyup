import { servicesApi } from './services';
import { hostsApi } from './hosts';
import { alertsApi } from './alerts';
import { agentsApi } from './agents';
import { observedServicesApi } from './observedServices';
import { serversApi } from './servers';
import { maintenanceApi } from './maintenance';
import { statusPagesApi } from './statusPages';
import { usersApi } from './users';
import { apiTokensApi } from './apiTokens';
import { incidentsApi } from './incidents';

/**
 * 중앙 API 클라이언트 싱글톤.
 * 도메인별 구현은 각 파일을 참조:
 *   - services.ts   : traces, audit events
 *   - hosts.ts      : system info, metrics history
 *   - alerts.ts     : alert rules, notification channels, history, settings
 */
export const api = {
  ...servicesApi,
  ...hostsApi,
  ...alertsApi,
  ...agentsApi,
  ...observedServicesApi,
  ...serversApi,
  ...maintenanceApi,
  ...statusPagesApi,
  ...usersApi,
  ...apiTokensApi,
  ...incidentsApi,
};
export type { Acknowledgement, IncidentEvent, IncidentView, RepeatState } from './incidents';

// Re-export all types — 기존 import 경로 유지
export type { ApiResponse } from './base';
export type {
  LogEntry,
  LogLevel,
  LogHistogramBucket,
  LogServiceSummary,
  LogPattern,
  LinkedRequest,
  ApiRequest,
  TraceSpan,
  TraceSpanEvent,
  TraceDetail,
  AuditEvent,
  AuditKind,
  AuditChange,
  AuditActorOption,
  AuditQuery,
  AuditPage,
  UptimeMonitor,
  UptimeMonitorInput,
  UptimeMonitorType,
  UptimeKeywordMode,
  UptimeHttpOptions,
  UptimeMonitorStatus,
  UptimeMonitorMetric,
  UptimeMonitorSummary,
  UptimeMonitorDay,
  UptimeMonitorHistory,
} from './services';
export type {
  SystemInfo,
  SystemMetricPoint,
  SystemMetricsHistory,
  InfrastructureAdapter,
  InfrastructureResource,
  InfrastructureResourceInput,
  InfrastructureResourceSetup,
} from './hosts';
export type {
  ConnectedAgent,
  AgentProfileKind,
  AgentCollectionCapability,
  AgentProfile,
  AgentCapabilityState,
  AgentCapabilityStatus,
  AgentCapabilityReport,
  AgentJoinCode,
  AgentServiceSnapshot,
  AgentServiceFlat,
  AgentEvent,
  ServiceHistoryPoint,
  ServiceUptimeDay,
  AgentIncident,
  IncidentSource,
  TimelineIncident,
  SignalReceipt,
} from './agents';
export type {
  ApiEndpointStat,
  ApiEndpointStats,
  ApiRequestStatBucket,
  ApiRequestStats,
  ApiRequestStatusSummary,
  MetricExemplar,
  ObservedServiceMetricName,
  OtelHistogramQuantiles,
  OtelMetricName,
  OtelMetricHealth,
  OtelMetricPoint,
  MetricQuery,
  MetricQueryResult,
  OtelServiceMetric,
  TraceListQuery,
  TraceSummary,
} from './telemetry';
export type {
  AlertRuleType,
  AlertMetric,
  AlertOperator,
  AlertSeverity,
  AlertRule,
  CreateAlertRuleData,
  UpdateAlertRuleData,
  NotificationChannel,
  NotificationChannelType,
  TelegramConfig,
  DiscordConfig,
  SlackConfig,
  WebhookConfig,
  SmtpSecurity,
  EmailConfig,
  NtfyConfig,
  CreateNotificationChannelData,
  NotificationChannelHealth,
  NotificationStatus,
  NotificationAlertType,
  NotificationHistory,
  NotificationHistoryFilter,
  NotificationHistoryResponse,
  NotificationStats,
  AppSettings,
} from './alerts';
export type {
  ActiveMaintenance,
  MaintenanceInput,
  MaintenanceOccurrence,
  MaintenanceRepeat,
  MaintenanceState,
  MaintenanceTarget,
  MaintenanceWindow,
  MonitorMaintenance,
} from './maintenance';
export type { MergeInfrastructure, SameHostDismissal, Server, ServerInput, ServerUpdate } from './servers';
export type {
  PublicIncident,
  PublicMaintenance,
  PublicMonitor,
  PublicMonitorStatus,
  PublicStatusItem,
  PublicStatusPage,
  StatusPage,
  StatusPageEntry,
  StatusPageInput,
  StatusPageSummary,
  StatusPageTheme,
} from './statusPages';
export type {
  TelemetrySignal,
  ObservedService,
  ObservedServiceInput,
  ObservedServiceSetup,
  DirectLogQuery,
  DirectMetricPointQuery,
  DirectApiRequestQuery,
} from './observedServices';
export type {
  InviteInput,
  InviteResult,
  LinkInfo,
  SessionUser,
  TeamUser,
  UserLink,
  UserRole,
  UserStatus,
} from './users';
export type { ApiToken, ApiTokenInput, ApiTokenScope, CreatedApiToken } from './apiTokens';
