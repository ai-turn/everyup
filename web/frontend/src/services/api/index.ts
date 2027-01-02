import { servicesApi } from './services';
import { hostsApi } from './hosts';
import { alertsApi } from './alerts';
import { agentsApi } from './agents';
import { observedServicesApi } from './observedServices';
import { serversApi } from './servers';
import { maintenanceApi } from './maintenance';
import { usersApi } from './users';
import { versionsApi } from './versions';
import { apiTokensApi } from './apiTokens';
import { incidentsApi } from './incidents';
import { databasesApi } from './databases';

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
  ...versionsApi,
  ...usersApi,
  ...apiTokensApi,
  ...incidentsApi,
  ...databasesApi,
};
export type {
  Database, DatabaseAttention, DatabaseBlock, DatabaseKind, DatabasePoint, DatabaseProblem, DatabaseQueries, DatabaseQuery, DatabaseQuerySort, DatabaseBlocker, DatabaseSession, DatabaseWaiter, DatabaseStatus, DatabaseTrends, DatabaseValues, FoundDatabase,
} from './databases';
export type { Acknowledgement, IncidentCompare, IncidentCounts, IncidentEvent, IncidentSourceChange, IncidentUsageChange, IncidentView, RepeatState } from './incidents';

// Re-export all types — 기존 import 경로 유지
export type { ApiResponse } from './base';
export type {
  LogEntry,
  LogLevel,
  LogHistogram,
  LogHistogramBucket,
  LogTargetCount,
  TrafficOwner,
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
  AuditTerm,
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
  DiskForecast,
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
  ContainerServiceUsage,
  ContainerUsageLine,
  ContainerUsageList,
  ServiceHistoryPoint,
  ResponseHistory,
  ServiceUptimeDay,
  AgentIncident,
  IncidentSource,
  TimelineIncident,
  SignalReceipt,
  DirectSetupStatus,
  RejectionReason,
} from './agents';
export type {
  ApiEndpointPoint,
  ApiEndpointStat,
  ApiEndpointStats,
  ApiRequestCount,
  ApiRequestErrorGroup,
  ApiRequestErrorGroups,
  ApiRequestOverview,
  ApiRequestStatBucket,
  ApiRequestStats,
  ApiRequestTargetCount,
  ApiRequestStatusSummary,
  MetricExemplar,
  ObservedServiceMetricName,
  OtelHistogramQuantiles,
  OtelMetricName,
  OtelMetricHealth,
  OtelMetricPoint,
  MetricQuery,
  MetricQueryResult,
  TraceListQuery,
  TraceSummary,
  TrafficSource,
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
  AppSettings,
  SettingsPatch,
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
export type { ManualVersionInput, VersionList, VersionPlace, VersionRow } from './versions';
export type { MergeInfrastructure, SameHostDismissal, Server, ServerInput, ServerUpdate } from './servers';
export type {
  TelemetrySignal,
  ObservedService,
  ObservedServiceInput,
  ObservedServiceSetup,
  LogQuery,
  DirectMetricPointQuery,
  ApiRequestQuery,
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
