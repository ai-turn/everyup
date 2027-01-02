import { evenly, mockMetricQuery } from '../mocks/metricQuery';
import { PAYMENT_RESTARTS, containerUsageAt } from '../mocks/demoMetrics';
import { hostUsage, noise, queryWindow, sampleTimes, seedOf, spike, summarize, wander, within } from '../mocks/demoSignal';
import { stepOf } from '../components/common/timeRange';
import { usersMock } from '../mocks/users';
import { apiTokensMock } from '../mocks/apiTokens';
import { auditMock } from '../mocks/audit';
/**
 * Mock router for demo mode.
 * Maps API endpoint patterns to mock data so ALL api.* calls (including direct
 * calls that bypass useDataFetch) return plausible data in demo/mock mode.
 */

import { mockLogEntries as allMockLogs, mockTraceIds } from '../mocks/logs/logs.mock';
import { mockSystemInfo } from '../mocks/infra/resources.mock';
import { ApiError } from '../utils/errors';
import { mockChannels } from '../mocks/alerts/channels.mock';
import { getDemoScenario, type MockScenario } from '../mocks/demoScenario';
import { mockActiveMaintenance, mockMaintenanceRoute } from '../mocks/maintenance';
import { mockVersionsRoute } from '../mocks/versions';
import { BLOCK_AT as DATABASE_BLOCK_AT, ORDERS_DB, databasesMock } from '../mocks/databases';
import { additionalAgents, additionalDockerServices, additionalObservedServices, additionalInfrastructure, additionalMonitors } from '../mocks/demoTargets';
import { createServiceTelemetry, telemetryTraces, telemetryQuantiles, type DemoTelemetry } from '../mocks/serviceTelemetry';

import type {
  LogEntry,
  LogPattern,
  LogHistogram,
  LogHistogramBucket,
  LogServiceSummary,
  AlertRule,
  CreateAlertRuleData,
  UpdateAlertRuleData,
  NotificationChannel,
  CreateNotificationChannelData,
  NotificationHistory,
  AppSettings,
  TrafficOwner,
  ApiRequest,
  ApiRequestCount,
  TraceDetail,
  TraceSummary,
  ConnectedAgent,
  AgentServiceFlat,
  AgentEvent,
  ContainerUsageLine,
  ServiceHistoryPoint,
  ResponseHistory,
  ServiceUptimeDay,
  AgentIncident,
  AgentProfile,
  AgentCollectionCapability,
  UptimeMonitor,
  UptimeMonitorInput,
  UptimeMonitorMetric,
  UptimeMonitorSummary,
  UptimeMonitorHistory,
  Server,
  ServerInput,
  ObservedService,
  ObservedServiceInput,
  DirectSetupStatus,
  ObservedServiceSetup,
  InfrastructureResource,
  InfrastructureResourceInput,
  InfrastructureResourceSetup,
  TimelineIncident,
  Acknowledgement,
  IncidentView,
  IncidentCompare,
  IncidentEvent,
  RepeatState,
  OtelMetricName,
} from './api';

// ?? Notifications ?????????????????????????????????????????????????????????????

// ?? System Resource Monitoring ????????????????????????????????????????????????


// ?? Alert Rules ???????????????????????????????????????????????????????????????

const mockAlertRules: AlertRule[] = [
  {
    id: 'direct-infra-cpu',
    name: 'Edge Collector CPU',
    type: 'resource',
    agentId: 'infra_mock_edge_01',
    metric: 'cpu',
    operator: 'gt',
    threshold: 80,
    duration: 5,
    severity: 'warning',
    isEnabled: true,
    isSystem: false,
    cooldown: 600,
    channelIds: ['1'],
    createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
  },
  {
    id: 'api-p99',
    name: 'API p99 latency',
    type: 'request',
    agentId: 'agent_demo_01',
    serviceKey: 'shop:api',
    metric: 'latency_p99',
    operator: 'gt',
    threshold: 800,
    duration: 5,
    severity: 'critical',
    isEnabled: true,
    isSystem: false,
    cooldown: 900,
    channelIds: ['1'],
    createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  },
  {
    id: '1',
    name: 'CPU 사용률 높음',
    type: 'resource',
    agentId: 'infra_mock_db_01',
    metric: 'cpu',
    operator: 'gt',
    threshold: 85,
    duration: 5,
    severity: 'warning',
    isEnabled: true,
    isSystem: false,
    cooldown: 600,
    channelIds: ['1'],
    createdAt: new Date(Date.now() - 7 * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 86_400_000).toISOString(),
  },
  // 장애 화면·발송 이력의 자원 규칙 위반(demoBreaches)이 가리키는 규칙. 이름이 같아야 알림 규칙 목록에서 찾을 수 있다.
  { id: 'db-memory', name: '메모리 80% 초과', type: 'resource', agentId: 'infra_mock_db_01', metric: 'memory', operator: 'gt', threshold: 80, duration: 5, severity: 'warning', isEnabled: true, isSystem: false, cooldown: 600, channelIds: ['1'], createdAt: new Date(Date.now() - 10 * 86_400_000).toISOString(), updatedAt: new Date(Date.now() - 10 * 86_400_000).toISOString() },
  // Checkout API 장애의 기록(incidentEventsMock)이 가리키는 규칙. 서버의 createMonitorDownRule과 같은 모양이다.
  { id: 'rule_uptime_mock_checkout', name: 'Checkout API 장애', type: 'service', serviceId: 'uptime_mock_checkout', metric: 'http_status', operator: 'gte', threshold: 400, duration: 3, severity: 'critical', isEnabled: true, isSystem: false, cooldown: 0, channelIds: ['1', '3'], createdAt: new Date(Date.now() - 12 * 86_400_000).toISOString(), updatedAt: new Date(Date.now() - 12 * 86_400_000).toISOString() },
  {
    id: '2',
    name: 'Service Down',
    type: 'service',
    agentId: 'agent_demo_01',
    serviceKey: 'shop:api',
    metric: 'http_status',
    operator: 'gte',
    threshold: 400,
    duration: 3,
    severity: 'critical',
    isEnabled: true,
    isSystem: false,
    cooldown: 0,
    channelIds: ['1', '2', '3'],
    createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  },
  {
    id: '3',
    name: 'Memory Pressure',
    type: 'resource',
    agentId: 'agent_demo_03',
    metric: 'memory',
    operator: 'gt',
    threshold: 90,
    duration: 3,
    severity: 'critical',
    isEnabled: true,
    isSystem: false,
    cooldown: 600,
    channelIds: ['2'],
    createdAt: new Date(Date.now() - 14 * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  },
  // 처음부터 켜져 있는 두 규칙(백엔드 migrateV81).
  ...([
    ['preset-no-report', '서버 데이터 수신 끊김', 'resource', 'no_report', 5, 300],
    ['preset-container-down', '컨테이너 장애', 'service', 'container_down', 3, 0],
  ] as const).map(([id, name, type, metric, duration, cooldown]): AlertRule => ({
    id, name, type, metric, operator: 'gte', threshold: 1, duration, severity: 'critical', isEnabled: true, isSystem: false, cooldown,
    channelIds: [], createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(), updatedAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
  })),
  // 기본 규칙은 꺼진 채로 들어간다(백엔드 migrateV94). 데모에서는 켜 두어 db-primary-01의 /data가 차는 것을 알린다.
  { id: 'preset-disk-forecast', name: '디스크가 곧 가득 참', type: 'resource', metric: 'disk_forecast', operator: 'lte', threshold: 24, duration: 1, severity: 'warning', isEnabled: true, isSystem: false, cooldown: 300, channelIds: ['1'], createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(), updatedAt: new Date(Date.now() - 30 * 86_400_000).toISOString() },
  // 기본 규칙(백엔드 migrateV100)도 켜 두어 orders-db의 막힌 쿼리를 알린다.
  { id: 'preset-db-attention', name: 'DB 확인 필요', type: 'resource', metric: 'db_attention', operator: 'gte', threshold: 1, duration: 2, severity: 'warning', isEnabled: true, isSystem: false, cooldown: 300, channelIds: ['1'], createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(), updatedAt: new Date(Date.now() - 30 * 86_400_000).toISOString() },
  { id: 'orders-errors', name: 'Order API error rate', type: 'request', serviceId: 'observed_mock_orders', metric: 'error_rate', operator: 'gt', threshold: 5, duration: 5, severity: 'critical', isEnabled: true, isSystem: false, cooldown: 600, channelIds: ['3'], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'billing-queue', name: 'Billing queue backlog', type: 'service', serviceId: 'observed_mock_billing', metric: 'otel_metric', metricName: 'queue.messages.pending', metricUnit: '{message}', operator: 'gt', threshold: 100, duration: 1, severity: 'warning', isEnabled: true, isSystem: false, cooldown: 0, channelIds: ['4'], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  // 데모 메트릭 기준(규칙 단위는 OTel 원본 단위: 초, 바이트, 비율). 판정은 표본으로 한다(metricHealth).
  ...([
    ['catalog-latency', 'catalog-worker 응답 시간', { serviceId: 'observed_mock_catalog' }, 'http.server.request.duration', 's', 0.5, 'warning'],
    ['catalog-active', 'catalog-worker 처리 중인 요청', { serviceId: 'observed_mock_catalog' }, 'http.server.active_requests', '{request}', 50, 'warning'],
    ['notifications-latency', 'notification-worker 처리 시간', { serviceId: 'observed_mock_notifications' }, 'messaging.process.duration', 's', 0.2, 'warning'],
    ['billing-memory', 'billing-worker 메모리', { serviceId: 'observed_mock_billing' }, 'process.memory.usage', 'By', 512 * 1_048_576, 'critical'],
    ['billing-cpu', 'billing-worker CPU 사용률', { serviceId: 'observed_mock_billing' }, 'process.cpu.utilization', '1', 0.9, 'warning'],
    ['worker-queue', '알림 대기열 적체', { agentId: 'agent_demo_03', serviceKey: 'jobs:notification-worker' }, 'queue.messages.pending', '{message}', 200, 'warning'],
    ['redis-memory', 'redis 메모리', { agentId: 'agent_demo_03', serviceKey: 'redis' }, 'redis.memory.used', 'By', 256 * 1_048_576, 'warning'],
    ['catalog-jvm', 'catalog-worker JVM 메모리', { agentId: 'agent_demo_03', serviceKey: 'jobs:catalog-worker' }, 'jvm.memory.used', 'By', 1024 * 1_048_576, 'warning'],
    ['pgbouncer-waiting', 'pgbouncer 대기 연결', { agentId: 'agent_demo_05', serviceKey: 'db:pgbouncer' }, 'pgbouncer.pools.client.waiting', '{connection}', 20, 'warning'],
  ] as const).map(([id, name, target, metricName, metricUnit, threshold, severity]): AlertRule => ({
    id, name, type: 'service', ...target, metric: 'otel_metric', metricName, metricUnit, operator: 'gt', threshold, duration: 1, severity,
    isEnabled: true, isSystem: false, cooldown: 0, channelIds: ['4'], createdAt: new Date(Date.now() - 5 * 86_400_000).toISOString(), updatedAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
  })),
  { id: 'system-boot', name: 'EveryUp 시작 알림', type: 'system', metric: 'status_change', operator: 'gt', threshold: 0, duration: 0, severity: 'info', isEnabled: true, isSystem: true, cooldown: 0, message: 'EveryUp이 시작됐습니다', channelIds: [], createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(), updatedAt: new Date(Date.now() - 30 * 86_400_000).toISOString() },
  { id: 'search-logs', name: 'Search indexing errors', type: 'log', serviceId: 'observed_mock_search', metric: 'log_level', operator: 'gte', threshold: 1, duration: 5, severity: 'warning', isEnabled: false, isSystem: false, cooldown: 300, channelIds: ['2'], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
];

// ?? Notification History ??????????????????????????????????????????????????????

// 메시지는 백엔드가 보내는 기본 문장과 같다(alerter/plain.go). 대상 이름은 문장에 넣지 않는다.
const dbBreachMessage = '메모리 사용률이 84.6%입니다', ordersBreachMessage = '최근 5분의 오류율이 11.5%입니다';
// db-primary-01의 /data(500GB)는 시간당 2.8%씩 차서 지금 66.4%다. 가장 많이 찬 디스크는 여전히 /(68.3%)라, 목록의 값만으로는 보이지 않는다.
const DEMO_DISK = { mount: '/data', percent: 66.4, perHour: 2.8, size: 500 * 1024 ** 3 };
const demoDiskPercent = (hoursAgo: number) => Math.max(48, DEMO_DISK.percent - DEMO_DISK.perHour * hoursAgo);
const diskBreachMessage = '/data 디스크가 약 14시간 뒤 가득 찹니다. 현재 사용률은 60.3%이고, 시간당 14.0GB씩 늘고 있습니다';
const databaseBreachMessage = '막힌 쿼리 2개, 2분째(막고 있는 사용자: admin)';
const historyMessages: Record<string, string> = {
  'preset-db-attention': databaseBreachMessage,
  'preset-disk-forecast': diskBreachMessage,
  'direct-infra-cpu': 'CPU 사용률이 86.4%입니다',
  'api-p99': '최근 5분의 응답 시간 p99가 1240ms입니다',
  '1': 'CPU 사용률이 91.3%입니다',
  'db-memory': dbBreachMessage,
  '2': 'HTTP 503 응답을 받았습니다',
  '3': '메모리 사용률이 93.1%입니다',
  'orders-errors': ordersBreachMessage,
  'rule_uptime_mock_checkout': '시간 초과: 5000ms 안에 응답이 없습니다',
  'preset-container-down': '컨테이너 상태가 비정상입니다: payment gateway timeout',
  'billing-queue': 'queue.messages.pending 값이 104건입니다',
  'catalog-latency': 'http.server.request.duration 값이 520ms입니다',
  'billing-memory': 'process.memory.usage 값이 524 MB입니다',
  'worker-queue': 'queue.messages.pending 값이 208건입니다',
  'redis-memory': 'redis.memory.used 값이 260 MB입니다',
  'pgbouncer-waiting': 'pgbouncer.pools.client.waiting 값이 22개입니다',
};
// 진행 중인 규칙 위반(demoBreaches)이 시작한 때. 그 첫 알림이 장애 화면으로 이어진다.
// orders-api는 26분 전부터 실패가 늘고, 요청이 20건 쌓인 23분 전에 오류율이 처음 기준을 넘는다(demoData.test.ts가 요청과 비교한다).
// /data는 130분 전에 60%를 넘으면서 처음 알린다.
// orders-db의 쿼리는 30초 넘게 막혀 확인 필요가 되고, 2분 더 이어져 알린다.
const BREACH_MINUTES = { 'preset-db-attention': (Date.now() - DATABASE_BLOCK_AT) / 60_000 - 2.5, 'db-memory': 25, 'orders-errors': 23, 'preset-disk-forecast': 130 };
const breachStart = (ruleId: keyof typeof BREACH_MINUTES) => Date.now() - BREACH_MINUTES[ruleId] * 60_000;
const dbBreachStart = breachStart('db-memory'), ordersBreachStart = breachStart('orders-errors'), diskBreachStart = breachStart('preset-disk-forecast');
// payment-worker는 12분 전에 멈췄고(mockAgentIncidents), 30초마다 하는 체크가 3회 연속 실패한 때 알렸다.
const CONTAINER_DOWN_MINUTES = 11;
// 발송한 [규칙, 몇 분 전]. 최근 24시간은 차트의 초과 시각·장애 시작과 같아야 한다(메트릭은 demoData.test.ts가 표본과 비교한다).
// 차트가 보이지 않는 하루 전부터는 나머지 규칙이 다섯 시간마다 돌아가며 발송한다.
const olderRules = ['direct-infra-cpu', 'api-p99', '1', 'db-memory', '3', 'orders-errors', 'billing-queue'];
const demoSends: [ruleId: string, minutesAgo: number, failed?: boolean][] = [
  ['preset-db-attention', BREACH_MINUTES['preset-db-attention'] - 1 / 60],
  ['rule_uptime_mock_checkout', 6 - 1 / 60], ['preset-container-down', CONTAINER_DOWN_MINUTES], ['worker-queue', 22], ['orders-errors', 23 - 1 / 60], ['catalog-latency', 25], ['db-memory', 25 - 1 / 60],
  ['billing-memory', 35], ['preset-disk-forecast', 130 - 1 / 60], ['pgbouncer-waiting', 170], ['billing-queue', 245], ['redis-memory', 815], ['2', 3 * 1440 - 1],
  ...Array.from({ length: 24 }, (_, i): [string, number, boolean] => [olderRules[i % olderRules.length], 26 * 60 + i * 300, i % 11 === 0]),
];
const demoSendIncidents: Record<string, string> = { 'db-memory': 'b-1', 'orders-errors': 'b-2', 'preset-disk-forecast': 'b-3', 'preset-db-attention': 'b-4', rule_uptime_mock_checkout: '1001' };
const historyItems = demoSends.flatMap(([ruleId, minutesAgo, failed]): Omit<NotificationHistory, 'id'>[] => {
  const rule = mockAlertRules.find(row => row.id === ruleId)!;
  const createdAt = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  const incidentId = minutesAgo < 180 ? demoSendIncidents[ruleId] : undefined;
  // 채널을 고르지 않은 규칙은 켜진 채널 전체로 보낸다.
  return (rule.channelIds.length ? rule.channelIds : mockChannels.filter(c => c.isEnabled).map(c => c.id)).map(channelId => {
    const channel = mockChannels.find(c => c.id === channelId) ?? mockChannels[0];
    return {
      ruleId, channelId: channel.id, channelName: channel.name, channelType: channel.type,
      alertType: rule.metric === 'otel_metric' ? 'otel_metric' : rule.type === 'request' ? 'api_request' : rule.type === 'resource' ? 'resource' : 'endpoint',
      severity: rule.severity, serviceId: rule.serviceId ?? undefined,
      ...(ruleId === 'db-memory' || ruleId === 'preset-disk-forecast' ? { hostId: 'infra_mock_db_01', hostName: 'db-primary-01' } : {}),
      ...(ruleId === 'preset-db-attention' ? { serviceId: ORDERS_DB.id, serviceName: ORDERS_DB.name } : {}),
      ...(ruleId === 'preset-container-down' ? { serviceId: 'agent_demo_01/shop:payment-worker', serviceName: 'shop/payment-worker' } : {}),
      message: historyMessages[ruleId], status: failed ? 'failed' : 'sent', retryCount: failed ? 3 : 0,
      ...(incidentId ? { note: '최초', incidentId } : {}),
      errorMessage: failed ? 'Webhook delivery timeout' : undefined, createdAt, sentAt: failed ? undefined : createdAt,
    };
  });
}).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((row, i, rows): NotificationHistory => ({ ...row, id: rows.length - i }));
// 첫 시작(empty)은 이력이 없다. 정상 시나리오에는 진행 중인 장애와 위반이 없으므로 그것이 보낸 발송도 없다.
function scenarioHistory(scenario: MockScenario): NotificationHistory[] {
  if (scenario === 'empty') return [];
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
  return scenario === 'normal' ? historyItems.filter(row => row.createdAt < hourAgo && !row.incidentId) : historyItems;
}

// ?? API Requests ??????????????????????????????????????????????????????????????

// 채널별 7일 발송·실패·최근 발송과 규칙 수 — 서버의 /notifications/health와 같은 모양.
function mockChannelHealth(scenario: MockScenario) {
  const history = scenarioHistory(scenario);
  return mockChannels.map(channel => {
    const rows = history.filter(row => row.channelId === channel.id);
    return {
      channelId: channel.id,
      lastSentAt: rows.find(row => row.status === 'sent')?.createdAt,
      successCount: rows.filter(row => row.status === 'sent').length,
      failedCount: rows.filter(row => row.status === 'failed').length,
      ruleCount: mockAlertRules.filter(rule => rule.isEnabled && (!rule.channelIds?.length || rule.channelIds.includes(channel.id))).length,
    };
  });
}

const now2 = Date.now();
const s = (secondsAgo: number) => new Date(now2 - secondsAgo * 1000).toISOString();

const mockApiRequests: ApiRequest[] = [
  { id: 1, serviceId: '1', requestId: '01HV8QZXKAB1', method: 'POST',   path: '/api/v1/auth/login',        pathTemplate: '/api/v1/auth/login',        statusCode: 504, durationMs: 5012, clientIp: '10.0.0.5',  isError: true,  error: 'upstream timeout', traceId: mockTraceIds.apiGatewayAuth, spanId: '00f067aa0ba902b7', createdAt: s(30) },
  { id: 2, serviceId: '1', requestId: '01HV8QZXKAC2', method: 'GET',    path: '/api/v1/users/42',          pathTemplate: '/api/v1/users/:id',         statusCode: 200, durationMs: 18,   clientIp: '10.0.0.12', isError: false, createdAt: s(90) },
  { id: 3, serviceId: '1', requestId: '01HV8QZXKAD3', method: 'PUT',    path: '/api/v1/users/7/profile',   pathTemplate: '/api/v1/users/:id/profile', statusCode: 422, durationMs: 35,   clientIp: '10.0.0.7',  isError: false, createdAt: s(200) },
  { id: 4, serviceId: '1', requestId: '01HV8QZXKAE4', method: 'DELETE', path: '/api/v1/orders/1a2b3c4d',  pathTemplate: '/api/v1/orders/:id',        statusCode: 500, durationMs: 312,  clientIp: '10.0.0.3',  isError: true,  error: 'deadlock detected', createdAt: s(400) },
  { id: 5, serviceId: '1', requestId: '01HV8QZXKAF5', method: 'GET',    path: '/api/v1/products',         pathTemplate: '/api/v1/products',          statusCode: 200, durationMs: 67,   clientIp: '10.0.0.9',  isError: false, createdAt: s(600) },
  { id: 6, serviceId: '5', requestId: '01HV8QZXKAG6', method: 'POST',   path: '/api/v1/payments',         pathTemplate: '/api/v1/payments',          statusCode: 503, durationMs: 5018, clientIp: '10.0.0.15', isError: true,  error: 'payment gateway timeout', traceId: mockTraceIds.paymentWebhook, spanId: '7ad6b7169203331b', createdAt: s(400) },
];

const ns = (secondsAgo: number, offsetMs = 0) => (now2 - secondsAgo * 1000 + offsetMs) * 1_000_000;

const consumerTraceId = 'c0f5ea71b2d34e8fa91c7d3b5e604a2f';

// The consumer trace carries no HTTP method or status, so the api_requests
// projection drops it; the trace list is the only place it shows up.
const mockTraceDetails: Record<string, TraceDetail> = {
  [mockTraceIds.apiGatewayAuth]: {
    traceId: mockTraceIds.apiGatewayAuth,
    spans: [
      {
        id: 1,
        serviceId: '1',
        serviceName: 'API Gateway',
        traceId: mockTraceIds.apiGatewayAuth,
        spanId: '00f067aa0ba902b7',
        name: 'POST /api/v1/auth/login',
        kind: 'SERVER',
        startUnixNano: ns(30),
        endUnixNano: ns(30, 5012),
        durationMs: 5012,
        statusCode: 'ERROR',
        statusMessage: 'upstream timeout',
        attributes: {
          'http.request.method': 'POST',
          'url.path': '/api/v1/auth/login',
          'http.response.status_code': 504,
          'http.request.header.content-type': ['application/json'],
          'http.request.header.user-agent': ['Mozilla/5.0 (demo)'],
          'http.request.header.authorization': '***',
          'http.response.header.content-type': ['application/json; charset=utf-8'],
        },
        events: [
          {
            name: 'request_body_masked',
            timeUnixNano: ns(30),
            attributes: { body: '{"username":"alice@example.com","password":"***"}', body_size: 49, body_truncated: false, mask_applied: true },
          },
          {
            name: 'response_body_masked',
            timeUnixNano: ns(30, 5012),
            attributes: { body: '{"error":"upstream_timeout","upstream":"auth.internal"}', body_size: 55, body_truncated: false, mask_applied: true },
          },
        ],
        resource: { 'service.name': 'api-gateway', 'deployment.environment': 'demo' },
        createdAt: s(30),
      },
      {
        id: 2,
        serviceId: '2',
        serviceName: 'Auth Service',
        traceId: mockTraceIds.apiGatewayAuth,
        spanId: 'b7ad6b7169203331',
        parentSpanId: '00f067aa0ba902b7',
        name: 'POST auth.internal:8080/session',
        kind: 'CLIENT',
        startUnixNano: ns(30, 8),
        endUnixNano: ns(30, 5008),
        durationMs: 5000,
        statusCode: 'ERROR',
        statusMessage: 'upstream timeout',
        attributes: {
          'server.address': 'auth.internal',
          'server.port': 8080,
          'error.type': 'timeout',
        },
        resource: { 'service.name': 'api-gateway', 'service.version': '1.8.0' },
        createdAt: s(30),
      },
    ],
    logs: allMockLogs.filter((log) => log.traceId === mockTraceIds.apiGatewayAuth),
    apiRequests: mockApiRequests.filter((request) => request.traceId === mockTraceIds.apiGatewayAuth),
  },
  // A Kafka consumer trace: no HTTP method or status anywhere, so nothing here
  // becomes an api_request. It is reachable only through the trace list.
  [consumerTraceId]: {
    traceId: consumerTraceId,
    spans: [
      {
        id: 90, serviceId: '1', serviceName: 'api',
        traceId: consumerTraceId, spanId: 'a1b2c3d4e5f60718',
        name: 'orders.process', kind: 'CONSUMER',
        startUnixNano: ns(45), endUnixNano: ns(45, 2480), durationMs: 2480,
        statusCode: 'OK',
        attributes: { 'messaging.system': 'kafka', 'messaging.destination.name': 'orders', 'messaging.message.body.size': 412 },
        resource: { 'service.name': 'api', 'deployment.environment': 'demo' },
        createdAt: s(45),
      },
      {
        id: 91, serviceId: '1', serviceName: 'api',
        traceId: consumerTraceId, spanId: 'b2c3d4e5f6071829', parentSpanId: 'a1b2c3d4e5f60718',
        name: 'SELECT orders', kind: 'CLIENT',
        startUnixNano: ns(45, 60), endUnixNano: ns(45, 210), durationMs: 150,
        statusCode: 'OK',
        attributes: { 'db.system': 'postgresql', 'db.operation': 'SELECT' },
        createdAt: s(45),
      },
      {
        id: 92, serviceId: '1', serviceName: 'api',
        traceId: consumerTraceId, spanId: 'c3d4e5f607182930', parentSpanId: 'a1b2c3d4e5f60718',
        name: 'inventory.reserve', kind: 'CLIENT',
        startUnixNano: ns(45, 220), endUnixNano: ns(45, 2400), durationMs: 2180,
        statusCode: 'ERROR', statusMessage: 'inventory service deadline exceeded',
        attributes: { 'rpc.system': 'grpc', 'rpc.service': 'Inventory' },
        createdAt: s(45),
      },
      {
        id: 93, serviceId: '1', serviceName: 'api',
        traceId: consumerTraceId, spanId: 'd4e5f60718293041', parentSpanId: 'a1b2c3d4e5f60718',
        name: 'orders.retry.enqueue', kind: 'PRODUCER',
        startUnixNano: ns(45, 2410), endUnixNano: ns(45, 2470), durationMs: 60,
        statusCode: 'OK',
        attributes: { 'messaging.system': 'kafka', 'messaging.destination.name': 'orders.retry' },
        createdAt: s(45),
      },
    ],
    logs: [],
    apiRequests: [],
  },
  [mockTraceIds.paymentWebhook]: {
    traceId: mockTraceIds.paymentWebhook,
    spans: [
      {
        id: 3,
        serviceId: '5',
        serviceName: 'Payment Worker',
        traceId: mockTraceIds.paymentWebhook,
        spanId: '7ad6b7169203331b',
        name: 'POST /api/v1/payments',
        kind: 'SERVER',
        startUnixNano: ns(400),
        endUnixNano: ns(400, 5018),
        durationMs: 5018,
        statusCode: 'ERROR',
        statusMessage: 'payment gateway timeout',
        attributes: {
          'http.request.method': 'POST',
          'url.path': '/api/v1/payments',
          'http.response.status_code': 503,
        },
        events: [
          {
            name: 'request_body_masked',
            timeUnixNano: ns(400),
            attributes: { body: '{"orderId":"ord_1a2b3c","amount":48000,"currency":"KRW","card":"***"}', body_size: 69, body_truncated: false, mask_applied: true },
          },
          {
            name: 'response_body_masked',
            timeUnixNano: ns(400, 5018),
            attributes: { body: '{"error":"upstream_timeout","gateway":"payments.partner.io"}', body_size: 60, body_truncated: false, mask_applied: true },
          },
        ],
        resource: { 'service.name': 'payment-worker', 'deployment.environment': 'demo' },
        createdAt: s(400),
      },
      {
        id: 4,
        serviceId: '5',
        serviceName: 'Payment Worker',
        traceId: mockTraceIds.paymentWebhook,
        spanId: 'c4da95f66b729f70',
        parentSpanId: '7ad6b7169203331b',
        name: 'POST payments.partner.io/charge',
        kind: 'CLIENT',
        startUnixNano: ns(400, 15),
        endUnixNano: ns(400, 5015),
        durationMs: 5000,
        statusCode: 'ERROR',
        statusMessage: 'payment gateway timeout',
        attributes: {
          'server.address': 'payments.partner.io',
          'error.type': 'timeout',
        },
        resource: { 'service.name': 'payment-worker', 'service.version': '2.4.1' },
        createdAt: s(400),
      },
    ],
    logs: allMockLogs.filter((log) => log.traceId === mockTraceIds.paymentWebhook),
    apiRequests: mockApiRequests.filter((request) => request.traceId === mockTraceIds.paymentWebhook),
  },
};


// ?? Settings ??????????????????????????????????????????????????????????????????

// ?? Agents ???????????????????????????????????????????????????????????????????

const mockAgents: ConnectedAgent[] = [
  {
    id: 'agent_demo_01', name: 'prod-server', version: '0.3.0',
    lastSeenAt: new Date(Date.now() - 15_000).toISOString(),
    createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 15_000).toISOString(),
    profile: { kind: 'all-in-one', capabilities: ['uptime', 'logs', 'infrastructure', 'api', 'metrics'] },
    capabilities: {
      checkedAt: new Date(Date.now() - 20_000).toISOString(),
      host: { os: 'linux', arch: 'amd64', kernelVersion: '6.8.0', btf: true, lockdown: 'none' },
      containerMonitoring: { state: 'available' },
      hostMetrics: { state: 'available' },
      automaticTracing: { state: 'available' },
      contextPropagation: { state: 'degraded', reason: 'not_enabled' },
    },
  },
  {
    // Created but never connected — renders as a pending card in the main grid.
    id: 'agent_demo_02', name: 'staging-api',
    lastSeenAt: new Date(Date.now() - 90_000).toISOString(),
    createdAt: new Date(Date.now() - 90_000).toISOString(),
    updatedAt: new Date(Date.now() - 90_000).toISOString(),
    profile: { kind: 'basic', capabilities: ['uptime', 'logs'] },
  },
  ...additionalAgents,
];

const mockAgentServicesFlat: AgentServiceFlat[] = [
  {
    agentId: 'agent_demo_01', agentName: 'prod-server',
    key: 'shop:api', name: 'shop/api', checkType: 'http', runtime: 'node',
    image: 'ghcr.io/shop/api:2.4.1', restartCount: 0, cpuLimit: 2,
    startedAt: new Date(Date.now() - 4 * 86400_000 - 3 * 3600_000).toISOString(),
    endpoint: 'http://api:8080/health', healthy: true, seen: true, silenced: false,
    lastStatus: 200, lastLatency: '42ms',
    updatedAt: new Date(Date.now() - 30_000).toISOString(),
    observedAt: new Date(Date.now() - 30_000).toISOString(),
  },
  {
    agentId: 'agent_demo_01', agentName: 'prod-server',
    key: 'postgres', name: 'postgres', checkType: 'tcp',
    image: 'postgres:16-alpine', restartCount: 0,
    startedAt: new Date(Date.now() - 4 * 86400_000 - 3 * 3600_000).toISOString(),
    endpoint: 'postgres:5432', healthy: true, seen: true, silenced: false,
    lastStatus: 0, lastLatency: '5ms',
    updatedAt: new Date(Date.now() - 30_000).toISOString(),
    observedAt: new Date(Date.now() - 30_000).toISOString(),
  },
  {
    agentId: 'agent_demo_01', agentName: 'prod-server',
    key: 'shop:payment-worker', name: 'shop/payment-worker', checkType: 'http', runtime: 'java',
    image: 'ghcr.io/shop/payment-worker:1.8.3', restartCount: 4, memoryLimit: 1024 ** 3,
    startedAt: new Date(Date.now() - PAYMENT_RESTARTS[0] * 60_000).toISOString(),
    endpoint: 'http://payment-worker:8090/health', healthy: false, seen: true, silenced: false,
    lastStatus: 503, lastLatency: '5001ms', lastError: 'payment gateway timeout',
    updatedAt: new Date(Date.now() - 90_000).toISOString(),
    observedAt: new Date(Date.now() - 90_000).toISOString(),
  },
  ...additionalDockerServices,
];

const nowAgent = Date.now();

const mockAgentIncidents: AgentIncident[] = [
  {
    agentId: 'agent_demo_01', key: 'shop:payment-worker', serviceName: 'shop/payment-worker',
    startedAt: new Date(nowAgent - 12 * 60_000).toISOString(),
    durationSec: 12 * 60, active: true,
  },
  {
    agentId: 'agent_demo_01', key: 'shop:api', serviceName: 'shop/api',
    startedAt: new Date(nowAgent - 3 * 86_400_000).toISOString(),
    endedAt: new Date(nowAgent - 3 * 86_400_000 + 24 * 60_000).toISOString(),
    durationSec: 24 * 60, active: false,
  },
  {
    agentId: 'agent_demo_01', key: 'postgres', serviceName: 'postgres',
    startedAt: new Date(nowAgent - 8 * 86_400_000).toISOString(),
    endedAt: new Date(nowAgent - 8 * 86_400_000 + 8 * 60_000).toISOString(),
    durationSec: 8 * 60, active: false,
  },
  { agentId: 'agent_demo_03', key: 'jobs:catalog-worker', serviceName: 'jobs/catalog-worker', startedAt: new Date(nowAgent - 2 * 86_400_000).toISOString(), endedAt: new Date(nowAgent - 2 * 86_400_000 + 6 * 60_000).toISOString(), durationSec: 360, active: false },
  { agentId: 'agent_demo_03', key: 'jobs:notification-worker', serviceName: 'jobs/notification-worker', startedAt: new Date(nowAgent - 5 * 3_600_000).toISOString(), endedAt: new Date(nowAgent - 5 * 3_600_000 + 4 * 60_000).toISOString(), durationSec: 240, active: false },
  { agentId: 'agent_demo_04', key: 'search:api', serviceName: 'search/api', startedAt: new Date(nowAgent - 4 * 86_400_000).toISOString(), endedAt: new Date(nowAgent - 4 * 86_400_000 + 3 * 60_000).toISOString(), durationSec: 180, active: false },
];

// Collector가 보내는 기록 그대로다(agent.go의 auditEvent). 시각은 mockAgentIncidents의 시작(alert_sent)·종료(recovery_sent)와 같다.
const mockAgentEvents: AgentEvent[] = [
  {
    id: 1, agentId: 'agent_demo_01', time: new Date(nowAgent - 12 * 60_000).toISOString(),
    type: 'alert_sent', targetKey: 'shop:payment-worker', serviceName: 'shop/payment-worker',
    message: 'http://payment-worker:8090/health failed: payment gateway timeout',
    createdAt: new Date(nowAgent - 12 * 60_000).toISOString(),
  },
  {
    id: 2, agentId: 'agent_demo_01', time: new Date(nowAgent - 3 * 86_400_000 + 24 * 60_000).toISOString(),
    type: 'recovery_sent', targetKey: 'shop:api', serviceName: 'shop/api',
    message: 'service recovered',
    createdAt: new Date(nowAgent - 3 * 86_400_000 + 24 * 60_000).toISOString(),
  },
  { id: 5, agentId: 'agent_demo_04', time: new Date(nowAgent - 4 * 86_400_000 + 3 * 60_000).toISOString(), type: 'recovery_sent', targetKey: 'search:api', serviceName: 'search/api', message: 'service recovered', createdAt: new Date(nowAgent - 4 * 86_400_000 + 3 * 60_000).toISOString() },
  { id: 8, agentId: 'agent_demo_03', time: new Date(nowAgent - 5 * 3_600_000 + 4 * 60_000).toISOString(), type: 'recovery_sent', targetKey: 'jobs:notification-worker', serviceName: 'jobs/notification-worker', message: 'service recovered', createdAt: new Date(nowAgent - 5 * 3_600_000 + 4 * 60_000).toISOString() },
  { id: 9, agentId: 'agent_demo_03', time: new Date(nowAgent - 5 * 3_600_000).toISOString(), type: 'alert_sent', targetKey: 'jobs:notification-worker', serviceName: 'jobs/notification-worker', message: 'jobs/notification-worker is down (Exited (137) 2 seconds ago (OOMKilled))', createdAt: new Date(nowAgent - 5 * 3_600_000).toISOString() },
  { id: 4, agentId: 'agent_demo_03', time: new Date(nowAgent - 2 * 86_400_000 + 6 * 60_000).toISOString(), type: 'recovery_sent', targetKey: 'jobs:catalog-worker', serviceName: 'jobs/catalog-worker', message: 'service recovered', createdAt: new Date(nowAgent - 2 * 86_400_000 + 6 * 60_000).toISOString() },
];

// Rollouts give each Docker environment a deployment marker in its history. 재시작은 `restarts=1`일 때만 준다(백엔드 GetDeploys).
const mockDeploys: AgentEvent[] = [
  {
    id: 3, agentId: 'agent_demo_01', time: new Date(nowAgent - 3.4 * 3_600_000).toISOString(),
    type: 'deploy', targetKey: 'shop:api', serviceName: 'shop/api', message: 'ghcr.io/shop/api:2.4.1',
    metadata: { image: 'ghcr.io/shop/api:2.4.1', previousImage: 'ghcr.io/shop/api:2.4.0' },
    createdAt: new Date(nowAgent - 3.4 * 3_600_000).toISOString(),
  },
  { id: 6, agentId: 'agent_demo_03', time: new Date(nowAgent - 2 * 86_400_000 - 120_000).toISOString(), type: 'deploy', targetKey: 'jobs:catalog-worker', serviceName: 'jobs/catalog-worker', message: 'ghcr.io/shop/catalog:3.2.0', metadata: { image: 'ghcr.io/shop/catalog:3.2.0', previousImage: 'ghcr.io/shop/catalog:3.2.0' }, createdAt: new Date(nowAgent - 2 * 86_400_000 - 120_000).toISOString() },
  { id: 7, agentId: 'agent_demo_04', time: new Date(nowAgent - 4 * 86_400_000 - 120_000).toISOString(), type: 'deploy', targetKey: 'search:api', serviceName: 'search/api', message: 'ghcr.io/shop/search:2.1.0', metadata: { image: 'ghcr.io/shop/search:2.1.0', previousImage: 'ghcr.io/shop/search:2.0.3' }, createdAt: new Date(nowAgent - 4 * 86_400_000 - 120_000).toISOString() },
  ...[...PAYMENT_RESTARTS].reverse().map((minutes, i): AgentEvent => ({
    id: 20 + i, agentId: 'agent_demo_01', time: new Date(nowAgent - minutes * 60_000).toISOString(), type: 'restart',
    targetKey: 'shop:payment-worker', serviceName: 'shop/payment-worker', message: 'ghcr.io/shop/payment-worker:1.8.3', createdAt: new Date(nowAgent - minutes * 60_000).toISOString(),
  })),
];

const usageTotal = (samples: [t: number, value: number, max?: number][]) => samples.length
  ? { avg: summarize(samples.map(([, value]) => value)).avg, max: Math.max(...samples.map(([, value, max]) => max ?? value)) } : null;
/** 목록의 선 한 칸(백엔드 usageLineStep): 90칸까지, 짧아도 3분이고 긴 기간은 시간 단위다. */
function usageSteps(window: [number, number]) {
  const { hourly } = sampleTimes(...window);
  const step = Math.max(stepOf(window, 90), hourly ? 3_600_000 : 180_000);
  return { step, from: hourly ? Math.floor(window[0] / 3_600_000) * 3_600_000 : window[0] };
}
/** 컨테이너의 CPU·메모리 표본. */
function usageSamples(service: AgentServiceFlat, name: 'cpu' | 'memory', window: [number, number]): [t: number, value: number, max?: number][] {
  const at = containerUsageAt(service.key, mockAgentServicesFlat.findIndex(row => row.agentId === service.agentId && row.key === service.key), name, getDemoScenario() !== 'normal');
  if (!at) return [];
  const round = (value: number) => name === 'cpu' ? value : Math.round(value);
  const { step, times, hourly } = sampleTimes(...window);
  if (!hourly) return times.map((t) => [t, round(at(t))]);
  return times.map((t) => { const { avg, max } = summarize(within(t, step, window[1]).map(at)); return [t, round(avg), round(max)]; });
}
function mockUsageLine(service: AgentServiceFlat, name: 'cpu' | 'memory', window?: [number, number]): ContainerUsageLine | undefined {
  if (window) {
    const rows = usageSamples(service, name, window);
    if (!rows.length) return undefined;
    const { from, step } = usageSteps(window);
    const values = Array.from({ length: Math.ceil((window[1] - from) / step) }, (): number | null => null);
    for (const [t, value, max = value] of rows) { const i = Math.floor((t - from) / step); if (i >= 0 && i < values.length) values[i] = Math.max(values[i] ?? 0, max); }
    return { now: Date.now() - window[1] < 60_000 ? rows[rows.length - 1][1] : null, ...usageTotal(rows)!, values };
  }
  const samples = usageSamples(service, name, [Date.now() - 6 * 3_600_000, Date.now()]);
  if (!samples.length) return undefined;
  const from = Date.now() - 6 * 3_600_000;
  const values = Array.from({ length: 72 }, (): number | null => null);
  for (const [t, value] of samples) { const i = Math.min(71, Math.floor((t - from) / 300_000)); values[i] = Math.max(values[i] ?? 0, value); }
  return { now: samples[samples.length - 1][1], values };
}
function hostCapacity(agentId: string) {
  const info = awaitingFirstMetric(agentId) ? undefined : mockHostInfo(agentId);
  return { cores: info?.cpu.cores ?? 0, memoryTotal: (info?.memory.total ?? 0) * 1024 ** 3 };
}

// Level + message with the digits masked, like the server's pattern grouping.
// The per-service log endpoints are already scoped, so no service part.
function mockFingerprint(log: Pick<LogEntry, 'level' | 'message'>) {
  return `${log.level}:${log.message.replace(/\d+/g, '#')}`;
}

// The real handler applies level/search/from server-side; mirror it so demo mode
// responds to the filter bar and the header time range.
function filterMockLogs(rows: LogEntry[], endpoint: string): LogEntry[] {
  const query = new URLSearchParams(endpoint.split('?')[1] ?? '');
  const level = query.get('level');
  const search = query.get('search')?.toLowerCase();
  const from = query.get('from'), to = query.get('to');
  const attrKey = query.get('attrKey');
  const attrValue = query.get('attrValue') ?? '';
  const traceId = query.get('traceId');
  const fingerprint = query.get('fingerprint');
  // A log with no such attribute must drop out, not match on a coerced blank.
  const matchesAttribute = (log: LogEntry) => {
    if (!attrKey) return true;
    const attributes = (log.metadata as { attributes?: Record<string, unknown> } | undefined)?.attributes;
    if (!attributes || !(attrKey in attributes)) return false;
    return String(attributes[attrKey]) === attrValue;
  };
  return rows.filter(log =>
    (!level || log.level === level)
    && (!search || log.message.toLowerCase().includes(search))
    && (!traceId || log.traceId === traceId)
    && (!fingerprint || mockFingerprint(log) === fingerprint)
    && matchesAttribute(log)
    && (!from || log.createdAt >= from) && (!to || log.createdAt <= to));
}

const mockAgentServiceLogs: LogEntry[] = [
  { id: 101, serviceId: '', serviceName: 'shop/api', level: 'error', message: 'Connection timeout to upstream: auth.internal:8080 after 5000ms', source: 'otlp', traceId: mockTraceIds.apiGatewayAuth, metadata: { attributes: { 'http.request.method': 'POST', 'http.route': '/api/v1/auth/login', 'http.status_code': 504, 'deployment.environment': 'prod' } }, createdAt: new Date(nowAgent - 25_000).toISOString() },
  { id: 102, serviceId: '', serviceName: 'shop/api', level: 'warn',  message: 'Rate limit exceeded for client IP 203.0.113.42 — throttling to 10 req/s', source: 'otlp', metadata: { attributes: { 'http.request.method': 'GET', 'http.route': '/users/:id', 'http.status_code': 429, 'deployment.environment': 'prod' } }, createdAt: new Date(nowAgent - 180_000).toISOString() },
  { id: 103, serviceId: '', serviceName: 'shop/api', level: 'info',  message: 'Server listening on :8080', source: 'otlp', metadata: { attributes: { 'deployment.environment': 'prod' } }, createdAt: new Date(nowAgent - 600_000).toISOString() },
  { id: 104, serviceId: '', serviceName: 'shop/api', level: 'error', message: 'Payment gateway timeout after 5000ms', source: 'otlp', traceId: mockTraceIds.paymentWebhook, metadata: { attributes: { 'http.request.method': 'POST', 'http.route': '/api/v1/payments', 'http.status_code': 503, 'deployment.environment': 'prod' } }, createdAt: new Date(nowAgent - 395_000).toISOString() },
];

// limit/offset window the real handlers apply; total stays the unpaged count.
function pageMockRows<R>(rows: R[], endpoint: string): { data: R[]; total: number } {
  const query = new URLSearchParams(endpoint.split('?')[1] ?? '');
  const offset = Number(query.get('offset') ?? 0);
  const limit = Number(query.get('limit') ?? 100);
  return { data: rows.slice(offset, offset + limit), total: rows.length };
}

// Same idea as filterMockLogs — the real handler filters server-side.
function filterMockRequests(rows: ApiRequest[], endpoint: string): ApiRequest[] {
  const query = new URLSearchParams(endpoint.split('?')[1] ?? '');
  const search = query.get('search')?.toLowerCase();
  const from = query.get('from');
  const errorsOnly = query.get('errorsOnly') === 'true';
  const traceId = query.get('traceId');
  const to = query.get('to');
  const minStatus = Number(query.get('minStatus') ?? 0);
  const maxStatus = Number(query.get('maxStatus') ?? 0);
  const method = query.get('method');
  const pathTemplate = query.get('pathTemplate');
  return rows.filter(request =>
    (!errorsOnly || request.isError)
    && (!method || request.method === method)
    && (!pathTemplate || (request.pathTemplate || request.path) === pathTemplate)
    && (!query.has('errorMessage') || ((request.error ?? '') === query.get('errorMessage') && (request.isError || request.statusCode >= 400)))
    && (!traceId || request.traceId === traceId)
    && (!search || request.path.toLowerCase().includes(search))
    && (!from || request.createdAt >= from)
    && (!to || request.createdAt <= to)
    && (!minStatus || request.statusCode >= minStatus)
    && (!maxStatus || request.statusCode <= maxStatus));
}

const mockAgentServiceRequests: ApiRequest[] = [
  { id: 201, serviceId: '', serviceName: 'shop/api', requestId: 'r01', method: 'POST',   path: '/api/v1/auth/login',      pathTemplate: '/api/v1/auth/login',  statusCode: 504, durationMs: 5012, isError: true, error: 'upstream timeout', traceId: mockTraceIds.apiGatewayAuth, createdAt: new Date(nowAgent - 30_000).toISOString() },
  { id: 202, serviceId: '', serviceName: 'shop/api', requestId: 'r02', method: 'GET',    path: '/api/v1/users/42',        pathTemplate: '/api/v1/users/:id',   statusCode: 200, durationMs: 18,  isError: false, createdAt: new Date(nowAgent - 90_000).toISOString() },
  { id: 203, serviceId: '', serviceName: 'shop/api', requestId: 'r03', method: 'POST',   path: '/api/v1/payments',        pathTemplate: '/api/v1/payments',    statusCode: 503, durationMs: 5018, isError: true,  error: 'payment gateway timeout', traceId: mockTraceIds.paymentWebhook, createdAt: new Date(nowAgent - 400_000).toISOString() },
  { id: 204, serviceId: '', serviceName: 'shop/api', requestId: 'r04', method: 'GET',    path: '/api/v1/products',        pathTemplate: '/api/v1/products',    statusCode: 200, durationMs: 67,  isError: false, createdAt: new Date(nowAgent - 600_000).toISOString() },
];

// 백엔드처럼 `bucketMins`가 있으면 그 폭, 없으면 창의 길이로 정한 폭이다. 폭의 배수에 놓인다.
function mockBuckets(endpoint: string) {
  const query = new URLSearchParams(endpoint.split('?')[1] ?? '');
  const [from, to] = queryWindow(query, nowAgent);
  const series = (name: string, value: number) => Date.parse(query.get(name) ?? '') || value;
  const width = Number(query.get('bucketMins')) * 60_000 || stepOf([series('seriesFrom', from), series('seriesTo', to)]);
  return { width, last: Math.floor(to / width) * width, count: Math.floor(to / width) - Math.floor(from / width) };
}

// Derive chart buckets from the same requests shown in the detail list.
function mockRequestStats(endpoint: string) {
  const rows = endpointRequests(endpoint);
  const { width } = mockBuckets(endpoint);
  const grouped = new Map<number, ApiRequest[]>();
  for (const row of rows) {
    const start = Math.floor(Date.parse(row.createdAt) / width) * width;
    const group = grouped.get(start);
    if (group) group.push(row); else grouped.set(start, [row]);
  }
  const buckets = [...grouped.entries()].sort(([a], [b]) => a - b).map(([start, batch]) => {
    const values = batch.map(row => row.durationMs).filter(value => value > 0).sort((a, b) => a - b);
    const percentile = (p: number) => values[Math.max(0, Math.ceil(values.length * p) - 1)] ?? 0;
    const count = batch.length;
    const errorCount = batch.filter(row => row.isError).length;
    const [p50, p95, p99] = [percentile(0.5), percentile(0.95), percentile(0.99)];
    return { time: new Date(start).toISOString(), count, errorCount, ...statusClassCounts(batch), p50, p95, p99, timed: values.length };
  });
  if (!endpoint.startsWith('/servers/')) return { stepSeconds: width / 1000, buckets };
  const targets = [...groupRows(rows, row => mockOwnerKey(endpoint, row)).values()].map(batch => {
    const { errorCount, p95, timed } = mockLatency(batch);
    const slots = buckets.map(({ time }) => batch.filter(row => Math.floor(Date.parse(row.createdAt) / width) * width === Date.parse(time)));
    return { ...mockOwner(endpoint, batch[0]), count: batch.length, errorCount, p95, timed,
      series: { count: slots.map(slot => slot.length), errorCount: slots.map(slot => mockLatency(slot).errorCount), p95: slots.map(slot => mockLatency(slot).p95) } };
  });
  return { stepSeconds: width / 1000, buckets, targets };
}

// 쌓은 막대의 분류별 건수. 백엔드 countRequest와 같다.
function statusClassCounts(rows: ApiRequest[]) {
  const cls = (n: number) => rows.filter(row => Math.floor(row.statusCode / 100) === n).length;
  return { count2xx: cls(2), count3xx: cls(3), count4xx: cls(4), count5xx: cls(5) };
}

// 오류 유형: Endpoint + 상태 코드 + 메시지. 5xx 먼저, 많은 순, 최근 순(백엔드 ErrorGroups와 같다).
function mockRequestErrors(endpoint: string) {
  const errorKey = (row: ApiRequest) => `${mockOwnerKey(endpoint, row)} ${row.method} ${row.pathTemplate || row.path} ${row.statusCode} ${row.error ?? ''}`;
  const { width } = mockBuckets(endpoint);
  const failures = endpointRequests(endpoint).filter(row => row.isError || row.statusCode >= 400);
  const groups = groupRows(failures, errorKey);
  const trends = groupRows(seriesRequests(endpoint).filter(row => row.isError || row.statusCode >= 400), errorKey);
  const out = [...groups].map(([key, rows]) => {
    const times = rows.map(row => row.createdAt).sort();
    const series = new Map<number, number>();
    trends.get(key)?.forEach(row => { const slot = Math.floor(Date.parse(row.createdAt) / width) * width; series.set(slot, (series.get(slot) ?? 0) + 1); });
    return {
      ...mockOwner(endpoint, rows[0]), method: rows[0].method, path: rows[0].pathTemplate || rows[0].path, statusCode: rows[0].statusCode, message: rows[0].error ?? '',
      count: rows.length, firstAt: times[0], lastAt: times[times.length - 1],
      series: [...series.entries()].sort(([a], [b]) => a - b).map(([time, count]) => ({ time: new Date(time).toISOString(), count })),
    };
  }).sort((a, b) => Number(b.statusCode >= 500) - Number(a.statusCode >= 500) || b.count - a.count || b.lastAt.localeCompare(a.lastAt));
  const { count4xx } = statusClassCounts(failures);
  const count5xx = failures.filter(row => row.statusCode >= 500).length;
  return { stepSeconds: width / 1000, groups: out.slice(0, 200), total: out.length, count5xx, count4xx, countOtel: failures.length - count5xx - count4xx };
}

// Use the service's own logs for its volume histogram — filtered like the list,
// so a level or search narrows the chart and its totals too.
function mockLogHistogram(endpoint: string, all = endpointTelemetry(endpoint)?.logs ?? []): LogHistogramBucket[] | LogHistogram {
  const buckets: LogHistogramBucket[] = [];
  const { width, last, count: n } = mockBuckets(endpoint);
  const rows = filterMockLogs(all, endpoint);
  const answer = (list: LogHistogramBucket[]) => /[?&]bucketMins=/.test(endpoint) ? list : { stepSeconds: width / 1000, buckets: list };
  if (rows.length === 0) return answer(buckets);
  for (let i = n; i >= 0; i -= 1) {
    const time = new Date(last - i * width).toISOString();
    const bucket = { time, error: 0, warn: 0, info: 0, debug: 0, trace: 0 };
    rows.forEach(log => { const at = new Date(log.createdAt).getTime(); if (at >= last - i * width && at < last - (i - 1) * width) bucket[log.level] += 1; });
    buckets.push(bucket);
  }
  return answer(buckets);
}

// Hourly error/warn buckets for the logs page cards, newest last: errors keyed by
// hours ago, plus a warn every `warnEvery` hours.
// serverId가 있으면 백엔드처럼 그 서버의 앱만 센다(Docker 서비스는 빠진다).
// 서버로 좁힌 요약은 백엔드처럼 그 서버의 Docker Collector 컨테이너 로그도 담는다(withDocker). 패턴은 직접 연결 앱만이다.
function mockLogScopes(scenario: MockScenario, serverId = '', withDocker = false) {
  const dockerHere = new Set(scenarioAgents(scenario).filter(agent => agent.serverId === serverId).map(agent => agent.id));
  return [
    ...scenarioServices(scenario).filter(service => !serverId || (withDocker && dockerHere.has(service.agentId))).map(service => ({
      agentId: service.agentId, serviceName: service.name,
      data: telemetryOf(`${service.agentId}/${service.key}`),
    })),
    ...scenarioObservedServices(scenario).filter(service => service.signals.includes('logs') && (!serverId || service.serverId === serverId)).map(service => ({
      serviceId: service.id, serviceName: service.name, data: telemetryOf(service.id),
    })),
  ];
}

function mockLogSummary(scenario: MockScenario, serverId: string, [from, to]: [number, number]): LogServiceSummary[] {
  const step = stepOf([from, to], 25);
  return mockLogScopes(scenario, serverId, true).map(({ data, ...scope }) => {
    const rows = data?.logs ?? [];
    const recent = rows.filter(log => Date.parse(log.createdAt) >= from && Date.parse(log.createdAt) <= to);
    const buckets = new Map<string, LogServiceSummary['buckets'][number]>();
    for (const log of recent) {
      const time = new Date(Math.floor(Date.parse(log.createdAt) / step) * step).toISOString();
      const bucket = buckets.get(time) ?? { time, error: 0, warn: 0, info: 0, debug: 0, trace: 0 };
      bucket[log.level] += 1;
      buckets.set(time, bucket);
    }
    return {
      ...scope,
      error: recent.filter(log => log.level === 'error').length,
      warn: recent.filter(log => log.level === 'warn').length,
      errorLastHour: recent.filter(log => log.level === 'error' && Date.parse(log.createdAt) >= Date.now() - 3_600_000).length,
      latest: recent.find(log => log.level === 'error') ?? recent.find(log => log.level === 'warn'),
      lastReceivedAt: rows[0]?.createdAt,
      buckets: [...buckets.values()].sort((a, b) => a.time.localeCompare(b.time)),
    };
  });
}

function mockLogPatterns(scenario: MockScenario, agentId: string, serverId: string, [from, to]: [number, number]): LogPattern[] {
  return mockLogScopes(scenario, serverId).filter(scope => ('agentId' in scope ? scope.agentId : '') === agentId)
    .flatMap(({ data, ...scope }) => countPatterns((data?.logs ?? []).filter(log => Date.parse(log.createdAt) >= from && Date.parse(log.createdAt) <= to), scope))
    .sort(byPattern);
}

const byPattern = (a: LogPattern, b: LogPattern) => Number(b.level === 'error') - Number(a.level === 'error') || b.count - a.count;
function countPatterns(logs: LogEntry[], scope: Pick<LogPattern, 'serviceId' | 'agentId' | 'serviceName'>): LogPattern[] {
  const groups = new Map<string, LogPattern>();
  for (const log of logs) {
    if (log.level !== 'error' && log.level !== 'warn') continue;
    const fingerprint = mockFingerprint(log);
    const existing = groups.get(fingerprint);
    if (existing) { existing.count += 1; existing.firstSeen = log.createdAt; }
    else groups.set(fingerprint, { ...scope, fingerprint, level: log.level, message: log.message, count: 1, firstSeen: log.createdAt, lastSeen: log.createdAt });
  }
  return [...groups.values()];
}

/** 앱, 컨테이너, 서버의 로그(목록·발생량·자주 발생한 오류·경고). 서버는 그 앱과 컨테이너의 로그를 합친 것이다. */
function mockTrafficLogs(scenario: MockScenario, endpoint: string, part: string) {
  const server = endpoint.match(/^\/servers\/([^/]+)\//)?.[1];
  const scopes = server ? mockLogScopes(scenario, server, true) : [{ serviceName: '', data: endpointTelemetry(endpoint) }];
  // 데모의 패턴 키에는 대상이 없다. 백엔드처럼 대상마다 다른 패턴이 되도록 거르기 전에 붙인다.
  const owned = scopes.map(({ data, ...scope }) => ({ scope, logs: (data?.logs ?? []).map(log => server ? { ...log, ...scope, serviceId: 'serviceId' in scope ? scope.serviceId : '' } : log) }));
  const logs = owned.flatMap(item => item.logs);
  if (part === 'logs') return pageMockRows(filterMockLogs(logs, endpoint).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), endpoint);
  if (part === 'log-patterns') {
    const patterns = owned.flatMap(({ scope, logs }) => countPatterns(filterMockLogs(logs, endpoint), scope)).sort(byPattern);
    return { patterns: patterns.slice(0, 50), total: patterns.length };
  }
  const volume = mockLogHistogram(endpoint, logs);
  return !server || Array.isArray(volume) ? volume : { ...volume, targets: owned.flatMap(({ scope, logs }) => {
    const rows = filterMockLogs(logs, endpoint), count = (level: string) => rows.filter(log => log.level === level).length;
    const perBucket = (level: string) => volume.buckets.map(({ time }) => rows.filter(log => log.level === level
      && Math.floor(Date.parse(log.createdAt) / volume.stepSeconds / 1000) * volume.stepSeconds * 1000 === Date.parse(time)).length);
    return rows.length ? [{ ...scope, count: rows.length, error: count('error'), warn: count('warn'), errors: perBucket('error'), warns: perBucket('warn') }] : [];
  }) };
}

const mockAppSettings: AppSettings = {
  alerts: { consecutiveFailures: 3, ackNotify: true, followingRules: 0 },
  retention: { metrics: '30d', logs: '3d', apiRequestsDays: 14, spansDays: 7, otelMetricsDays: 7, systemMetrics: '7d', auditDays: 90, nextCleanupAt: '' },
  system: { collectInterval: 30, runningCollectInterval: 30 },
};

/** 연속 실패 설정과 같은 횟수를 쓰는 장애 규칙(서버의 followsFailureCount와 같은 조건). */
const followsFailureCount = (rule: AlertRule) => rule.type === 'service' && rule.metric === 'http_status' && Math.max(rule.duration, 1) === mockAppSettings.alerts.consecutiveFailures
  && mockUptimeMonitors.find(({ id }) => id === rule.serviceId)?.type !== 'push';

function mockSettings(): AppSettings {
  mockAppSettings.alerts.followingRules = mockAlertRules.filter(followsFailureCount).length;
  mockAppSettings.retention.nextCleanupAt = new Date(new Date().setHours(24, 0, 0, 0)).toISOString();
  return mockAppSettings;
}

const mockLatencyHistory = (base: number, swing: number) =>
  Array.from({ length: 24 }, (_, index) => Math.round(base + swing * noise(nowAgent - index * 1_800_000, base)));

const mockUptimeMonitors: UptimeMonitor[] = [
  {
    id: 'uptime_mock_store', name: 'Storefront', serverId: 'server_mock_edge_host_01', type: 'http', isActive: true,
    url: 'https://store.example.com/health', method: 'GET', expectedStatus: 200,
    timeout: 5000, interval: 30, status: 'healthy', responseTime: 128,
    uptime: 99.98, latencyHistory: mockLatencyHistory(128, 24), certExpiresAt: new Date(nowAgent + 83 * 86_400_000).toISOString(), lastCheckAt: new Date(nowAgent - 18_000).toISOString(),
  },
  // 서버의 업타임 탭은 직접 등록한 모니터만 보여 준다(ADR 0011). 데모 목록이 비어 보이지 않게 둘을 더 둔다.
  {
    id: 'uptime_mock_checkout', name: 'Checkout API', serverId: 'server_mock_edge_host_01', type: 'http', isActive: true,
    url: 'https://checkout.example.com/healthz', method: 'GET', expectedStatus: 200,
    timeout: 5000, interval: 30, status: 'healthy', responseTime: 214,
    uptime: 99.91, latencyHistory: mockLatencyHistory(214, 40), certExpiresAt: new Date(nowAgent + 9 * 86_400_000).toISOString(), lastCheckAt: new Date(nowAgent - 9_000).toISOString(),
  },
  {
    id: 'uptime_mock_smtp', name: 'Mail relay', serverId: 'server_mock_mail_relay', type: 'tcp', isActive: true,
    url: 'smtp.example.com', port: 587, method: 'GET', expectedStatus: 200,
    timeout: 3000, interval: 60, status: 'healthy', responseTime: 41,
    uptime: 100, latencyHistory: mockLatencyHistory(41, 6), lastCheckAt: new Date(nowAgent - 32_000).toISOString(),
  },
  {
    id: 'uptime_mock_redis', name: 'Redis TCP', serverId: 'server_mock_staging_host_01', type: 'tcp', isActive: false,
    url: 'cache.example.com', port: 6379, method: 'GET', expectedStatus: 200,
    timeout: 3000, interval: 60, status: 'unknown',
  },
  // 하트비트: 매일 밤 백업 작업이 끝나면 신호를 보낸다. 마지막 신호는 5시간 전이다.
  {
    id: 'uptime_mock_backup', name: 'Nightly backup', serverId: 'server_mock_batch_host_01', type: 'push', isActive: true,
    url: '', method: 'GET', expectedStatus: 200, timeout: 5000, interval: 86_400, gracePeriod: 1800,
    pushToken: 'dEmO-nIgHtLy-bAcKuP-0001', lastPushAt: new Date(nowAgent - 5 * 3_600_000).toISOString(), pushDueAt: new Date(nowAgent - 5 * 3_600_000 + (86_400 + 1800) * 1000).toISOString(), status: 'healthy',
  },
  ...additionalMonitors,
];

// 실패 문구는 실제 체커(PR #242)와 같은 꼴이다. 원인+힌트는 errorMessage, 원문은 상세 툴팁용 errorDetail.
// 장애 제목(incident message)에는 문구만 들어간다.
const timeoutMessage = (monitor: Pick<UptimeMonitor, 'timeout'>) => `시간 초과: ${monitor.timeout}ms 안에 응답이 없습니다`;
const timeoutFailure = (monitor: UptimeMonitor): Pick<UptimeMonitorMetric, 'errorMessage' | 'errorDetail'> => ({
  errorMessage: timeoutMessage(monitor),
  errorDetail: monitor.type === 'http'
    ? `Get "${monitor.url}": context deadline exceeded (Client.Timeout exceeded while awaiting headers)`
    : `dial tcp ${monitor.url}:${monitor.port}: i/o timeout`,
});

// One day at the configured cadence: jitter, a short slowdown, a spike,
// an eight-minute outage, and a separate ten-minute collection gap.
function demoMonitorMetrics(monitor: UptimeMonitor, seed = 0, [from, to]: [number, number] = [nowAgent - 86_400_000, nowAgent]): UptimeMonitorMetric[] {
  if (!monitor.isActive) return [];
  if (monitor.type === 'push') return monitor.lastPushAt ? [{ id: 30_000 + seed, serviceId: monitor.id, status: 'success', responseTime: 0, errorMessage: 'backup 2.3GB', checkedAt: monitor.lastPushAt }] : [];
  const step = monitor.interval * 1000;
  const store = monitor.id === 'uptime_mock_store';
  const newest = Math.max(0, Math.ceil((nowAgent - to) / step));
  return Array.from({ length: Math.max(0, Math.ceil((nowAgent - from) / step) - newest) }, (_, i): UptimeMonitorMetric | null => {
    const index = newest + i;
    const minutes = index * step / 60_000;
    if (store && minutes >= 205 && minutes < 215) return null;
    const failed = ((store || monitor.id === 'uptime_mock_payments') && minutes >= 120 && minutes < 128) || (store && index === 90);
    const base = monitor.responseTime ?? 50;
    const t = nowAgent - index * step;
    const jitter = base * (0.12 * wander(t, seed) + 0.08 * noise(t, seed, 5_000) + 0.35 * spike(t, seed));
    const slowdown = store && minutes >= 40 && minutes < 60 ? 80 + index % 19 : 0;
    const burst = store && minutes >= 90 && minutes < 94 ? 320 + index % 71 : 0;
    return {
      id: 10_000 + seed * 10_000 + index, serviceId: monitor.id,
      status: failed ? 'failure' : 'success', responseTime: failed ? monitor.timeout : Math.max(0, Math.round(base + jitter + slowdown + burst)),
      statusCode: monitor.type === 'http' && !failed ? 200 : undefined,
      ...(failed ? timeoutFailure(monitor) : {}),
      checkedAt: new Date(t).toISOString(),
    };
  }).filter((metric): metric is UptimeMonitorMetric => metric !== null);
}

const mockUptimeMetrics = demoMonitorMetrics(mockUptimeMonitors[0]);

// 실제 API(repository_metric.go checkP95)처럼 성공한 체크 20회 이상에서만 nearest-rank p95를 낸다.
const checkP95 = (values: number[]) => {
  if (values.length < 20) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(values.length * 0.95) - 1];
};

// 응답 시간 버킷 — 실제 API처럼 성공한 체크만 평균하고, p95는 원시 체크에서 낸다.
function mockResponseHistory(window: [number, number], metrics = mockUptimeMetrics): ResponseHistory {
  const bucketMs = Math.max(stepOf(window, 90), 60_000);
  const buckets = new Map<number, ServiceHistoryPoint & { sum: number; ok: number[] }>();
  for (const metric of [...metrics].reverse()) {
    const at = new Date(metric.checkedAt).getTime();
    if (at < window[0] || at > window[1]) continue;
    const t = at - (at % bucketMs);
    const bucket = buckets.get(t) ?? { time: new Date(t).toISOString(), latencyMs: 0, uptimePct: 0, total: 0, sum: 0, ok: [] };
    bucket.total += 1;
    if (metric.status === 'success') { bucket.ok.push(metric.responseTime); bucket.sum += metric.responseTime; }
    buckets.set(t, bucket);
  }
  const points = [...buckets.values()].map(({ sum, ok, ...point }) => ({ ...point, latencyMs: ok.length ? sum / ok.length : 0,
    uptimePct: (ok.length / point.total) * 100, p95Ms: checkP95(ok) }));
  return { points, stepSeconds: bucketMs / 1000, p95Ms: checkP95([...buckets.values()].flatMap((bucket) => bucket.ok)) };
}

// 8분간의 연속 실패. 수집 공백은 장애 이력으로 만들지 않는다.
const mockUptimeIncidents: TimelineIncident[] = [{
  id: 1002, source: 'uptime', targetName: 'Storefront', targetPath: '/servers/server_mock_edge_host_01/monitors/uptime_mock_store',
  startedAt: new Date(nowAgent - 128 * 60_000).toISOString(), endedAt: new Date(nowAgent - 120 * 60_000).toISOString(),
  durationSec: 480, active: false, message: timeoutMessage(mockUptimeMonitors[0]),
}];

// 장애로 이어지지 않은 실패 — 연속 실패 기준에 못 미쳐 장애 이력에는 없던 신호다.
const mockUptimeFailures: UptimeMonitorMetric[] = [
  { id: 20_001, serviceId: 'uptime_mock_store', status: 'failure', responseTime: 5000, ...timeoutFailure(mockUptimeMonitors[0]), checkedAt: new Date(nowAgent - 45 * 60_000).toISOString() },
  { id: 20_002, serviceId: 'uptime_mock_store', status: 'failure', responseTime: 3, errorMessage: '연결이 거부되었습니다. 포트가 열려 있고 서비스가 실행 중인지 확인하세요', errorDetail: 'Get "https://store.example.com/health": dial tcp 203.0.113.10:443: connect: connection refused', checkedAt: new Date(nowAgent - 37 * 86_400_000).toISOString() },
];

// 기간 업타임은 날마다의 값을 평균한 것이다. 막대와 숫자가 어긋나지 않게 고정값을 두지 않는다.
const historyOf = (days: UptimeMonitorHistory['days']): UptimeMonitorHistory =>
  ({ percentage: days.length ? days.reduce((sum, day) => sum + (day.uptime ?? 100), 0) / days.length : 100, days });

// 백엔드의 하루는 한국 시각이고 90일 띠의 칸은 브라우저의 날짜다. 데모는 어디서 열어도 오늘 칸이 차도록 브라우저의 날짜를 쓴다.
const localDate = (at: number) => new Date(at).toLocaleDateString('sv-SE');

// 오늘 막대는 오늘 체크(mockUptimeMetrics)에서 나온다.
const mockStoreToday = summarizeChecks('uptime_mock_store', mockUptimeMetrics);
const mockUptimeHistory = historyOf(Array.from({ length: 90 }, (_, index) => {
  const date = localDate(nowAgent - index * 86_400_000);
  const uptime = index === 0 ? mockStoreToday.uptime : index === 12 ? 96.4 : index === 37 ? 99.2 : 100;
  return { date, uptime, status: uptime === 100 ? 'up' as const : uptime >= 50 ? 'partial' as const : 'down' as const };
}));

// 30일 요약 = 오늘 체크 + 지난 29일 막대를 오늘과 같은 체크 수로 환산한 값. 24시간·30일·90일 수치가 한 이력에서 나온다.
function monthSummary(today: UptimeMonitorSummary, history: UptimeMonitorHistory): UptimeMonitorSummary {
  const past = history.days.slice(1, 30);
  const totalChecks = today.totalChecks * (1 + past.length);
  const failedChecks = today.failedChecks + past.reduce((sum, day) => sum + Math.round((100 - (day.uptime ?? 100)) / 100 * today.totalChecks), 0);
  return { ...today, totalChecks, failedChecks, successfulChecks: totalChecks - failedChecks, uptime: (totalChecks - failedChecks) / totalChecks * 100 };
}

const mockUptimeSummary = monthSummary(mockStoreToday, mockUptimeHistory);

// 구성 표는 mocks/SCENARIOS.md에 있다.
const mockServers: Server[] = ([
  ['edge_host_01', 'edge-host-01', '주문 처리 호스트'],
  ['db_primary_01', 'db-primary-01'],
  ['payments_api', 'payments-api'],
  ['inventory_api', 'inventory-api'],
  ['public_status', 'Public status', '고객 공지 사이트'],
  ['batch_host_01', 'batch-host-01'],
  ['mail_relay', 'Mail relay'],
  ['staging_host_01', 'staging-host-01'],
  ['staging_empty', 'staging-empty'],
] as const).map(([id, name, description]) => ({
  id: `server_mock_${id}`, name, description,
  createdAt: new Date(nowAgent - 7 * 86_400_000).toISOString(), updatedAt: new Date(nowAgent - 86_400_000).toISOString(),
}));

// attention 시나리오에서 장애 중인 업타임 모니터. normal 시나리오에서는 정상이다.
// 장애는 고정된 한 시각에 시작한다. 지속 시간이 늘어나고 그 뒤의 체크는 모두 실패다.
const outageMonitorId = 'uptime_mock_checkout';
const outageStart = nowAgent - 6 * 60_000;
const outageApplies = (monitorId: string, scenario: MockScenario) => monitorId === outageMonitorId && scenario !== 'normal';
// 데모의 진행 중 장애는 하나라 확인 상태도 하나다. 새로 고치면 처음(확인 안 됨)으로 돌아간다.
const outageIncidentId = 1001;
let outageAck: Acknowledgement | undefined;
const outageRepeat = (): RepeatState => ({ intervalSec: 600, sent: 0, max: 6, stopped: outageAck ? 'acked' : undefined });
const outageIncident = (monitor: Pick<UptimeMonitor, 'name' | 'serverId' | 'id' | 'timeout'>): TimelineIncident => ({
  id: outageIncidentId, ack: outageAck, repeat: outageRepeat(),
  source: 'uptime', targetName: monitor.name, targetPath: `/servers/${monitor.serverId}/monitors/${monitor.id}`,
  startedAt: new Date(outageStart).toISOString(), durationSec: Math.round((Date.now() - outageStart) / 1000), active: true, message: timeoutMessage(monitor),
});

function summarizeChecks(serviceId: string, metrics: UptimeMonitorMetric[]): UptimeMonitorSummary {
  const values = metrics.filter(row => row.status === 'success').map(row => row.responseTime);
  return { serviceId, totalChecks: metrics.length, successfulChecks: values.length, failedChecks: metrics.length - values.length, uptime: metrics.length ? values.length / metrics.length * 100 : 0, avgResponseTime: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0, minResponseTime: values.length ? Math.min(...values) : 0, maxResponseTime: metrics.length ? Math.max(...metrics.map(row => row.responseTime)) : 0 };
}

const serverNameKey = (name: string) => name.trim().toLowerCase();
const findServer = (id?: string) => mockServers.find(server => server.id === id);
const serverHasInfrastructure = (serverId: string) => mockInfrastructureResources.some(resource => resource.serverId === serverId);
// 서버 이름은 전체에서 하나다(대소문자, 앞뒤 공백 무시). 백엔드와 같다.
const sameServerName = (server: { name: string }, name: string) => serverNameKey(server.name) === serverNameKey(name);

// 화면이 받은 객체를 고쳐도 목록이 바뀌지 않게 사본을 돌려준다.
const snapshot = <T,>(target: T): T => ({ ...target });

function serverNotFound(): never {
  throw new ApiError('server not found', 'NOT_FOUND', 404);
}

function serverHasInfrastructureError(): never {
  throw new ApiError('server already has an infrastructure resource', 'SERVER_HAS_INFRASTRUCTURE', 409);
}

// 같은 호스트 합치기(ADR 0012)로 다른 서버에 들어간 Docker Collector의 서버. 없으면 Docker 서버의 ID가 Collector의 ID다(migrateV59).
// 처음부터 다른 서버에 합쳐 둔 Docker Collector(agent_demo_05 → db-primary-01, 혼합 서버 데모).
const mockAgentServer = new Map<string, string>(mockAgents.flatMap(agent => agent.serverId ? [[agent.id, agent.serverId] as [string, string]] : []));
const serverOfAgent = (agentId: string) => mockAgentServer.get(agentId) ?? agentId;
const dockerAgentOfServer = (serverId: string) => mockAgents.find(agent => serverOfAgent(agent.id) === serverId);
// 서버당 인프라를 수집할 Collector는 하나다(백엔드와 같다, ADR 0012).
const collectsHostMetrics = (agent: ConnectedAgent) => !agent.profile?.capabilities.length || agent.profile.capabilities.includes('infrastructure');
const activeOtelOn = (serverId: string) => mockInfrastructureResources.filter(row => row.serverId === serverId && row.isActive);
// 서버의 업타임 주소 정책(checker/ssrf.go)을 데모에서도 보여 준다. 데모 서버는 내부 주소를 허용하지 않는다.
function guardMockUptimeTarget(input: Partial<UptimeMonitorInput>) {
  let host = String(input.host ?? '');
  try { if (input.url) host = new URL(input.url).hostname; } catch { /* 형식 오류는 폼이 먼저 잡는다 */ }
  if (/^(169\.254\.|\[?fe80:|\[?fd00:ec2::254)/i.test(host)) throw new ApiError(`${host} is a link-local or cloud metadata address and is always blocked`, 'METADATA_TARGET_BLOCKED', 400);
  if (/^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i.test(host)) throw new ApiError(`${host} is a private address (set EVERYUP_ALLOW_PRIVATE_NETWORKS=true to allow)`, 'PRIVATE_TARGET_BLOCKED', 400);
  // 점이 없는 이름(db01)은 데모 서버가 찾지 못한다.
  if (/^[a-z][\w-]*$/i.test(host)) throw new ApiError(`failed to resolve hostname '${host}': no such host`, 'TARGET_NOT_FOUND', 400);
}

const infrastructureSourceRequired = (): never => { throw new ApiError('choose the infrastructure source: docker or otel', 'INFRASTRUCTURE_SOURCE_REQUIRED', 409); };
const withoutHostMetrics = (agent: ConnectedAgent): AgentProfile => ({ kind: 'custom', capabilities: (agent.profile?.capabilities.length ? agent.profile.capabilities : ['uptime', 'logs', 'infrastructure', 'api', 'metrics'] as AgentCollectionCapability[]).filter(item => item !== 'infrastructure') });
// `아님`으로 답한 같은 호스트 쌍(ADR 0012).
const mockSameHostDismissals: { dockerServerId: string; serverId: string }[] = [];

function writeServer(input: Partial<ServerInput>, id?: string): Server {
  const name = String(input.name ?? '').trim();
  if (!name || name.length > 200) throw new ApiError('name is required and must be at most 200 characters', 'VALIDATION_ERROR', 400);
  // Docker 서버(같은 ID의 Docker Collector)의 이름도 겹칠 수 없다.
  const dockerNames = mockAgents.filter(agent => serverOfAgent(agent.id) === agent.id && agent.id !== id);
  if ([...mockServers.filter(server => server.id !== id), ...dockerNames].some(server => sameServerName(server, name))) {
    throw new ApiError('server name already exists', 'SERVER_NAME_TAKEN', 409);
  }
  const now = new Date().toISOString();
  const fields = { name, description: input.description?.trim() || undefined, updatedAt: now };
  const existing = findServer(id);
  if (existing) return Object.assign(existing, fields);
  if (id) serverNotFound();
  const server: Server = { id: mockId('server_mock'), ...fields, createdAt: now };
  mockServers.push(server);
  return server;
}

// 대상이 들어갈 서버가 있는지, 인프라 리소스라면 그 서버에 이미 인프라 리소스가 없는지 확인한다.
function checkTargetServer(serverId: string, infrastructure: boolean) {
  // Docker 서버도 서버다(ADR 0012).
  if (!findServer(serverId) && !dockerAgentOfServer(serverId)) throw new ApiError('server not found', 'VALIDATION_ERROR', 400);
  if (infrastructure && serverHasInfrastructure(serverId)) serverHasInfrastructureError();
}

// 설계 5.4: serverId가 없으면 이름이 같은 서버에 넣고, 없으면 대상의 이름으로 서버를 만든다.
// 인프라 리소스가 이미 있는 서버는 고르지 않고 ` (2)`, ` (3)`을 붙인 새 서버를 만든다.
function resolveTargetServer(serverId: string | undefined, name: string, infrastructure: boolean): string {
  if (serverId) {
    checkTargetServer(serverId, infrastructure);
    return serverId;
  }
  const match = mockServers.find(server => sameServerName(server, name));
  if (match && !(infrastructure && serverHasInfrastructure(match.id))) return match.id;
  let candidate = name.trim();
  for (let n = 2; mockServers.some(server => sameServerName(server, candidate)); n += 1) candidate = `${name.trim()} (${n})`;
  return writeServer({ name: candidate }).id;
}

// 백엔드가 받는 본문. 화면의 타입은 serverId를 강제하지만, 백엔드는 serverId 없이 이름으로 서버를 찾는 요청도 받는다.
type WireInput<T extends { serverId: string }> = Omit<T, 'serverId'> & { serverId?: string };

// 대상 수정: serverId가 있으면 그 서버로 옮긴다. 없으면 소속 서버를 그대로 둔다.
/** 한 서버에 같은 이름의 앱은 하나다(앞뒤 공백과 대소문자는 무시한다). 백엔드의 409 APP_NAME_TAKEN과 같다. */
function checkAppName(name: string, serverId: string | undefined, self?: string) {
  if (mockObservedServices.some(app => app.id !== self && app.serverId === serverId && app.name.trim().toLowerCase() === name.trim().toLowerCase())) {
    throw new ApiError('app name already exists', 'APP_NAME_TAKEN', 409);
  }
}

function updateTargetServer(target: { serverId?: string }, input: { serverId?: string }, infrastructure: boolean) {
  if (!input.serverId) return;
  if (input.serverId !== target.serverId) checkTargetServer(input.serverId, infrastructure);
  target.serverId = input.serverId;
}

const mockObservedServices: ObservedService[] = [
  {
    id: 'observed_mock_checkout',
    name: 'checkout-api',
    serverId: 'server_mock_edge_host_01',
    signals: ['logs', 'traces'],
    logLevelFilter: ['error', 'warn', 'info'],
    isActive: true,
    apiKeyMasked: 'evup_****9f2a',
    lastSeenAt: new Date(nowAgent - 25_000).toISOString(),
    createdAt: new Date(nowAgent - 3 * 86_400_000).toISOString(),
    updatedAt: new Date(nowAgent - 25_000).toISOString(),
  },
  {
    id: 'observed_mock_catalog',
    name: 'catalog-worker',
    serverId: 'server_mock_db_primary_01',
    signals: ['metrics'],
    isActive: true,
    apiKeyMasked: 'evup_****c8d1',
    lastSeenAt: new Date(nowAgent - 40_000).toISOString(),
    createdAt: new Date(nowAgent - 2 * 86_400_000).toISOString(),
    updatedAt: new Date(nowAgent - 40_000).toISOString(),
  },
  {
    id: 'observed_mock_payments',
    name: 'payments-api',
    serverId: 'server_mock_payments_api',
    signals: ['traces', 'logs'],
    isActive: true,
    apiKeyMasked: 'evup_****a741',
    lastSeenAt: new Date(nowAgent - 15_000).toISOString(),
    createdAt: new Date(nowAgent - 5 * 86_400_000).toISOString(),
    updatedAt: new Date(nowAgent - 15_000).toISOString(),
  },
  ...additionalObservedServices,
];

const mockDirectLogFilters = new Map<string, string[]>([
  ...mockObservedServices.filter(service => service.signals.includes('logs'))
    .map((service): [string, string[]] => [service.id, service.logLevelFilter ?? ['error', 'warn', 'info']]),
]);

const mockDirectApiExclusions = new Map<string, string[]>([
  ['observed_mock_checkout', ['/health*']],
  ['observed_mock_payments', ['/health*', '/metrics*']],
]);

const mockInfrastructureResources: InfrastructureResource[] = [
  {
    id: 'infra_mock_edge_01',
    name: 'edge-host-01',
    serverId: 'server_mock_edge_host_01',
    adapter: 'otel-collector',
    isActive: true,
    apiKeyMasked: 'evup_****4e91',
    lastSeenAt: new Date(nowAgent - 18_000).toISOString(),
    cpuUsage: 67.4,
    memoryUsage: 72.8,
    diskUsage: 41.2,
    createdAt: new Date(nowAgent - 4 * 86_400_000).toISOString(),
    updatedAt: new Date(nowAgent - 18_000).toISOString(),
  },
  ...additionalInfrastructure,
];

/** 같은 로그 `count`건. 한 줄로 묶이도록(repeatLogs) 다음 1초 안에 간격을 조금씩 달리해 놓는다. */
function repeatSeed(log: LogEntry, count: number): LogEntry[] {
  const second = Math.ceil(Date.parse(log.createdAt) / 1000) * 1000;
  return Array.from({ length: count }, (_, i) => ({
    ...log, id: log.id * 1000 + i,
    createdAt: count === 1 ? log.createdAt : new Date(second + 60 + Math.floor((i + (i % 3) * 0.2) * 880 / count)).toISOString(),
  }));
}

// 앱·컨테이너의 2주 데이터는 처음 물을 때 만든다. `withIncident`가 아니면(normal 시나리오) 진행 중 장애(orders-api의 inventory.internal 지연,
// 지금 기준을 넘는 메트릭, 멈춘 메트릭)가 없다.
const telemetryBuilders = new Map<string, (withIncident: boolean) => DemoTelemetry>();
const telemetryBuilt = new Map<string, DemoTelemetry>();
function telemetryOf(key: string): DemoTelemetry | undefined {
  const withIncident = getDemoScenario() !== 'normal', id = `${key}:${withIncident}`;
  const build = telemetryBuilders.get(key);
  if (build && !telemetryBuilt.has(id)) telemetryBuilt.set(id, build(withIncident));
  return telemetryBuilt.get(id);
}
/** Storefront와 Payment endpoint가 응답하지 않던 8분(지난 장애). 그 서버의 앱도 함께 실패한다. */
const pastOutage: [number, number] = [nowAgent - 128 * 60_000, nowAgent - 120 * 60_000];
mockAgentServicesFlat.forEach((service, index) => {
  const api = service.agentId === 'agent_demo_01' && service.key === 'shop:api';
  const worker = service.agentId === 'agent_demo_01' && service.key === 'shop:payment-worker';
  telemetryBuilders.set(`${service.agentId}/${service.key}`, (withIncident) => createServiceTelemetry(
    service.key, service.name, index, service.agentId,
    // 같은 오류가 여러 번 있어도 트레이스로 이어지는 로그는 그 요청의 한 건이다.
    (api ? mockAgentServiceLogs.filter(log => log.id !== 104) : worker ? [mockAgentServiceLogs[3]] : []).flatMap(log =>
      repeatSeed(log, log.id === 101 ? 5 : log.id === 102 ? 8 : log.id === 104 ? 24 : 1).map((row, i, all) => ({ ...row, ...(i < all.length - 1 && { traceId: undefined }) }))),
    api ? mockAgentServiceRequests.filter(request => request.id !== 203) : worker ? mockAgentServiceRequests.filter(request => request.id === 203) : [],
    api ? [mockTraceDetails[mockTraceIds.apiGatewayAuth], mockTraceDetails[consumerTraceId]] : worker ? [mockTraceDetails[mockTraceIds.paymentWebhook]] : [],
    withIncident,
    { host: service.agentName, outages: mockAgentIncidents.flatMap(row => row.endedAt && row.agentId === service.agentId && row.key === service.key ? [[Date.parse(row.startedAt), Date.parse(row.endedAt)]] : []) },
  ));
});
mockObservedServices.forEach((service, index) => {
  // Keep the recognizable checkout error while giving every direct service its own data.
  const seeds = service.id === 'observed_mock_checkout'
    ? allMockLogs.filter(log => log.serviceId === '1').flatMap(log => repeatSeed(log, log.id === 1 ? 3 : 1).map(row => ({ ...row, traceId: undefined, spanId: undefined })))
    : [];
  telemetryBuilders.set(service.id, (withIncident) => createServiceTelemetry(service.id, service.name, index + 20, undefined, seeds, [], [], withIncident, {
    host: findServer(service.serverId)?.name, outages: ['observed_mock_checkout', 'observed_mock_payments'].includes(service.id) ? [pastOutage] : [],
  }));
});

function demoMetricQuery(endpoint: string) {
  const query = new URLSearchParams(endpoint.split('?')[1]);
  return mockMetricQuery(evenly(endpointTelemetry(endpoint)?.metricPoints[query.get('name') ?? ''] ?? [], query), query);
}
function endpointTelemetry(endpoint: string): DemoTelemetry | undefined {
  const direct = endpoint.match(/^\/observed-services\/([^/?]+)/);
  const docker = endpoint.match(/^\/agents\/([^/]+)\/services\/([^/?]+)/);
  const key = direct ? direct[1] : docker ? `${docker[1]}/${decodeURIComponent(docker[2])}` : undefined;
  return key === undefined ? undefined : telemetryOf(key);
}

/** 서버의 요청은 그 앱(트레이스를 연결한 것)과 컨테이너의 요청을 합친 것이고, 누구의 것인지 적혀 있다. */
function serverRequests(serverId: string): ApiRequest[] {
  const scenario = getDemoScenario();
  const agents = new Set(scenarioAgents(scenario).filter(agent => agent.serverId === serverId).map(agent => agent.id));
  return [
    ...scenarioObservedServices(scenario).filter(app => app.serverId === serverId && app.signals.includes('traces'))
      .flatMap(app => (telemetryOf(app.id)?.requests ?? []).map(row => ({ ...row, serviceId: app.id, agentId: undefined, serviceName: app.name }))),
    ...scenarioServices(scenario).filter(service => agents.has(service.agentId))
      .flatMap(service => (telemetryOf(`${service.agentId}/${service.key}`)?.requests ?? []).map(row => ({ ...row, serviceId: '', agentId: service.agentId, serviceName: service.name }))),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** 서버를 물었을 때만 줄마다 대상을 붙인다(백엔드와 같다). */
const mockOwner = (endpoint: string, row: ApiRequest): TrafficOwner => !endpoint.startsWith('/servers/') ? {}
  : row.serviceId ? { serviceId: row.serviceId } : { agentId: row.agentId, serviceName: row.serviceName };
const mockOwnerKey = (endpoint: string, row: ApiRequest) => Object.values(mockOwner(endpoint, row)).join('/');

function endpointRequests(endpoint: string): ApiRequest[] {
  const server = endpoint.match(/^\/servers\/([^/]+)\//)?.[1];
  if (server) return filterMockRequests(serverRequests(server), endpoint);
  const scoped = endpointTelemetry(endpoint);
  if (scoped) return filterMockRequests(scoped.requests, endpoint);
  if (endpoint.includes('/services/')) return [];
  const agent = endpoint.match(/^\/agents\/([^/]+)\//)?.[1];
  return filterMockRequests(mockAgentServicesFlat.filter(service => service.agentId === agent)
    .flatMap(service => telemetryOf(`${agent}/${service.key}`)?.requests ?? []), endpoint);
}

function groupRows(rows: ApiRequest[], key: (row: ApiRequest) => string) {
  const groups = new Map<string, ApiRequest[]>();
  rows.forEach(row => { const group = groups.get(key(row)); if (group) group.push(row); else groups.set(key(row), [row]); });
  return groups;
}

// 추이를 세는 창(seriesFrom~seriesTo)의 요청. 없으면 from~to와 같다.
function seriesRequests(endpoint: string): ApiRequest[] {
  const [path, search] = endpoint.split('?');
  const query = new URLSearchParams(search);
  const from = query.get('seriesFrom');
  if (!from) return endpointRequests(endpoint);
  query.set('from', from);
  query.set('to', query.get('seriesTo') ?? '');
  return endpointRequests(`${path}?${query}`);
}

function mockRequestStatusSummary(endpoint: string) {
  const rows = endpointRequests(endpoint);
  const errors = rows.filter(row => row.statusCode >= 500);
  return {
    count2xx: rows.filter(row => row.statusCode >= 200 && row.statusCode < 300).length,
    count3xx: rows.filter(row => row.statusCode >= 300 && row.statusCode < 400).length,
    count4xx: rows.filter(row => row.statusCode >= 400 && row.statusCode < 500).length,
    count5xx: errors.length, countOther: rows.filter(row => row.statusCode < 200).length,
    ...mockLatency(rows),
  };
}

// Same nearest-rank p95 as the backend; errors = 5xx or OTel ERROR (isError).
function mockLatency(rows: ApiRequest[]) {
  const values = rows.map(row => row.durationMs).filter(value => value > 0).sort((a, b) => a - b);
  const pick = (p: number) => values[Math.max(0, Math.ceil(values.length * p) - 1)] ?? 0;
  return { errorCount: rows.filter(row => row.isError).length, p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), timed: values.length };
}

// Endpoint table: group by method + template, problem first (errors, then p95).
function mockRequestEndpoints(endpoint: string) {
  const key = (row: ApiRequest) => `${mockOwnerKey(endpoint, row)} ${row.method} ${row.pathTemplate || row.path}`;
  const all = endpointRequests(endpoint);
  const trends = groupRows(seriesRequests(endpoint), key);
  // Endpoint마다 구간별 오류·p95(스파크라인). 백엔드처럼 요청이 있던 구간만이다.
  const { width } = mockBuckets(endpoint);
  const series = (rows: ApiRequest[]) => {
    const slots = new Map<number, ApiRequest[]>();
    rows.forEach(row => { const slot = Math.floor(Date.parse(row.createdAt) / width) * width; slots.set(slot, [...(slots.get(slot) ?? []), row]); });
    return { series: [...slots.entries()].sort(([a], [b]) => a - b).map(([time, batch]) => ({ time: new Date(time).toISOString(), count: batch.length, errorCount: batch.filter(row => row.isError).length, p95: mockLatency(batch).p95 })) };
  };
  const endpoints = [...groupRows(all, key)].map(([name, rows]) => ({
    ...mockOwner(endpoint, rows[0]), method: rows[0].method, path: rows[0].pathTemplate || rows[0].path, count: rows.length, ...mockLatency(rows),
    ...series(trends.get(name) ?? []),
  })).sort((a, b) => b.errorCount - a.errorCount || b.p95 - a.p95 || b.count - a.count);
  return { stepSeconds: width / 1000, endpoints: endpoints.slice(0, 200), total: endpoints.length, count: all.length, errorCount: all.filter(row => row.isError).length };
}

// 방금 추가해 아직 수신하지 않은 Collector — 백엔드처럼 info는 NO_DATA, 이력은 빈 배열이다.
const awaitingFirstMetric = (id: string) => mockInfrastructureResources.some(row => row.id === id && !row.lastSeenAt);

// 정상 운영 시나리오는 서버 목록과 개요 모두 문제가 없어야 한다. 사용률 경고(WARNING_PCT 70%)를 넘던 값과,
// 차트의 흔들림(demoSignal의 hostUsage)이 70%에 닿던 값을 낮춘다. 다른 시나리오의 값은 그대로다.
const NORMAL_USAGE: Record<string, Pick<InfrastructureResource, 'cpuUsage' | 'memoryUsage'>> = {
  infra_mock_edge_01: { cpuUsage: 47.6, memoryUsage: 58.4 },
  infra_mock_db_01: { memoryUsage: 61.2 },
  infra_mock_worker_01: { cpuUsage: 46.3 },
  // Docker 호스트도 서버라(ADR 0012) 그 사용률이 서버 목록과 개요의 판정에 들어간다.
  agent_demo_01: { cpuUsage: 47.6, memoryUsage: 58.4 },
  agent_demo_03: { cpuUsage: 46.3 },
};

const withScenarioUsage = <T extends InfrastructureResource>(resource: T, scenario: MockScenario): T =>
  scenario === 'normal' && NORMAL_USAGE[resource.id] ? { ...resource, ...NORMAL_USAGE[resource.id] } : resource;

function mockHostInfo(id: string) {
  if (awaitingFirstMetric(id)) throw new ApiError('No metric data yet for this host.', 'NO_DATA', 503);
  const stored = mockInfrastructureResources.find(row => row.id === id);
  // 목록(scenarioInfrastructureResources)과 같은 값이어야 현재 값과 차트가 어긋나지 않는다.
  const resource = stored && withScenarioUsage(stored, getDemoScenario());
  const agent = mockAgents.find(row => row.id === id);
  const agentUsage = !stored && getDemoScenario() === 'normal' ? NORMAL_USAGE[id] : undefined;
  const index = stored ? mockInfrastructureResources.indexOf(stored) : Math.max(0, mockAgents.findIndex(row => row.id === id));
  const cpu = resource?.cpuUsage ?? agentUsage?.cpuUsage ?? [67.4, 18.5, 76.1, 28.4][index] ?? 25;
  const memory = resource?.memoryUsage ?? agentUsage?.memoryUsage ?? [72.8, 31.8, 62.4, 42.1][index] ?? 40;
  const disk = resource?.diskUsage ?? [41.2, 22.1, 35.7, 28.3][index] ?? 30;
  const totalMemory = index === 1 ? 32 : 16;
  return {
    ...mockSystemInfo, hostname: resource?.name ?? agent?.name ?? mockSystemInfo.hostname,
    ip: `10.42.${resource ? 1 : 2}.${10 + index}`, cpu: { cores: index === 1 ? 16 : 8, usage: cpu },
    memory: { total: totalMemory, used: Number((totalMemory * memory / 100).toFixed(2)), usage: memory },
    disk: { ...mockSystemInfo.disk, used: 500 * disk / 100, usage: disk },
  };
}

function mockHostMetrics(id: string, endpoint: string) {
  const query = new URLSearchParams(endpoint.split('?')[1]);
  const range = query.get('range') ?? '6h';
  if (awaitingFirstMetric(id)) return { range, points: [] };
  const info = mockHostInfo(id);
  const window = queryWindow(query, nowAgent);
  const { step, times, hourly } = sampleTimes(...window);
  const usageAt = hostUsage(info.hostname, { cpu: info.cpu.usage, memory: info.memory.usage, disk: info.disk.usage, netIn: info.network.in ?? 0, netOut: info.network.out ?? 0 }, nowAgent,
    // 진행 중인 `메모리 80% 초과`가 시작한 때에 기준을 넘는다.
    id === 'infra_mock_db_01' && getDemoScenario() !== 'normal' ? { start: dbBreachStart, threshold: 80 } : undefined);
  const filling = id === 'infra_mock_db_01' && getDemoScenario() !== 'normal';
  const diskAt = (t: number) => demoDiskPercent((nowAgent - t) / 3_600_000);
  const timeline = times.map((t) => {
    if (!hourly) return { t, ...usageAt(t) };
    const inside = within(t, step, window[1]).map(usageAt);
    const pick = (key: 'cpu' | 'memUsage' | 'diskUsage' | 'netIn' | 'netOut') => summarize(inside.map((usage) => usage[key]));
    const [cpu, memUsage, diskUsage, netIn, netOut] = [pick('cpu'), pick('memUsage'), pick('diskUsage'), pick('netIn'), pick('netOut')];
    return { t, cpu: cpu.avg, memUsage: memUsage.avg, diskUsage: diskUsage.avg, netIn: netIn.avg, netOut: netOut.avg,
      max: { cpu: cpu.max, memUsage: memUsage.max, diskUsage: diskUsage.max, netIn: netIn.max, netOut: netOut.max } };
  });
  const over = (key: 'cpu' | 'memUsage' | 'diskUsage' | 'netIn' | 'netOut') => ({
    avg: summarize(timeline.map((usage) => usage[key])).avg, max: Math.max(...timeline.map((usage) => 'max' in usage && usage.max ? usage.max[key] : usage[key])),
  });
  return { range, stepSeconds: step / 1000, summary: { cpu: over('cpu'), memUsage: over('memUsage'), diskUsage: over('diskUsage'), netIn: over('netIn'), netOut: over('netOut') }, ...(filling && {
    diskForecasts: [{ mount: DEMO_DISK.mount, percent: DEMO_DISK.percent, bytesPerHour: DEMO_DISK.size * DEMO_DISK.perHour / 100, hoursLeft: (100 - DEMO_DISK.percent) / DEMO_DISK.perHour }],
    ...(query.get('disk') === DEMO_DISK.mount && { disk: { mount: DEMO_DISK.mount, points: times.map(t => ({ timestamp: new Date(t).toISOString(), usage: diskAt(t), ...(hourly && { max: diskAt(Math.min(t + step, window[1])) }) })) } }),
  }), points: timeline.map(({ t, ...usage }, i) => {
    return {
      timestamp: new Date(t).toISOString(), ...usage,
      loadAverage: info.cpu.cores * usage.cpu / 100,
      swapUsed: info.memory.usage > 70 ? 128 * 1024 ** 2 : 0,
      diskMount: '/',
      netErrors: 0,
      netDrops: info.memory.usage > 70 && i % 60 === 0 ? 1 : 0,
    };
  }) };
}

const monitorData = new Map(mockUptimeMonitors.map((monitor, index) => {
  if (monitor.id === 'uptime_mock_store') return [monitor.id, {
    metrics: mockUptimeMetrics, summary: mockUptimeSummary, history: mockUptimeHistory, incidents: mockUptimeIncidents, failures: mockUptimeFailures,
  }] as const;
  const metrics = demoMonitorMetrics(monitor, index);
  const today = summarizeChecks(monitor.id, metrics);
  const history = historyOf(!metrics.length ? [] : Array.from({ length: 90 }, (_, i) => ({ date: localDate(nowAgent - i * 86_400_000), uptime: i === 0 ? today.uptime : 100, status: i === 0 && today.failedChecks ? 'partial' as const : 'up' as const })));
  const summary = monthSummary(today, history);
  const incidents: TimelineIncident[] = today.failedChecks ? [{ id: 1002 + index, source: 'uptime', targetName: monitor.name, targetPath: `/servers/${monitor.serverId}/monitors/${monitor.id}`, startedAt: new Date(nowAgent - 128 * 60_000).toISOString(), endedAt: new Date(nowAgent - 120 * 60_000).toISOString(), durationSec: 480, active: false, message: timeoutMessage(monitor) }] : [];
  return [monitor.id, { metrics, summary, history, incidents, failures: [] as UptimeMonitorMetric[] }] as const;
}));

// 목록·상세의 24시간 업타임과 평균 응답은 그 모니터의 체크에서 나온다. 체크가 바뀌는 시나리오(장애)도 같은 계산을 쓴다.
function monitorStats(checks: UptimeMonitorMetric[]): Pick<UptimeMonitor, 'uptime' | 'responseTime' | 'latencyHistory'> {
  const metrics = checks.filter(row => new Date(row.checkedAt).getTime() >= nowAgent - 86_400_000);
  if (!metrics.length) return {};
  const successful = metrics.filter(row => row.status === 'success');
  return {
    uptime: successful.length / metrics.length * 100,
    responseTime: successful.length ? successful.reduce((sum, row) => sum + row.responseTime, 0) / successful.length : undefined,
    latencyHistory: successful.slice(0, 24).reverse().map(row => row.responseTime),
  };
}

// 하트비트는 응답 시간이 없다(백엔드도 비운다).
mockUptimeMonitors.forEach(monitor => Object.assign(monitor, monitorStats(monitorData.get(monitor.id)?.metrics ?? []),
  monitor.type === 'push' ? { responseTime: undefined, latencyHistory: undefined } : {}));

function scopedTraceList(endpoint: string): TraceSummary[] {
  const data = endpointTelemetry(endpoint);
  const query = new URLSearchParams(endpoint.split('?')[1] ?? '');
  return (data ? telemetryTraces(data) : []).filter(row =>
    (query.get('errorsOnly') !== 'true' || row.errorCount > 0)
    && row.durationMs >= Number(query.get('minDurationMs') ?? 0)
    && (!query.get('from') || row.startTime >= query.get('from')!)
    && (!query.get('to') || row.startTime <= query.get('to')!))
    .sort(query.get('sort') === 'slowest' ? (a, b) => b.durationMs - a.durationMs : (a, b) => b.startTime.localeCompare(a.startTime))
    .slice(0, Number(query.get('limit') ?? 100));
}

// ?? Router ????????????????????????????????????????????????????????????????????

function randomHex(bytes: number): string {
  let s = '';
  for (let i = 0; i < bytes; i++) s += Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
  return s;
}

// 같은 밀리초에 두 번 만들어도 겹치지 않게 순번을 붙인다.
let mockIdSequence = 0;
const mockId = (prefix: string) => `${prefix}_${Date.now()}${(mockIdSequence += 1)}`;

const initialAgentIds = new Set(mockAgents.map(agent => agent.id));
const initialMonitorIds = new Set(mockUptimeMonitors.map(monitor => monitor.id));
const initialObservedIds = new Set(mockObservedServices.map(service => service.id));
const initialInfrastructureIds = new Set(mockInfrastructureResources.map(resource => resource.id));
const initialServerIds = new Set(mockServers.map(server => server.id));

// Preserve the fixture's intended age instead of letting collection silently expire.
function fixtureTime(timestamp: string): string {
  return new Date(Date.parse(timestamp) + Date.now() - nowAgent).toISOString();
}

function serviceChecks(agentId: string, key: string, start: number, end: number, scenario: MockScenario) {
  const shift = Date.now() - nowAgent;
  const failedMs = mockAgentIncidents
    .filter(incident => incident.agentId === agentId && incident.key === key && (scenario !== 'normal' || !incident.active))
    .reduce((sum, incident) => sum + Math.max(0, Math.min(end, incident.endedAt ? Date.parse(incident.endedAt) + shift : end)
      - Math.max(start, Date.parse(incident.startedAt) + shift)), 0);
  const totalChecks = Math.max(1, Math.round((end - start) / 30_000));
  const failedChecks = Math.min(totalChecks, Math.round(failedMs / 30_000));
  return { totalChecks, healthyChecks: totalChecks - failedChecks, uptimePct: (totalChecks - failedChecks) / totalChecks * 100 };
}

function serviceHistory(endpoint: string, scenario: MockScenario): ResponseHistory {
  if (scenario === 'empty') return { points: [] };
  const [, , agentId, , encodedKey] = endpoint.split('/');
  const key = decodeURIComponent(encodedKey);
  // 실제 API처럼 버킷 시작 시각을 돌려준다.
  const [since, now] = queryWindow(new URLSearchParams(endpoint.split('?')[1]), Date.now(), '24h');
  const bucketMs = Math.max(stepOf([since, now], 90), 60_000);
  // 표의 응답 시간과 같은 값 둘레에서 흔들린다. 지금 실패 중이면 마지막 지연은 시간 초과라 평소 값(42ms)을 쓴다.
  const service = scenarioServices(scenario).find(row => row.agentId === agentId && row.key === key);
  // 컨테이너 상태만 확인하는 체크는 응답 시간을 재지 않는다. 백엔드는 0으로 저장한다.
  const usualMs = service?.checkType === 'docker' ? 0 : service?.healthy ? parseFloat(service.lastLatency ?? '') || 42 : 42;
  const first = Math.floor(since / bucketMs) * bucketMs;
  const points = Array.from({ length: Math.floor((now - first) / bucketMs) + 1 }, (_, i) => {
    const start = first + i * bucketMs;
    const checks = serviceChecks(agentId, key, Math.max(start, since), Math.min(start + bucketMs, now), scenario);
    // 지연은 성공한 체크만 평균한다. 모두 실패한 버킷은 0이다. 원시 체크가 없는 모형이라 p95는 평균의 1.6배로 둔다(실제 API처럼 20회 이상만).
    const latencyMs = checks.healthyChecks ? usualMs * (1 + 0.14 * wander(start, seedOf(key)) + 0.25 * spike(start, seedOf(key))) : 0;
    return { time: new Date(start).toISOString(), latencyMs, uptimePct: checks.uptimePct, total: checks.totalChecks,
      p95Ms: checks.healthyChecks >= 20 ? Math.round(latencyMs * 1.6) : undefined, healthy: checks.healthyChecks };
  });
  const healthy = points.reduce((sum, point) => sum + point.healthy, 0);
  return { points: points.map(({ healthy: _healthy, ...point }) => point), stepSeconds: bucketMs / 1000,
    p95Ms: healthy >= 20 ? Math.round(Math.max(...points.map((point) => point.latencyMs)) * 1.6) : undefined };
}

function serviceUptime(endpoint: string, scenario: MockScenario): ServiceUptimeDay[] {
  if (scenario === 'empty') return [];
  const [, , agentId, , encodedKey] = endpoint.split('/');
  const days = Math.min(90, Math.max(1, Number(new URLSearchParams(endpoint.split('?')[1]).get('days')) || 90));
  const now = Date.now();
  const today = new Date(now).setHours(0, 0, 0, 0);
  return Array.from({ length: days }, (_, i) => {
    const start = today - (days - i - 1) * 86_400_000;
    return { date: localDate(start),
      ...serviceChecks(agentId, decodeURIComponent(encodedKey), start, Math.min(start + 86_400_000, now), scenario) };
  });
}

// 서버의 컨테이너 응답률은 그 Docker Collector의 컨테이너별 일별 체크 합이다(백엔드 GetAgentUptimeByDay와 같다).
function agentUptime(endpoint: string, scenario: MockScenario): ServiceUptimeDay[] {
  const [path, query = ''] = endpoint.split('?');
  const agentId = path.split('/')[2];
  const perService = scenarioServices(scenario).filter(service => service.agentId === agentId)
    .map(service => serviceUptime(`/agents/${agentId}/services/${encodeURIComponent(service.key)}/uptime?${query}`, scenario));
  return (perService[0] ?? []).map(({ date }, i) => {
    const totalChecks = perService.reduce((sum, days) => sum + days[i].totalChecks, 0);
    const healthyChecks = perService.reduce((sum, days) => sum + days[i].healthyChecks, 0);
    return { date, uptimePct: healthyChecks / totalChecks * 100, healthyChecks, totalChecks };
  });
}

function scenarioAgents(scenario: MockScenario): ConnectedAgent[] {
  const agents = scenario === 'empty' ? mockAgents.filter(agent => !initialAgentIds.has(agent.id)) : mockAgents;
  const fresh = new Date(Date.now() - 20_000).toISOString();
  return agents.map(agent => initialAgentIds.has(agent.id) ? { ...agent, serverId: serverOfAgent(agent.id),
    lastSeenAt: scenario === 'normal' ? fresh : fixtureTime(agent.lastSeenAt),
    updatedAt: scenario === 'normal' ? fresh : fixtureTime(agent.updatedAt) } : { ...agent, serverId: serverOfAgent(agent.id) });
}

function scenarioServices(scenario: MockScenario): AgentServiceFlat[] {
  if (scenario === 'empty') return [];
  if (scenario !== 'normal') return mockAgentServicesFlat.map(service => ({ ...service,
    // 백엔드처럼 진행 중 장애와 같은 길이다.
    outageSec: service.healthy ? undefined : mockAgentIncidents.find(row => row.active && row.agentId === service.agentId && row.key === service.key)?.durationSec,
    observedAt: fixtureTime(service.observedAt),
    updatedAt: service.updatedAt ? fixtureTime(service.updatedAt) : undefined }));
  const fresh = new Date(Date.now() - 20_000).toISOString();
  return mockAgentServicesFlat.map((service) => ({
    ...service,
    healthy: true,
    lastStatus: service.checkType === 'http' ? 200 : 0,
    lastLatency: service.checkType === 'http' ? '42ms' : service.checkType === 'tcp' ? '5ms' : '0s',
    lastError: undefined,
    updatedAt: fresh,
    observedAt: fresh,
  }));
}

function scenarioMonitors(scenario: MockScenario): UptimeMonitor[] {
  if (scenario === 'empty') return mockUptimeMonitors.filter(monitor => !initialMonitorIds.has(monitor.id)).map(snapshot);
  return mockUptimeMonitors.map(monitor => {
    const current = snapshot(outageApplies(monitor.id, scenario)
      ? { ...monitor, status: 'unhealthy' as const, ...monitorStats(monitorChecks(monitor.id, scenario)) } : monitor);
    const maintenance = current.isActive ? mockActiveMaintenance(current) : undefined;
    // 백엔드처럼 90일 업타임은 켜진 모니터만, 90일 띠의 값과 같다(scenarioMonitorHistory).
    const history = current.isActive ? scenarioMonitorHistory(monitor.id, scenario) : undefined;
    const withHistory = history?.days.length ? { ...current, uptime90d: history.percentage, uptimeDays: Math.min(history.days.length, 90) } : current;
    return maintenance ? { ...withHistory, maintenance } : withHistory;
  });
}

// 장애 중인 모니터의 진행 중인 장애를 이력 앞에 붙인다. 경로는 지금 소속된 서버를 따른다.
// 장애 중이면 outageStart 이후의 체크를 실패로 바꾼다.
function monitorChecks(monitorId: string, scenario: MockScenario, window?: [number, number]): UptimeMonitorMetric[] {
  const index = mockUptimeMonitors.findIndex(({ id }) => id === monitorId);
  const metrics = window && window[0] < nowAgent - 86_400_000 && monitorData.has(monitorId) ? demoMonitorMetrics(mockUptimeMonitors[index], index, window)
    : monitorData.get(monitorId)?.metrics ?? [];
  if (!outageApplies(monitorId, scenario)) return metrics;
  const monitor = mockUptimeMonitors[index];
  return metrics.map(check => Date.parse(check.checkedAt) < outageStart ? check
    : { ...check, status: 'failure' as const, responseTime: monitor?.timeout ?? check.responseTime, statusCode: undefined, ...(monitor ? timeoutFailure(monitor) : { errorMessage: '시간 초과' }) });
}

// 모니터의 90일 이력. 장애 중이면 오늘 막대를 바뀐 체크에서 다시 낸다(목록의 uptime90d와 상세의 띠가 같은 값).
function scenarioMonitorHistory(monitorId: string, scenario: MockScenario): UptimeMonitorHistory | undefined {
  const data = monitorData.get(monitorId);
  const today = outageApplies(monitorId, scenario) ? summarizeChecks(monitorId, monitorChecks(monitorId, scenario)) : undefined;
  return today ? outageHistory(today, data?.history) : data?.history;
}

// 장애 중인 날(오늘)의 막대와 기간 업타임이 체크 요약과 같은 값을 보이게 한다.
function outageHistory(summary: UptimeMonitorSummary, history?: UptimeMonitorHistory): UptimeMonitorHistory {
  return historyOf((history?.days ?? []).map((day, index) => index === 0 ? { ...day, uptime: summary.uptime, status: 'partial' as const } : day));
}

function monitorIncidents(monitor: UptimeMonitor): TimelineIncident[] {
  const incidents = [...(monitor.status === 'unhealthy' && monitor.id === outageMonitorId ? [outageIncident(monitor)] : []), ...(monitorData.get(monitor.id)?.incidents ?? [])];
  return incidents.map(incident => ({ ...incident, targetPath: `/servers/${monitor.serverId}/monitors/${monitor.id}` }));
}

// 진행 중인 규칙 위반 넷(attention). db-primary-01 메모리 84.6%가 `메모리 80% 초과`를 넘었고(장애 화면이 인프라 추세를 보이는 예),
// orders-api 오류율이 5%를 넘었고, db-primary-01의 /data가 하루 안에 가득 차고, 같은 서버의 orders-db에 막힌 쿼리가 있다. 백엔드처럼 자원 규칙은 호스트로, API 요청 규칙은 그 앱의 API 요청으로 잇는다(incident_ack.go).
interface DemoBreach { id: string; ruleId: string; serverId?: string; targetId: string; targetName: string; targetPath: string; message: string; start: number; channels: string[]; disk?: string; ack?: Acknowledgement }
const demoBreaches: DemoBreach[] = [
  { id: 'b-1', ruleId: 'db-memory', serverId: mockInfrastructureResources.find(row => row.id === 'infra_mock_db_01')?.serverId, targetId: 'infra_mock_db_01', targetName: 'db-primary-01', targetPath: '/infrastructure/infra_mock_db_01', message: dbBreachMessage, start: dbBreachStart, channels: ['Ops Telegram'] },
  { id: 'b-2', ruleId: 'orders-errors', serverId: mockObservedServices.find(row => row.id === 'observed_mock_orders')?.serverId, targetId: '-', targetName: 'Order API error rate', targetPath: '/api/observed_mock_orders', message: ordersBreachMessage, start: ordersBreachStart, channels: ['#incidents Slack'] },
  { id: 'b-3', ruleId: 'preset-disk-forecast', serverId: mockInfrastructureResources.find(row => row.id === 'infra_mock_db_01')?.serverId, targetId: 'infra_mock_db_01', targetName: 'db-primary-01', targetPath: '/infrastructure/infra_mock_db_01', disk: DEMO_DISK.mount, message: diskBreachMessage, start: diskBreachStart, channels: ['Ops Telegram'] },
  { id: 'b-4', ruleId: 'preset-db-attention', serverId: ORDERS_DB.serverId, targetId: ORDERS_DB.id, targetName: ORDERS_DB.name, targetPath: `/servers/${ORDERS_DB.serverId}/databases?db=${ORDERS_DB.id}`, message: databaseBreachMessage, start: breachStart('preset-db-attention'), channels: ['Ops Telegram'] },
];
const activeBreaches = (scenario: MockScenario) => scenario === 'normal' || scenario === 'empty' ? [] : demoBreaches;
const breachRule = (breach: DemoBreach) => mockAlertRules.find(rule => rule.id === breach.ruleId);

// 알림 규칙 표의 `발동 중`(백엔드 firingSince): 진행 중 위반과, 복구 전인 업타임 규칙은 첫 알림부터다.
function firingRules(scenario: MockScenario): Record<string, string> {
  const outage = scenario !== 'empty' && outageApplies(outageMonitorId, scenario) && mockUptimeMonitors.some(monitor => monitor.id === outageMonitorId && monitor.isActive);
  return Object.fromEntries([
    ...activeBreaches(scenario).map(breach => [breach.ruleId, new Date(breach.start).toISOString()]),
    ...(scenario !== 'normal' && scenario !== 'empty' ? [['preset-container-down', new Date(Date.now() - CONTAINER_DOWN_MINUTES * 60_000).toISOString()]] : []),
    ...(outage ? [['rule_uptime_mock_checkout', new Date(outageStart).toISOString()]] : []),
  ]);
}

function breachAckMock(breach: DemoBreach, ack: boolean, method: string): IncidentView {
  if (ack && method === 'POST') breach.ack ??= { by: '데모 관리자', byUserId: 1, at: new Date().toISOString(), source: 'screen' };
  if (ack && method === 'DELETE') breach.ack = undefined;
  const server = findServer(breach.serverId), rule = breachRule(breach);
  return { id: breach.id, kind: 'breach', targetName: breach.targetName, targetId: breach.targetId, targetPath: breach.targetPath, disk: breach.disk,
    message: breach.message, rule: rule?.name ?? '', metric: rule?.metric, severity: rule?.severity, serverId: server?.id, serverName: server?.name,
    startedAt: new Date(breach.start).toISOString(), ack: breach.ack };
}
function breachEventsMock(breach: DemoBreach): IncidentEvent[] {
  return [
    { at: new Date(breach.start).toISOString(), kind: 'start', message: breach.message },
    { at: new Date(breach.start + 1000).toISOString(), kind: 'alert', rule: breachRule(breach)?.name, channels: breach.channels, note: '최초' },
    ...(breach.ack ? [{ at: breach.ack.at, kind: 'ack' as const, ack: breach.ack }] : []),
  ];
}

// 데모 장애의 서버를 백엔드(Compare)처럼 견준다: 체크 주기 30초, 세 번째 실패에 장애라 첫 실패는 1분 앞이다. 값은 링크가 여는 화면의 데모 데이터에서 센다.
function incidentCompareMock(id: string, scenario: MockScenario): IncidentCompare {
  const { incident, monitor } = findOutage(id, scenario) ?? incidentNotFound();
  const failedFrom = Date.parse(incident.startedAt) - 60_000, normalUntil = failedFrom - 30_000;
  const end = Math.min(Date.now() - 15_000, Date.parse(incident.endedAt ?? '') || Infinity);
  const length = Math.min(60, Math.floor((end - failedFrom) / 60_000)) * 60_000;
  const spans = [normalUntil - length, failedFrom].map((from) => [from, from + length] as const);
  const serverId = monitor.serverId;
  const apps = mockObservedServices.filter(app => app.serverId === serverId);
  const window = ([from, to]: readonly [number, number]) => `?from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`;
  const [requests, logs] = (['requests', 'logs'] as const).map((part) => apps.map((app) => {
    const [before, after] = spans.map((span) => {
      const path = `/observed-services/${app.id}`;
      if (part === 'logs') return { count: 0, errors: (mockLogHistogram(`${path}/log-histogram${window(span)}&bucketMins=1`) as LogHistogramBucket[]).reduce((sum, bucket) => sum + bucket.error, 0) };
      const rows = endpointRequests(`${path}/request-stats${window(span)}`);
      return { count: rows.length, errors: rows.filter(row => row.isError).length };
    });
    return { serviceId: app.id, before, after };
  }));
  const host = mockInfrastructureResources.find(resource => resource.serverId === serverId);
  const points = host ? mockRouter<import('./api').SystemMetricsHistory>(`/hosts/${host.id}/system/metrics${window([spans[0][0], spans[1][1]])}`).points ?? [] : [];
  const usage = (key: 'cpu' | 'memUsage') => {
    const [before, after] = spans.map(([from, to]) => {
      const values = points.filter(({ timestamp }) => Date.parse(timestamp) >= from && Date.parse(timestamp) < to).map(point => point[key]);
      return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    });
    return before === null || after === null ? null : { before, after };
  };
  return { normalUntil: new Date(normalUntil).toISOString(), failedFrom: new Date(failedFrom).toISOString(), seconds: length / 1000, requests, logs, cpu: usage('cpu'), memory: usage('memUsage'), failed: [] };
}

// 알림의 확인 처리 링크(/incidents/:id)와 확인·해제. 데모의 사람은 로그인 없는 관리자다(mocks/users.ts의 1번).
// 데모 장애의 기록: 시작, 첫 알림(두 채널), 확인했으면 확인과 확인 알림. 반복은 10분 뒤라 6분째인 데모에는 아직 없다.
function incidentEventsMock(id: string, scenario: MockScenario): IncidentEvent[] {
  const view = incidentAckMock(id, false, 'GET', scenario);
  const at = (ms: number) => new Date(ms).toISOString();
  const rule = `${view.targetName} 장애`;
  return [
    { at: view.startedAt, kind: 'start', message: view.message },
    { at: at(Date.parse(view.startedAt) + 1000), kind: 'alert', rule, channels: ['Ops Telegram', '#incidents Slack'], note: '최초' },
    ...(view.resolvedAt ? [
      { at: view.resolvedAt, kind: 'recovered' as const },
      { at: at(Date.parse(view.resolvedAt) + 1000), kind: 'recovery' as const, rule, channels: ['Ops Telegram', '#incidents Slack'] },
    ] : outageAck ? [
      { at: outageAck.at, kind: 'ack' as const, ack: outageAck },
      { at: at(Date.parse(outageAck.at) + 1000), kind: 'notice' as const, rule, channels: ['Ops Telegram', '#incidents Slack'], note: `${outageAck.by} 님의 확인 처리로 반복 알림 중지` },
    ] : []),
  ];
}

const incidentNotFound = (): never => { throw new ApiError('incident not found', 'NOT_FOUND', 404); };
/** 진행 중인 장애와 지난 업타임 장애를 번호로 찾는다. */
function findOutage(id: string, scenario: MockScenario) {
  for (const monitor of scenarioMonitors(scenario)) {
    const incident = monitorIncidents(monitor).find(row => String(row.id) === id);
    if (incident) return { incident, monitor };
  }
}

function incidentAckMock(id: string, ack: boolean, method: string, scenario: MockScenario, body?: BodyInit | null): IncidentView {
  const breach = activeBreaches(scenario).find(row => row.id === id);
  if (breach) return breachAckMock(breach, ack, method);
  const { incident, monitor } = findOutage(id, scenario) ?? incidentNotFound();
  const source = typeof body === 'string' && (JSON.parse(body) as { source?: string }).source === 'link' ? 'link' : 'screen';
  if (ack && !incident.endedAt && method === 'POST') outageAck ??= { by: '데모 관리자', byUserId: 1, at: new Date().toISOString(), source };
  if (ack && method === 'DELETE') outageAck = undefined;
  const server = findServer(monitor.serverId);
  return { id, kind: 'outage', targetName: monitor.name, targetId: monitor.id, targetPath: incident.targetPath, message: incident.message, startedAt: incident.startedAt, resolvedAt: incident.endedAt, ack: incident.endedAt ? undefined : outageAck,
    severity: 'critical', serverId: server?.id, serverName: server?.name };
}

/** 서버 응답에 지금 진행 중인 점검을 붙인다(백엔드 ServerHandler와 같다). */
const withMaintenance = (server: Server): Server => ({ ...server, maintenance: mockActiveMaintenance({ id: '', serverId: server.id }) });

function scenarioServers(scenario: MockScenario): Server[] {
  return scenario === 'empty' ? mockServers.filter(server => !initialServerIds.has(server.id)) : mockServers;
}

// 백엔드와 같다(migrateV59): Docker 환경마다 서버가 있고 ID가 같다. 데모 이름은 서버와 겹치지 않아 suffix가 없다.
// 직접 연결 서버에 합친 Docker 환경은 그 서버가 대신한다.
function scenarioDockerServers(scenario: MockScenario): Server[] {
  return scenarioAgents(scenario).filter(agent => agent.serverId === agent.id).map(agent => ({ id: agent.id, name: agent.name, description: '', createdAt: agent.createdAt, updatedAt: agent.updatedAt }));
}

// Outage history for the overview timeline. `normal` keeps the resolved
// episodes: a timeline whose only value is "nothing is wrong right now"
// duplicates the attention panel — the point is showing that it has been quiet.
function scenarioTimeline(scenario: MockScenario): TimelineIncident[] {
  if (scenario === 'empty') return [];
  const uptime = scenarioMonitors(scenario).flatMap(monitorIncidents);
  const docker: TimelineIncident[] = mockAgentIncidents.filter(incident => scenario !== 'normal' || !incident.active).map(incident => ({
    source: 'docker', targetName: incident.serviceName,
    // 백엔드처럼 컨테이너 페이지다(Docker 서버의 ID는 Docker Collector의 ID다, ADR 0012).
    targetPath: `/servers/${incident.agentId}/containers/${encodeURIComponent(incident.key)}`,
    startedAt: fixtureTime(incident.startedAt), endedAt: incident.endedAt ? fixtureTime(incident.endedAt) : undefined,
    durationSec: incident.durationSec, active: incident.active,
  }));
  const breaches = activeBreaches(scenario).map((breach): TimelineIncident => ({
    source: 'rule', targetName: [findServer(breach.serverId)?.name ?? breach.targetName, ...(breach.targetId === ORDERS_DB.id ? [breach.targetName] : [])].join(' / '), targetPath: `/incidents/${breach.id}`, startedAt: new Date(breach.start).toISOString(),
    durationSec: Math.round((Date.now() - breach.start) / 1000), active: true, message: breach.message, ack: breach.ack, rule: breachRule(breach)?.name, severity: breachRule(breach)?.severity,
  }));
  return [...uptime, ...docker, ...breaches].filter(incident => new Date(incident.startedAt).getTime() >= nowAgent - 7 * 86_400_000)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function scenarioObservedServices(scenario: MockScenario): ObservedService[] {
  const services = scenario === 'empty' ? mockObservedServices.filter(service => !initialObservedIds.has(service.id)) : mockObservedServices;
  const fresh = new Date(Date.now() - 20_000).toISOString();
  return services.map(service => snapshot(initialObservedIds.has(service.id) ? { ...service,
    lastSeenAt: scenario === 'normal' ? fresh : service.lastSeenAt ? fixtureTime(service.lastSeenAt) : undefined,
    updatedAt: fixtureTime(service.updatedAt) } : service));
}

// 백엔드 MetricHealth와 같다: 최근 5분 안의 시리즈별 마지막 값이 이 대상의 켜진 메트릭 규칙을 넘으면 breached.
// 5분의 끝은 지금이 아니라 표본의 마지막 시각이다 — 데모를 오래 열어 둬도 판정이 표본과 어긋나지 않는다.
function metricHealth(data: DemoTelemetry | undefined, target: (rule: AlertRule) => boolean): OtelMetricName[] {
  if (!data?.metricNames.length) return [];
  const rules = mockAlertRules.filter(rule => rule.isEnabled && rule.metric === 'otel_metric' && target(rule));
  const end = Math.max(...data.metricNames.map(metric => Date.parse(metric.lastAt)));
  const over = (value: number, { operator, threshold }: AlertRule) =>
    operator === 'gt' ? value > threshold : operator === 'gte' ? value >= threshold : operator === 'lt' ? value < threshold : operator === 'lte' ? value <= threshold : value === threshold;
  return data.metricNames.map(metric => {
    const latest = new Map<string, number>();
    for (const point of data.metricPoints[metric.metricName] ?? []) {
      if (Date.parse(point.createdAt) >= end - 300_000) latest.set(JSON.stringify(point.attributes ?? {}), point.value);
    }
    const breached = [...latest.values()].some(value => rules.some(rule => rule.metricName === metric.metricName && over(value, rule)));
    return { ...metric, lastReceivedAt: metric.lastAt, freshSeries: latest.size, ...(breached ? { breached } : {}) };
  });
}

const directMetricHealth = (serviceId: string) =>
  metricHealth(endpointTelemetry(`/observed-services/${serviceId}`), rule => rule.serviceId === serviceId);

function scenarioInfrastructureResources(scenario: MockScenario): InfrastructureResource[] {
  const resources = scenario === 'empty' ? mockInfrastructureResources.filter(resource => !initialInfrastructureIds.has(resource.id)) : mockInfrastructureResources;
  const fresh = new Date(Date.now() - 20_000).toISOString();
  return resources.map(resource => snapshot(initialInfrastructureIds.has(resource.id) ? { ...withScenarioUsage(resource, scenario),
    lastSeenAt: scenario === 'normal' ? fresh : resource.lastSeenAt ? fixtureTime(resource.lastSeenAt) : undefined,
    updatedAt: fixtureTime(resource.updatedAt) } : resource));
}

function normalizeMockAgentProfile(profile?: Partial<AgentProfile>): AgentProfile {
  const allCapabilities: AgentCollectionCapability[] = ['uptime', 'logs', 'infrastructure', 'api', 'metrics'];
  if (profile?.kind === 'basic') {
    return { kind: 'basic', capabilities: ['uptime', 'logs'] };
  }
  if (profile?.kind !== 'custom') {
    return { kind: 'all-in-one', capabilities: allCapabilities };
  }

  const selected = new Set(profile.capabilities ?? []);
  if (selected.has('logs') || selected.has('api')) selected.add('uptime');
  return {
    kind: 'custom',
    capabilities: allCapabilities.filter((capability) => selected.has(capability)),
  };
}

/** 데모에 경로가 없는 호출. null을 돌려주면 화면이 응답을 읽다 렌더 중에 죽으므로 API 오류로 끝낸다. */
export const MOCK_ROUTE_MISSING = 'MOCK_ROUTE_MISSING';
function missingRoute(method: string, endpoint: string): never {
  // 한국어 문구라 getErrorMessage가 그대로 보인다(코드는 사전에 없다).
  console.warn(`demo has no mock route for ${method} ${endpoint}`);
  throw new ApiError('이 데모에서는 할 수 없는 작업입니다. 직접 설치한 EveryUp에서 해 보세요.', MOCK_ROUTE_MISSING, 501);
}

const NO_ROUTE = Symbol('no route');
// 첫 시작(empty) 시나리오에서도 이 창에서 만든 규칙·채널은 목록에 보인다.
const createdInSession = new Set<string>();
const parseBody = <B,>(body?: BodyInit | null) => JSON.parse(typeof body === 'string' && body ? body : '{}') as B;
const ruleNotFound = (): never => { throw new ApiError('alert rule not found', 'NOT_FOUND', 404); };
const channelNotFound = (): never => { throw new ApiError('notification channel not found', 'NOT_FOUND', 404); };

// 알림 규칙·채널·환경 설정의 변경. 백엔드 핸들러(alert_rules.go, notifications.go, settings.go)와 같은 응답 모양이다.
function alertMock(endpoint: string, method: string, body?: BodyInit | null): unknown {
  const now = new Date().toISOString();
  const ruleMatch = endpoint.match(/^\/alert-rules\/([^/?]+)(\/toggle)?$/);
  const channelMatch = endpoint.match(/^\/notifications\/([^/?]+)(\/toggle|\/test)?$/);
  if (method === 'POST' && endpoint === '/alert-rules') {
    const input = parseBody<CreateAlertRuleData>(body);
    // ToAlertRule의 기본값
    const rule: AlertRule = {
      operator: 'gt', duration: 1, severity: 'warning', cooldown: 300, channelIds: [], ...input,
      id: mockId('rule_mock'), isEnabled: input.isEnabled ?? true, isSystem: false, createdAt: now, updatedAt: now,
    };
    mockAlertRules.push(rule);
    createdInSession.add(rule.id);
    return { ...rule };
  }
  if (ruleMatch) {
    const rule = mockAlertRules.find(row => row.id === decodeURIComponent(ruleMatch[1])) ?? ruleNotFound();
    if (method === 'POST' && ruleMatch[2]) {
      rule.isEnabled = !rule.isEnabled;
      return { id: rule.id, isEnabled: rule.isEnabled };
    }
    if (method === 'PUT' && !ruleMatch[2]) {
      Object.assign(rule, parseBody<UpdateAlertRuleData>(body), { updatedAt: now });
      return { ...rule };
    }
    if (method === 'DELETE' && !ruleMatch[2]) {
      if (rule.isSystem) throw new ApiError('System rules cannot be deleted', 'FORBIDDEN', 403);
      mockAlertRules.splice(mockAlertRules.indexOf(rule), 1);
      return null;
    }
  }
  // 데모는 바깥으로 아무것도 보내지 않는다. 성공으로 꾸미지 않고 그 사실을 말한다.
  if (method === 'POST' && (/^\/notifications\/test(\?|$)/.test(endpoint) || channelMatch?.[2] === '/test')) {
    throw new ApiError('이 데모에서는 테스트 알림을 보내지 않습니다. 직접 설치한 EveryUp에서 보내 보세요.', 'DEMO_NO_SEND', 400);
  }
  if (method === 'POST' && endpoint === '/notifications') {
    const input = parseBody<CreateNotificationChannelData>(body);
    const channel: NotificationChannel = { id: mockId('channel_mock'), name: input.name, type: input.type, config: JSON.stringify(input.config ?? {}), isEnabled: true, createdAt: now };
    mockChannels.push(channel);
    createdInSession.add(channel.id);
    return { ...channel };
  }
  if (channelMatch) {
    const channel = mockChannels.find(row => row.id === decodeURIComponent(channelMatch[1])) ?? channelNotFound();
    if (method === 'POST' && channelMatch[2] === '/toggle') {
      channel.isEnabled = !channel.isEnabled;
      return { id: channel.id, isEnabled: channel.isEnabled };
    }
    if (method === 'PUT' && !channelMatch[2]) {
      const input = parseBody<CreateNotificationChannelData>(body);
      Object.assign(channel, { name: input.name, type: input.type, config: JSON.stringify(input.config ?? {}) });
      return { ...channel };
    }
    if (method === 'DELETE' && !channelMatch[2]) {
      mockChannels.splice(mockChannels.indexOf(channel), 1);
      // alert_rule_channels ON DELETE CASCADE
      for (const rule of mockAlertRules) rule.channelIds = rule.channelIds.filter(id => id !== channel.id);
      return null;
    }
  }
  if (method === 'PUT' && endpoint === '/settings') {
    const input = parseBody<Partial<AppSettings>>(body);
    const following = mockAlertRules.filter(followsFailureCount);
    Object.assign(mockAppSettings.alerts, input.alerts);
    for (const rule of following) rule.duration = mockAppSettings.alerts.consecutiveFailures;
    Object.assign(mockAppSettings.retention, input.retention);
    Object.assign(mockAppSettings.system, input.system);
    return mockSettings();
  }
  return NO_ROUTE;
}

const pendingCollectorProfiles = new Set<string>();
// 데모에서 있는 앱에 더한 데이터(`앱 ID:데이터`). 아직 받은 적이 없다.
const addedSignals = new Set<string>();
const instrumentationRuns = new Map<string, import('../features/services/instrumentationApi').InstrumentationRun>();

export function mockRouter<T>(endpoint: string, method = 'GET', body?: BodyInit | null): T {
  const scenario = getDemoScenario();
  if (endpoint.startsWith('/users') || endpoint.startsWith('/auth/')) return usersMock(endpoint, method, body) as T;
  if (endpoint.startsWith('/api-tokens')) return apiTokensMock(endpoint, method, body) as T;
  if (endpoint.startsWith('/audit')) return auditMock(endpoint) as T;
  const timelineRoute = endpoint.match(/^\/incidents\/([^/?]+)\/timeline$/);
  if (timelineRoute) {
    const breach = activeBreaches(scenario).find(row => row.id === timelineRoute[1]);
    return (breach ? breachEventsMock(breach) : findOutage(timelineRoute[1], scenario) ? incidentEventsMock(timelineRoute[1], scenario) : []) as T;
  }
  const compareRoute = /^\/incidents\/([^/?]+)\/compare$/.exec(endpoint);
  if (compareRoute) return incidentCompareMock(compareRoute[1], scenario) as T;
  const incidentRoute = endpoint.match(/^\/incidents\/([^/?]+)(\/ack)?$/);
  if (incidentRoute && incidentRoute[1] !== 'timeline') return incidentAckMock(incidentRoute[1], Boolean(incidentRoute[2]), method, scenario, body) as T;
  const instrumentationCreate = endpoint.match(/^\/agents\/([^/]+)\/instrumentation-runs$/);
  if (method === 'POST' && instrumentationCreate) {
    const input = JSON.parse(typeof body === 'string' ? body : '{}') as { project: string; keys: string[]; captureBodies: boolean };
    const now = new Date().toISOString();
    const run: import('../features/services/instrumentationApi').InstrumentationRun = {
      id: `run-${Date.now()}`, agentId: instrumentationCreate[1], project: input.project, captureBodies: input.captureBodies,
      targets: input.keys.map(key => { const service = mockAgentServicesFlat.find(row => row.agentId === instrumentationCreate[1] && row.key === key); return { key, name: service?.name ?? key, runtime: service?.runtime ?? 'node' }; }),
      status: 'planned', reason: '', createdAt: now, updatedAt: now, signals: [],
    };
    instrumentationRuns.set(run.id, run);
    return run as T;
  }
  const instrumentationGet = endpoint.match(/^\/agents\/([^/]+)\/instrumentation-runs\/([^/]+)$/);
  if (method === 'GET' && instrumentationGet) {
    return (instrumentationGet[2] === 'latest' ? [...instrumentationRuns.values()].reverse().find(run => run.agentId === instrumentationGet[1]) ?? null : instrumentationRuns.get(instrumentationGet[2]) ?? null) as T;
  }

  if (method === 'GET' && endpoint === '/settings/connection') return { publicUrl: 'https://monitor.example.com' } as T;
  const collectorSetup = endpoint.match(/^\/agents\/([^/]+)\/setup-status$/);
  if (method === 'GET' && collectorSetup) {
    const agent = scenarioAgents(scenario).find(row => row.id === collectorSetup[1]);
    if (!agent) throw new Error('Docker Collector를 찾을 수 없습니다');
    const profile = normalizeMockAgentProfile(agent.profile);
    const connected = Boolean(agent.version && Date.now() - new Date(agent.lastSeenAt).getTime() < 120_000);
    const desiredHash = [...profile.capabilities].sort().join(',');
    const appliedHash = agent.version && !pendingCollectorProfiles.has(agent.id) ? desiredHash : '';
    return {
      profile, connected, desiredHash, appliedHash, configApplied: connected && desiredHash === appliedHash,
      lastContactAt: agent.version ? agent.lastSeenAt : undefined,
      // API 요청과 메트릭은 언어 런타임이 있는 컨테이너(앱)만 보낸다.
      signals: agent.version ? mockAgentServicesFlat.filter(service => service.agentId === agent.id).flatMap(service => profile.capabilities.filter(capability => service.runtime || capability === 'logs').map(capability => ({ serviceName: service.name, signal: capability === 'api' ? 'traces' : capability, firstReceivedAt: agent.createdAt, lastReceivedAt: agent.lastSeenAt }))) : [],
    } as T;
  }
  const directSetup = endpoint.match(/^\/(observed-services|infrastructure-resources)\/([^/]+)\/setup-status$/);
  if (method === 'GET' && directSetup) {
    const infrastructure = directSetup[1] === 'infrastructure-resources';
    const resource = infrastructure ? scenarioInfrastructureResources(scenario).find(row => row.id === directSetup[2]) : scenarioObservedServices(scenario).find(row => row.id === directSetup[2]);
    const signals = infrastructure ? ['infrastructure'] : mockObservedServices.find(row => row.id === directSetup[2])?.signals ?? [];
    return {
      signals: resource?.lastSeenAt ? signals.filter(signal => !addedSignals.has(`${resource.id}:${signal}`)).map(signal => ({ serviceName: resource.name, signal, firstReceivedAt: resource.createdAt, lastReceivedAt: resource.lastSeenAt! })) : [],
      rejections: [],
    } satisfies DirectSetupStatus as T;
  }
  const collectorProfile = endpoint.match(/^\/agents\/([^/]+)\/profile(\?.*)?$/);
  if (method === 'PUT' && collectorProfile) {
    const agent = mockAgents.find(row => row.id === collectorProfile[1]);
    if (!agent) throw new Error('Docker Collector를 찾을 수 없습니다');
    const profile = normalizeMockAgentProfile(JSON.parse(typeof body === 'string' ? body : '{}'));
    // 인프라를 추가하는데 서버에 OpenTelemetry Collector 인프라가 있으면 ?infrastructure=docker로 그 연결을 중지한다.
    const otel = activeOtelOn(serverOfAgent(agent.id));
    if (collectsHostMetrics({ ...agent, profile }) && otel.length > 0) {
      if (collectorProfile[2] !== '?infrastructure=docker') infrastructureSourceRequired();
      otel.forEach(row => { row.isActive = false; });
    }
    agent.profile = profile;
    pendingCollectorProfiles.add(agent.id);
    return agent.profile as T;
  }
  // 점검 시간(환경 설정 › 점검 시간)과 모니터의 점검 회차.
  if (endpoint.startsWith('/maintenance-windows') || /^\/services\/[^/]+\/maintenance(?:\?|$)/.test(endpoint)) {
    return mockMaintenanceRoute(endpoint, method, body, [...scenarioServers(scenario), ...scenarioDockerServers(scenario)], scenarioMonitors(scenario)) as T;
  }
  if (/^\/databases(?:[/?]|$)/.test(endpoint)) return databasesMock(endpoint, scenario !== 'normal', scenario === 'empty', method, body) as T;
  if (/^\/versions(?:[/?]|$)/.test(endpoint)) {
    return mockVersionsRoute(endpoint, method, body, { servers: [...scenarioServers(scenario), ...scenarioDockerServers(scenario)].sort((a, b) => a.name.localeCompare(b.name)),
      containers: scenarioServices(scenario), apps: scenarioObservedServices(scenario), empty: scenario === 'empty' }) as T;
  }
  // 같은 호스트 제안의 `아님`(ADR 0012). 백엔드처럼 모든 사용자에게 같다(데모에서는 이 창 안에서만).
  if (endpoint === '/same-host-dismissals') {
    if (method === 'POST') {
      const pair = JSON.parse(typeof body === 'string' ? body : '{}') as { dockerServerId: string; serverId: string };
      if (!mockSameHostDismissals.some(row => row.dockerServerId === pair.dockerServerId && row.serverId === pair.serverId)) mockSameHostDismissals.push(pair);
      return pair as T;
    }
    return mockSameHostDismissals.map(row => ({ ...row })) as T;
  }

  // Keep successful regions visible while exercising the overview's per-source
  // failure handling. Other detail endpoints continue to work for inspection.
  if (method === 'GET' && scenario === 'partial-failure' && (
    endpoint === '/agents/services/all' || endpoint === '/observed-services'
  )) {
    // 실제 백엔드가 코드 없이 503으로 끝난 경우와 같은 모양이다. 화면에는 원문이 아니라 사용자 문구가 보인다.
    throw new ApiError('Demo scenario: telemetry source is temporarily unavailable', 'UNKNOWN_ERROR', 503);
  }

  // Mutations in mock mode: mutate the in-memory fixtures so flows feel real.
  if (method !== 'GET') {
    const alertMutation = alertMock(endpoint, method, body);
    if (alertMutation !== NO_ROUTE) return alertMutation as T;
    const observedMatch = endpoint.match(/^\/observed-services\/([^/]+)$/);
    const observedLogFilterMatch = endpoint.match(/^\/observed-services\/([^/]+)\/log-filter$/);
    const observedApiExclusionsMatch = endpoint.match(/^\/observed-services\/([^/]+)\/api-exclusions$/);
    const observedRotateMatch = endpoint.match(/^\/observed-services\/([^/]+)\/rotate-key$/);
    const observedRevokeMatch = endpoint.match(/^\/observed-services\/([^/]+)\/revoke-key$/);
    const infrastructureMatch = endpoint.match(/^\/infrastructure-resources\/([^/]+)$/);
    const infrastructureRotateMatch = endpoint.match(/^\/infrastructure-resources\/([^/]+)\/rotate-key$/);
    const infrastructureRevokeMatch = endpoint.match(/^\/infrastructure-resources\/([^/]+)\/revoke-key$/);
    if (method === 'POST' && endpoint === '/infrastructure-resources') {
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as WireInput<InfrastructureResourceInput>;
      const now = new Date().toISOString();
      // 서버의 Docker Collector가 인프라를 수집하면 infrastructure=otel로 그 수집을 뺀다(서버당 출처 하나).
      const collector = parsed.serverId ? dockerAgentOfServer(parsed.serverId) : undefined;
      if (collector && collectsHostMetrics(collector)) {
        if (parsed.infrastructure !== 'otel') infrastructureSourceRequired();
        collector.profile = withoutHostMetrics(collector);
      }
      const resource: InfrastructureResourceSetup = {
        id: mockId('infra_mock'),
        name: parsed.name,
        serverId: resolveTargetServer(parsed.serverId, parsed.name, true),
        adapter: 'otel-collector',
        isActive: true,
        apiKeyMasked: 'everyup_ab.....demo',
        apiKey: `everyup_${randomHex(32)}`,
        createdAt: now,
        updatedAt: now,
      };
      mockInfrastructureResources.push(resource);
      return snapshot(resource) as T;
    }
    if (method === 'POST' && infrastructureRotateMatch) {
      const resource = mockInfrastructureResources.find(row => row.id === infrastructureRotateMatch[1]);
      if (!resource) return null as T;
      resource.isActive = true;
      resource.apiKeyMasked = 'everyup_ab.....new1';
      return { ...snapshot(resource), apiKey: `everyup_${randomHex(32)}` } as T;
    }
    if (method === 'POST' && infrastructureRevokeMatch) {
      const resource = mockInfrastructureResources.find(row => row.id === infrastructureRevokeMatch[1]);
      if (resource) resource.isActive = false;
      return (resource && snapshot(resource)) as T;
    }
    if (method === 'PUT' && infrastructureMatch) {
      const resource = mockInfrastructureResources.find(row => row.id === infrastructureMatch[1]);
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as WireInput<InfrastructureResourceInput>;
      if (!resource) return null as T;
      updateTargetServer(resource, parsed, true);
      Object.assign(resource, { name: parsed.name, updatedAt: new Date().toISOString() });
      return snapshot(resource) as T;
    }
    if (method === 'DELETE' && infrastructureMatch) {
      const index = mockInfrastructureResources.findIndex(row => row.id === infrastructureMatch[1]);
      if (index !== -1) mockInfrastructureResources.splice(index, 1);
      return undefined as T;
    }
    if (method === 'POST' && endpoint === '/observed-services') {
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as WireInput<ObservedServiceInput>;
      const now = new Date().toISOString();
      const serverId = resolveTargetServer(parsed.serverId, parsed.name, false);
      checkAppName(parsed.name, serverId);
      const service: ObservedServiceSetup = {
        id: mockId('observed_mock'),
        name: parsed.name,
        serverId,
        signals: parsed.signals,
        setup: parsed.setup,
        logLevelFilter: ['error', 'warn', 'info'],
        isActive: true,
        apiKeyMasked: 'evup_****demo',
        apiKey: `evup_direct_${randomHex(24)}`,
        createdAt: now,
        updatedAt: now,
      };
      mockObservedServices.push(service);
      mockDirectLogFilters.set(service.id, ['error', 'warn', 'info']);
      mockDirectApiExclusions.set(service.id, []);
      return snapshot(service) as T;
    }
    if (method === 'POST' && observedRotateMatch) {
      const service = mockObservedServices.find(row => row.id === observedRotateMatch[1]);
      if (!service) return null as T;
      service.isActive = true;
      service.apiKeyMasked = 'evup_****new1';
      return { ...snapshot(service), apiKey: `evup_direct_${randomHex(24)}` } as T;
    }
    if (method === 'POST' && observedRevokeMatch) {
      const service = mockObservedServices.find(row => row.id === observedRevokeMatch[1]);
      if (service) service.isActive = false;
      return (service && snapshot(service)) as T;
    }
    if (method === 'PUT' && observedLogFilterMatch) {
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as { levels?: string[] };
      const levels = parsed.levels?.map(String) ?? [];
      mockDirectLogFilters.set(observedLogFilterMatch[1], levels);
      return { levels } as T;
    }
    if (method === 'PUT' && observedApiExclusionsMatch) {
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as { paths?: string[] };
      const paths = parsed.paths?.map(String).filter(Boolean) ?? [];
      mockDirectApiExclusions.set(observedApiExclusionsMatch[1], paths);
      const service = mockObservedServices.find(row => row.id === observedApiExclusionsMatch[1]);
      if (service) service.apiExcludePaths = paths;
      return { paths } as T;
    }
    if (method === 'PUT' && observedMatch) {
      const service = mockObservedServices.find(row => row.id === observedMatch[1]);
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as WireInput<ObservedServiceInput>;
      if (!service) return null as T;
      if (parsed.name !== service.name || (parsed.serverId && parsed.serverId !== service.serverId)) checkAppName(parsed.name, parsed.serverId ?? service.serverId, service.id);
      updateTargetServer(service, parsed, false);
      for (const signal of parsed.signals ?? []) if (!service.signals.includes(signal)) addedSignals.add(`${service.id}:${signal}`);
      Object.assign(service, { name: parsed.name, signals: parsed.signals, updatedAt: new Date().toISOString() });
      return snapshot(service) as T;
    }
    if (method === 'DELETE' && observedMatch) {
      const index = mockObservedServices.findIndex(row => row.id === observedMatch[1]);
      if (index !== -1) mockObservedServices.splice(index, 1);
      mockDirectLogFilters.delete(observedMatch[1]);
      mockDirectApiExclusions.delete(observedMatch[1]);
      return undefined as T;
    }
    const uptimeMatch = endpoint.match(/^\/services\/([^/]+)$/);
    if (method === 'POST' && endpoint === '/services') {
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as Partial<UptimeMonitorInput>;
      guardMockUptimeTarget(parsed);
      const name = String(parsed.name ?? '새 업타임');
      const monitor: UptimeMonitor = {
        id: mockId('uptime_mock'),
        name,
        serverId: resolveTargetServer(parsed.serverId, name, false),
        type: parsed.type === 'tcp' || parsed.type === 'icmp' || parsed.type === 'push' ? parsed.type : 'http',
        isActive: parsed.isActive ?? true,
        url: String(parsed.url ?? parsed.host ?? ''),
        port: parsed.port,
        method: String(parsed.method ?? 'GET'),
        headers: parsed.headers, body: parsed.body,
        keyword: parsed.keyword, keywordMode: parsed.keyword ? parsed.keywordMode ?? 'contains' : undefined, keywordCaseSensitive: parsed.keywordCaseSensitive,
        expectedStatus: Number(parsed.expectedStatus ?? 200),
        timeout: Number(parsed.timeout ?? 5000),
        interval: Number(parsed.interval ?? 30),
        status: 'unknown',
        ...(parsed.type === 'push' ? { url: '', gracePeriod: Number(parsed.gracePeriod ?? 0), pushToken: randomHex(12) } : {}),
      };
      mockUptimeMonitors.push(monitor);
      // 서버의 createMonitorDownRule과 같은 규칙을 만든다(장애가 생기면 알림).
      if (parsed.alertOnDown) {
        const now = new Date().toISOString();
        mockAlertRules.push({ id: `rule_${monitor.id}`, name: `${monitor.name} 장애`, type: 'service', serviceId: monitor.id, metric: 'http_status', operator: 'gte', threshold: 400, duration: mockAppSettings.alerts.consecutiveFailures, severity: 'critical', isEnabled: true, isSystem: false, cooldown: 0, channelIds: [], createdAt: now, updatedAt: now });
      }
      return snapshot(monitor) as T;
    }
    const pushTokenMatch = endpoint.match(/^\/services\/([^/]+)\/push-token$/);
    if (method === 'POST' && pushTokenMatch) {
      const monitor = mockUptimeMonitors.find(({ id }) => id === pushTokenMatch[1]);
      if (!monitor) return null as T;
      monitor.pushToken = randomHex(12);
      return { pushToken: monitor.pushToken } as T;
    }
    if (method === 'PUT' && uptimeMatch) {
      const monitor = mockUptimeMonitors.find(({ id }) => id === uptimeMatch[1]);
      const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as Partial<UptimeMonitorInput>;
      if (!monitor) return null as T;
      guardMockUptimeTarget(parsed);
      if (parsed.serverId) updateTargetServer(monitor, parsed, false);
      Object.assign(monitor, { ...parsed, serverId: monitor.serverId });
      return snapshot(monitor) as T;
    }
    const serverMatch = endpoint.match(/^\/servers\/([^/]+)$/);
    const serverMergeMatch = endpoint.match(/^\/servers\/([^/]+)\/merge$/);
    if (method === 'POST' && endpoint === '/servers') {
      return { ...writeServer(JSON.parse(typeof body === 'string' ? body : '{}') as ServerInput) } as T;
    }
    // Docker 서버(ADR 0012): 데모의 Docker 서버는 Docker 환경에서 나오므로 그 환경의 이름을 고친다.
    const dockerAgent = method === 'PUT' && serverMatch ? mockAgents.find(agent => agent.id === serverMatch[1]) : undefined;
    if (dockerAgent) {
      const input = JSON.parse(typeof body === 'string' ? body : '{}') as ServerInput;
      const name = String(input.name ?? '').trim();
      if (!name) throw new ApiError('name is required and must be at most 200 characters', 'VALIDATION_ERROR', 400);
      if ([...mockServers, ...mockAgents.filter(agent => agent.id !== dockerAgent.id)].some(server => sameServerName(server, name))) throw new ApiError('server name already exists', 'SERVER_NAME_TAKEN', 409);
      Object.assign(dockerAgent, { name, updatedAt: new Date().toISOString() });
      return scenarioDockerServers(scenario).find(server => server.id === dockerAgent.id) as T;
    }
    if (method === 'PUT' && serverMatch) {
      if (!findServer(serverMatch[1])) serverNotFound();
      return { ...writeServer(JSON.parse(typeof body === 'string' ? body : '{}') as ServerInput, serverMatch[1]) } as T;
    }
    if (method === 'DELETE' && serverMatch) {
      const serverId = serverMatch[1];
      if (!findServer(serverId)) serverNotFound();
      // 백엔드처럼 소속 대상을 종류별로 지운 뒤에 서버를 지운다.
      for (const list of [mockUptimeMonitors, mockObservedServices, mockInfrastructureResources] as { id: string; serverId?: string }[][]) {
        for (let index = list.length - 1; index >= 0; index -= 1) {
          if (list[index].serverId !== serverId) continue;
          mockDirectLogFilters.delete(list[index].id);
          mockDirectApiExclusions.delete(list[index].id);
          list.splice(index, 1);
        }
      }
      mockServers.splice(mockServers.findIndex(server => server.id === serverId), 1);
      return undefined as T;
    }
    if (method === 'POST' && serverMergeMatch) {
      const sourceId = serverMergeMatch[1];
      const { targetServerId, infrastructure } = JSON.parse(typeof body === 'string' ? body : '{}') as { targetServerId?: string; infrastructure?: string };
      if (!targetServerId || targetServerId === sourceId) throw new ApiError('targetServerId is required and must differ from the server', 'VALIDATION_ERROR', 400);
      // 백엔드와 같다(같은 호스트 합치기): Docker 서버도 합치지만 서버에 Docker Collector는 하나다.
      const sourceAgent = dockerAgentOfServer(sourceId);
      const targetAgent = dockerAgentOfServer(targetServerId);
      const target = findServer(targetServerId) ?? (targetAgent && scenarioDockerServers(scenario).find(server => server.id === targetServerId));
      if (!(findServer(sourceId) || sourceAgent) || !target) serverNotFound();
      if (sourceAgent && targetAgent) throw new ApiError('both servers have a Docker Collector', 'SERVER_HAS_TWO_DOCKER', 409);
      if (serverHasInfrastructure(sourceId) && serverHasInfrastructure(targetServerId)) serverHasInfrastructureError();
      const agent = sourceAgent ?? targetAgent;
      const otel = mockInfrastructureResources.find(row => (row.serverId === sourceId || row.serverId === targetServerId) && row.isActive);
      if (agent && otel && (!agent.profile?.capabilities.length || agent.profile.capabilities.includes('infrastructure'))) {
        if (infrastructure === 'docker') otel.isActive = false;
        else if (infrastructure === 'otel') agent.profile = { kind: 'custom', capabilities: (agent.profile?.capabilities.length ? agent.profile.capabilities : ['uptime', 'logs', 'infrastructure', 'api', 'metrics'] as AgentCollectionCapability[]).filter(item => item !== 'infrastructure') };
        else throw new ApiError('choose the infrastructure source: docker or otel', 'INFRASTRUCTURE_SOURCE_REQUIRED', 409);
      }
      if (sourceAgent) mockAgentServer.set(sourceAgent.id, targetServerId);
      for (const row of [...mockUptimeMonitors, ...mockObservedServices, ...mockInfrastructureResources]) {
        if (row.serverId === sourceId) row.serverId = targetServerId;
      }
      const sourceIndex = mockServers.findIndex(server => server.id === sourceId);
      if (sourceIndex !== -1) mockServers.splice(sourceIndex, 1);
      target.updatedAt = new Date().toISOString();
      return { ...target } as T;
    }
    if (method === 'DELETE' && uptimeMatch) {
      const index = mockUptimeMonitors.findIndex(({ id }) => id === uptimeMatch[1]);
      if (index !== -1) mockUptimeMonitors.splice(index, 1);
      return undefined as T;
    }
    // POST /agents — create a pending agent (no services yet → pending card)
    if (method === 'POST' && endpoint === '/agents') {
      let name = 'new-service';
      let profile: AgentProfile;
      let serverId: string | undefined;
      let infrastructure: string | undefined;
      try {
        const parsed = JSON.parse(typeof body === 'string' ? body : '{}') as { name?: unknown; profile?: AgentProfile; serverId?: string; infrastructure?: string };
        if (parsed?.name) name = String(parsed.name);
        profile = normalizeMockAgentProfile(parsed.profile);
        serverId = parsed.serverId;
        infrastructure = parsed.infrastructure;
      } catch { /* keep default */ }
      profile ??= normalizeMockAgentProfile();
      const id = `agent_mock_${Date.now()}`;
      const now = new Date().toISOString();
      // 기존 서버에 설치한다(ADR 0012). 서버당 Docker Collector는 하나, 인프라를 수집할 Collector도 하나다.
      const server = serverId ? findServer(serverId) : undefined;
      if (serverId && !server) throw new ApiError('server not found', 'VALIDATION_ERROR', 400);
      if (serverId && dockerAgentOfServer(serverId)) throw new ApiError('server has a Docker Collector', 'SERVER_HAS_DOCKER', 409);
      const otel = serverId ? activeOtelOn(serverId) : [];
      if (otel.length > 0 && collectsHostMetrics({ id, name, profile, lastSeenAt: now, createdAt: now, updatedAt: now })) {
        if (infrastructure === 'docker') otel.forEach(row => { row.isActive = false; });
        else if (infrastructure === 'otel') profile = withoutHostMetrics({ id, name, profile, lastSeenAt: now, createdAt: now, updatedAt: now });
        else infrastructureSourceRequired();
      }
      mockAgents.push({ id, name, profile, lastSeenAt: now, createdAt: now, updatedAt: now });
      if (serverId) mockAgentServer.set(id, serverId);
      return {
        id,
        name,
        profile,
        joinCode: `evup_join_${randomHex(16)}`,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      } as T;
    }
    // POST /agents/:id/join-code — replace the short-lived installer code
    if (method === 'POST' && /^\/agents\/[^/]+\/join-code$/.test(endpoint)) {
      return {
        joinCode: `evup_join_${randomHex(16)}`,
        expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      } as T;
    }
    // POST /agents/:id/rotate-key — issue a fresh key
    if (method === 'POST' && /^\/agents\/[^/]+\/rotate-key$/.test(endpoint)) {
      return { apiKey: `evup_svc_${randomHex(24)}` } as T;
    }
    // DELETE /agents/:id — remove the agent so its card disappears
    const delMatch = endpoint.match(/^\/agents\/([^/]+)$/);
    if (method === 'DELETE' && delMatch) {
      const idx = mockAgents.findIndex(a => a.id === delMatch[1]);
      if (idx !== -1) mockAgents.splice(idx, 1);
      return null as T;
    }
    // DELETE /agents/:id/services/:key — remove one service card
    const svcDelMatch = endpoint.match(/^\/agents\/([^/]+)\/services\/([^/]+)$/);
    if (method === 'DELETE' && svcDelMatch) {
      const key = decodeURIComponent(svcDelMatch[2]);
      const idx = mockAgentServicesFlat.findIndex(s => s.agentId === svcDelMatch[1] && s.key === key);
      if (idx !== -1) mockAgentServicesFlat.splice(idx, 1);
      return null as T;
    }
    // PUT /agents/:id/services/:key/log-filter — echo the saved levels
    if (method === 'PUT' && /^\/agents\/[^/]+\/services\/[^/]+\/log-filter$/.test(endpoint)) {
      let levels: string[] = [];
      try {
        const parsed = JSON.parse(typeof body === 'string' ? body : '{}');
        if (Array.isArray(parsed?.levels)) levels = parsed.levels.map(String);
      } catch { /* keep empty */ }
      return { levels } as T;
    }
    missingRoute(method, endpoint);
  }

  // /traces/:traceId
  if (endpoint === '/servers') return scenarioServers(scenario).map(withMaintenance) as T;
  if (endpoint === '/servers?include=docker') {
    return [...scenarioServers(scenario), ...scenarioDockerServers(scenario)].sort((a, b) => a.name.localeCompare(b.name)).map(withMaintenance) as T;
  }
  const serverDetailMatch = endpoint.match(/^\/servers\/([^/?]+)$/);
  if (serverDetailMatch) return withMaintenance([...scenarioServers(scenario), ...scenarioDockerServers(scenario)].find(server => server.id === serverDetailMatch[1]) ?? serverNotFound()) as T;
  if (endpoint === '/infrastructure-resources') {
    const agentResources: InfrastructureResource[] = scenarioAgents(scenario)
      .filter(agent => agent.version && agent.profile?.capabilities.includes('infrastructure'))
      .map(agent => ({
        id: agent.id,
        name: agent.name,
        serverId: agent.serverId,
        adapter: 'everyup-agent',
        isActive: true,
        lastSeenAt: agent.lastSeenAt,
        cpuUsage: mockHostInfo(agent.id).cpu.usage,
        memoryUsage: mockHostInfo(agent.id).memory.usage,
        diskUsage: mockHostInfo(agent.id).disk.usage,
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
      }));
    return [...scenarioInfrastructureResources(scenario), ...agentResources] as T;
  }
  const infrastructureDetailMatch = endpoint.match(/^\/infrastructure-resources\/([^/?]+)$/);
  if (infrastructureDetailMatch) return (scenarioInfrastructureResources(scenario).find(resource => resource.id === infrastructureDetailMatch[1]) ?? null) as T;
  if (endpoint === '/observed-services/metric-catalog') {
    return scenarioObservedServices(scenario)
      .filter(service => service.signals.includes('metrics'))
      .flatMap(service => directMetricHealth(service.id).map(metric => ({
        ...metric, serviceId: service.id,
      })))
      // 컨테이너 메트릭도 같은 판정으로 싣는다(백엔드 GetMetricCatalog와 같다): Docker 서버의 메트릭 탭 ▲.
      .concat(scenarioServices(scenario).flatMap(service => metricHealth(endpointTelemetry(`/agents/${service.agentId}/services/${encodeURIComponent(service.key)}`),
        rule => rule.agentId === service.agentId && rule.serviceKey === service.key).map(metric => ({
        ...metric, serviceId: '', agentId: service.agentId, serviceKey: service.key,
      })))) as T;
  }
  // 앱·컨테이너·Docker Collector 합계의 최근 요청 수. 개요의 API 카드(request-status-summary)와 같은 요청을 센다.
  if (endpoint.startsWith('/observed-services/request-counts?')) {
    const query = endpoint.slice(endpoint.indexOf('?'));
    const count = (target: ApiRequestCount, path: string): ApiRequestCount[] => {
      const rows = endpointRequests(`${path}/request-status-summary${query}`);
      return rows.length ? [{ ...target, count: rows.length, errorCount: mockLatency(rows).errorCount }] : [];
    };
    return [
      ...scenarioObservedServices(scenario).flatMap(app => count({ serviceId: app.id, count: 0, errorCount: 0 }, `/observed-services/${app.id}`)),
      ...scenarioAgents(scenario).flatMap(agent => count({ agentId: agent.id, count: 0, errorCount: 0 }, `/agents/${agent.id}`)),
      ...scenarioServices(scenario).flatMap(service => count({ agentId: service.agentId, serviceKey: service.key, count: 0, errorCount: 0 }, `/agents/${service.agentId}/services/${encodeURIComponent(service.key)}`)),
    ] as T;
  }
  const trafficLogs = endpoint.match(/^\/(?:servers\/[^/]+|observed-services\/[^/]+|agents\/[^/]+\/services\/[^/]+)\/(logs|log-histogram|log-patterns)(?:\?|$)/);
  if (trafficLogs) return mockTrafficLogs(scenario, endpoint, trafficLogs[1]) as T;
  const observedFilterMatch = endpoint.match(/^\/observed-services\/([^/]+)\/log-filter$/);
  if (observedFilterMatch) return { levels: mockDirectLogFilters.get(observedFilterMatch[1]) ?? [] } as T;
  if (/^\/observed-services\/[^/]+\/traces/.test(endpoint)) return scopedTraceList(endpoint) as T;
  if (/\/otel-metrics\/health$/.test(endpoint)) {
    const direct = endpoint.match(/^\/observed-services\/([^/]+)\//)?.[1];
    const docker = endpoint.match(/^\/agents\/([^/]+)\/services\/([^/]+)\//);
    const metrics = direct ? directMetricHealth(direct)
      : metricHealth(endpointTelemetry(endpoint), rule => rule.agentId === docker?.[1] && rule.serviceKey === decodeURIComponent(docker?.[2] ?? ''));
    return { metrics, checkedAt: new Date().toISOString(), freshnessSeconds: 300, ...(docker && { cores: hostCapacity(docker[1]).cores }) } as T;
  }
  if (/^\/observed-services\/[^/]+\/otel-metrics\/query/.test(endpoint)) return demoMetricQuery(endpoint) as T;
  if (/^\/observed-services\/[^/]+\/otel-metrics\/quantiles/.test(endpoint)) return (endpointTelemetry(endpoint) ? telemetryQuantiles(endpointTelemetry(endpoint)!, new URLSearchParams(endpoint.split('?')[1]).get('name') ?? '', new URLSearchParams(endpoint.split('?')[1])) : null) as T;
  if (/^\/observed-services\/[^/]+\/otel-metrics\/points/.test(endpoint)) return (endpointTelemetry(endpoint)?.metricPoints[new URLSearchParams(endpoint.split('?')[1]).get('name') ?? ''] ?? []) as T;
  if (/^\/observed-services\/[^/]+\/otel-metrics/.test(endpoint)) return (endpointTelemetry(endpoint)?.metricNames ?? []) as T;
  const trafficRequests = endpoint.match(/^\/(?:servers|observed-services|agents(?:\/[^/]+\/services)?)\/[^/]+\/(requests|request-overview|request-stats|request-status-summary|request-endpoints|request-errors)(?:\?|$)/)?.[1];
  if (trafficRequests === 'requests') return pageMockRows(endpointRequests(endpoint), endpoint) as T;
  if (trafficRequests === 'request-overview') return { stats: mockRequestStats(endpoint), errors: mockRequestErrors(endpoint), endpoints: mockRequestEndpoints(endpoint) } as T;
  if (trafficRequests === 'request-stats') return mockRequestStats(endpoint) as T;
  if (trafficRequests === 'request-status-summary') return mockRequestStatusSummary(endpoint) as T;
  if (trafficRequests === 'request-endpoints') return mockRequestEndpoints(endpoint) as T;
  if (trafficRequests === 'request-errors') return mockRequestErrors(endpoint) as T;

  const observedApiExclusionsMatch = endpoint.match(/^\/observed-services\/([^/]+)\/api-exclusions$/);
  if (observedApiExclusionsMatch) return { paths: mockDirectApiExclusions.get(observedApiExclusionsMatch[1]) ?? [] } as T;
  const observedDetailMatch = endpoint.match(/^\/observed-services\/([^/?]+)$/);
  if (observedDetailMatch) return (scenarioObservedServices(scenario).find(service => service.id === observedDetailMatch[1]) ?? null) as T;
  if (endpoint.startsWith('/observed-services')) {
    const signal = new URLSearchParams(endpoint.split('?')[1] ?? '').get('signal');
    return scenarioObservedServices(scenario).filter(service => !signal || service.signals.includes(signal as 'logs' | 'metrics' | 'traces')) as T;
  }
  if (endpoint === '/services?type=http,tcp,icmp,push') return scenarioMonitors(scenario) as T;
  if (endpoint === '/services?type=http,tcp,icmp,push&include=checks') return scenarioMonitors(scenario).map(monitor => {
    const activeIncident = monitor.isActive && monitor.status === 'unhealthy' ? monitorIncidents(monitor).find(incident => incident.active) : undefined;
    return { ...monitor, recentChecks: monitorChecks(monitor.id, scenario).slice(0, 10), activeIncident };
  }) as T;
  if (/^\/logs\/summary(?:\?|$)/.test(endpoint)) {
    const query = new URLSearchParams(endpoint.split('?')[1]);
    return mockLogSummary(scenario, query.get('serverId') ?? '', queryWindow(query, Date.now(), '24h')) as T;
  }
  if (/^\/logs\/patterns(?:\?|$)/.test(endpoint)) {
    const query = new URLSearchParams(endpoint.split('?')[1]);
    return mockLogPatterns(scenario, query.get('agentId') ?? '', query.get('serverId') ?? '', queryWindow(query, Date.now(), '24h')) as T;
  }
  if (/^\/metrics\/history\?/.test(endpoint)) {
    const query = new URLSearchParams(endpoint.split('?')[1]);
    const window = queryWindow(query, nowAgent, '24h');
    return Object.fromEntries((query.get('ids') ?? '').split(',').filter(Boolean)
      .map((id) => [id, mockResponseHistory(window, monitorChecks(id, scenario, window)).points])) as T;
  }
  const uptimeDataMatch = endpoint.match(/^\/services\/([^/]+)\/(metrics\/summary|metrics\/history|metrics\/response-history|metrics|uptime|failures|incidents)(?:\?|$)/);
  if (uptimeDataMatch) {
    const data = monitorData.get(uptimeDataMatch[1]);
    const part = uptimeDataMatch[2];
    const checks = monitorChecks(uptimeDataMatch[1], scenario);
    // 장애 중이면 오늘의 체크가 바뀌므로 오늘 막대·90일·30일 수치를 바뀐 체크에서 다시 낸다.
    const today = outageApplies(uptimeDataMatch[1], scenario) ? summarizeChecks(uptimeDataMatch[1], checks) : undefined;
    const history = scenarioMonitorHistory(uptimeDataMatch[1], scenario);
    if (part === 'metrics/summary') return (!checks.length ? null : today && history ? monthSummary(today, history) : data?.summary) as T;
    if (part === 'metrics/history' || part === 'metrics/response-history') {
      const window = queryWindow(new URLSearchParams(endpoint.split('?')[1]), nowAgent, '24h');
      const history = mockResponseHistory(window, monitorChecks(uptimeDataMatch[1], scenario, window));
      return (part === 'metrics/history' ? history.points : history) as T;
    }
    if (part === 'metrics') return checks.slice(0, Number(new URLSearchParams(endpoint.split('?')[1]).get('limit') ?? 100)) as T;
    if (part === 'uptime') return (history ?? { percentage: 100, days: [] }) as T;
    if (part === 'failures') return (data?.failures ?? []) as T;
    const monitor = scenarioMonitors(scenario).find(({ id }) => id === uptimeDataMatch[1]);
    return (monitor ? monitorIncidents(monitor) : data?.incidents ?? []) as T;
  }
  const uptimeDetailMatch = endpoint.match(/^\/services\/([^/?]+)$/);
  if (uptimeDetailMatch) {
    const monitor = mockUptimeMonitors.find(({ id }) => id === uptimeDetailMatch[1]);
    return (scenarioMonitors(scenario).find(({ id }) => id === uptimeDetailMatch[1]) ?? (monitor ? snapshot(monitor) : null)) as T;
  }
  const traceMatch = endpoint.match(/^\/traces\/([^/?]+)/);
  if (traceMatch) {
    const traceId = decodeURIComponent(traceMatch[1]);
    let found: TraceDetail | undefined;
    for (const key of telemetryBuilders.keys()) if ((found = telemetryOf(key)?.traces.find(trace => trace.traceId === traceId))) break;
    return (found ?? {
      traceId,
      spans: [],
      logs: [],
      apiRequests: [],
    }) as T;
  }

  // /incidents/timeline — cross-target outage history for the overview.
  // Mirrors the real merge: uptime episodes carry a message, Docker ones do not,
  // and direct-connection services are absent because they keep no history.
  if (endpoint.startsWith('/incidents/timeline')) return scenarioTimeline(scenario) as T;
  // /agents/services/all — must come before /agents/:id/services
  if (endpoint === '/agents/services/all') return scenarioServices(scenario) as T;
  // /agents/:agentId/key
  if (/^\/agents\/[^/]+\/key$/.test(endpoint))
    return { apiKey: 'evup_svc_3f9c4a1b8e3d6f0a5c7b9d2e4f6a8c0b1d3e5f7a9c2b4d6e', available: true } as T;
  // /agents/:agentId/services/:key/log-filter
  if (/^\/agents\/[^/]+\/services\/[^/]+\/log-filter$/.test(endpoint))
    return { levels: ['error', 'warn', 'info'] } as T;
  // /agents/:agentId/services/:key/traces
  if (/^\/agents\/[^/]+\/services\/[^/]+\/traces/.test(endpoint))
    return scopedTraceList(endpoint) as T;
  if (/^\/agents\/[^/]+\/services\/[^/]+\/otel-metrics\/query/.test(endpoint)) return demoMetricQuery(endpoint) as T;
  // /agents/:agentId/services/:key/otel-metrics/quantiles?name=...
  if (/^\/agents\/[^/]+\/services\/[^/]+\/otel-metrics\/quantiles/.test(endpoint))
    return (endpointTelemetry(endpoint) ? telemetryQuantiles(endpointTelemetry(endpoint)!, new URLSearchParams(endpoint.split('?')[1]).get('name') ?? '', new URLSearchParams(endpoint.split('?')[1])) : null) as T;
  // /agents/:agentId/services/:key/otel-metrics/points?name=...
  if (/^\/agents\/[^/]+\/services\/[^/]+\/otel-metrics\/points/.test(endpoint))
    return (endpointTelemetry(endpoint)?.metricPoints[new URLSearchParams(endpoint.split('?')[1]).get('name') ?? ''] ?? []) as T;
  // /agents/:agentId/services/:key/otel-metrics
  if (/^\/agents\/[^/]+\/services\/[^/]+\/otel-metrics/.test(endpoint))
    return (endpointTelemetry(endpoint)?.metricNames ?? []) as T;
  // /agents/:agentId/services/:key/history · response-history
  if (/^\/agents\/[^/]+\/services\/[^/]+\/history/.test(endpoint)) return serviceHistory(endpoint, scenario).points as T;
  if (/^\/agents\/[^/]+\/services\/[^/]+\/response-history/.test(endpoint)) return serviceHistory(endpoint, scenario) as T;
  // /agents/:agentId/services/:key/uptime
  if (/^\/agents\/[^/]+\/services\/[^/]+\/uptime/.test(endpoint)) return serviceUptime(endpoint, scenario) as T;
  // /agents/:agentId/services/:key/events
  if (/^\/agents\/[^/]+\/services\/[^/]+\/events/.test(endpoint)) return mockAgentEvents.filter(row => row.agentId === endpoint.split('/')[2] && row.serviceName === endpointTelemetry(endpoint)?.logs[0]?.serviceName) as T;
  // /agents/:agentId/services
  const agentServicesMatch = endpoint.match(/^\/agents\/([^/]+)\/services(?:\?|$)/);
  if (agentServicesMatch) {
    const requestedAgentId = decodeURIComponent(agentServicesMatch[1]);
    return scenarioServices(scenario).filter((service) => service.agentId === requestedAgentId) as T;
  }
  // /agents/:agentId/deploys
  if (/^\/agents\/[^/]+\/deploys/.test(endpoint)) {
    const query = new URLSearchParams(endpoint.split('?')[1] ?? '');
    const [key, from, to] = [query.get('key'), query.get('from'), query.get('to')];
    return mockDeploys.filter(row => row.agentId === endpoint.split('/')[2] && (!key || row.targetKey === key) && (!from || Date.parse(row.time) >= Date.parse(from)) && (!to || Date.parse(row.time) <= Date.parse(to))
      && (row.type !== 'restart' || (query.has('restarts') && scenario !== 'normal'))).map(row => row.type === 'restart' ? { ...row, time: fixtureTime(row.time) } : row) as T;
  }
  // /agents/:agentId/container-usage — 모든 컨테이너의 CPU와 메모리를 한 번에
  if (/^\/agents\/[^/]+\/container-usage(?:\?|$)/.test(endpoint)) {
    const agentId = endpoint.split('/')[2];
    const query = endpoint.split('?')[1];
    const window = query ? queryWindow(new URLSearchParams(query), Date.now()) : undefined;
    const steps = window && usageSteps(window);
    return { ...hostCapacity(agentId), ...(steps && { from: steps.from, stepSeconds: steps.step / 1000 }), containers: scenarioServices(scenario).filter(service => service.agentId === agentId)
      .map(service => ({ serviceName: service.name, cpu: mockUsageLine(service, 'cpu', window), memory: mockUsageLine(service, 'memory', window) })) } as T;
  }
  // /agents/:agentId/services/:key/usage
  const usageMatch = endpoint.match(/^\/agents\/([^/]+)\/services\/([^/?]+)\/usage/);
  if (usageMatch) {
    const service = scenarioServices(scenario).find(row => row.agentId === usageMatch[1] && row.key === decodeURIComponent(usageMatch[2]));
    const window = queryWindow(new URLSearchParams(endpoint.split('?')[1]), Date.now());
    const [cpu, memory] = (['cpu', 'memory'] as const).map((name) => service ? usageSamples(service, name, window) : []);
    return { ...hostCapacity(usageMatch[1]), stepSeconds: sampleTimes(...window).step / 1000, summary: { cpu: usageTotal(cpu), memory: usageTotal(memory) }, cpu, memory } as T;
  }
  // /agents/:agentId/uptime — project-level rollup
  if (/^\/agents\/[^/]+\/uptime/.test(endpoint)) return agentUptime(endpoint, scenario) as T;
  // /agents/:agentId/incidents
  if (/^\/agents\/[^/]+\/incidents/.test(endpoint)) {
    const query = new URLSearchParams(endpoint.split('?')[1] ?? '');
    const [from, to] = query.has('from') ? queryWindow(query, Date.now()) : [0, Infinity];
    return mockAgentIncidents
      .filter(row => row.agentId === endpoint.split('/')[2] && (scenario !== 'normal' || !row.active))
      .map(row => ({ ...row, startedAt: fixtureTime(row.startedAt), endedAt: row.endedAt ? fixtureTime(row.endedAt) : undefined }))
      .filter(row => Date.parse(row.startedAt) <= to && Date.parse(row.endedAt ?? new Date().toISOString()) >= from) as T;
  }
  // /agents/:agentId/metric-containers — 앱이 메트릭을 보낸 컨테이너. Docker Collector가 스스로 보내는 container.*는 세지 않는다.
  if (/^\/agents\/[^/]+\/metric-containers$/.test(endpoint)) return scenarioServices(scenario)
    .filter(service => service.agentId === endpoint.split('/')[2] && telemetryOf(`${service.agentId}/${service.key}`)?.metricNames.some(metric => !metric.metricName.startsWith('container.')))
    .map(service => service.name) as T;
  // /agents
  if (endpoint.startsWith('/agents')) return scenarioAgents(scenario) as T;

  // 첫 시작(empty)은 채널·이력이 없고 규칙은 시드되는 시스템 규칙 하나다(A-20).
  if (endpoint.startsWith('/notifications/health')) return (scenario === 'empty' ? [] : mockChannelHealth(scenario)) as T;
  if (endpoint.startsWith('/notifications')) return (scenario === 'empty' ? mockChannels.filter(channel => createdInSession.has(channel.id)) : mockChannels).map(channel => ({ ...channel })) as T;

  // /hosts/:id/system/info
  if (/^\/hosts\/[^/]+\/system\/info$/.test(endpoint)) return mockHostInfo(endpoint.split('/')[2]) as T;
  // /hosts/:id/system/metrics
  if (/^\/hosts\/[^/]+\/system\/metrics/.test(endpoint)) return mockHostMetrics(endpoint.split('/')[2], endpoint) as T;

  const alertRuleMatch = endpoint.match(/^\/alert-rules\/([^/?]+)$/);
  if (alertRuleMatch) {
    const id = decodeURIComponent(alertRuleMatch[1]);
    const rule = mockAlertRules.find(row => row.id === id);
    return (rule ? { ...rule } : null) as T;
  }
  if (endpoint === '/alert-rules') {
    const firing = firingRules(scenario), history = scenarioHistory(scenario);
    return (scenario === 'empty' ? mockAlertRules.filter(rule => rule.isSystem || createdInSession.has(rule.id)) : mockAlertRules)
      .map(rule => ({ ...rule, firingSince: rule.isEnabled ? firing[rule.id] : undefined,
        // 규칙 탭의 `최근 발동`은 발송 이력의 가장 최근 행과 같다(이력은 최신순).
        lastTriggeredAt: history.find(row => row.ruleId === rule.id)?.createdAt })) as T;
  }

  if (endpoint.startsWith('/notification-history')) {
    const query = new URLSearchParams(endpoint.split('?')[1]);
    const rows = scenarioHistory(scenario).filter(row =>
      (!query.get('channel_id') || row.channelId === query.get('channel_id'))
      && (!query.get('alert_type') || query.get('alert_type')!.split(',').includes(row.alertType))
      && (!query.get('status') || row.status === query.get('status'))
      && (!query.get('q') || row.message.toLowerCase().includes(query.get('q')!.toLowerCase()))
      && (!query.get('from') || row.createdAt >= query.get('from')!)
      && (!query.get('to') || row.createdAt <= query.get('to')!));
    const { data: items, total } = pageMockRows(rows, endpoint);
    return { items, total, limit: Number(query.get('limit') ?? 100), offset: Number(query.get('offset') ?? 0) } as T;
  }

  if (endpoint.startsWith('/settings')) return mockSettings() as T;

  missingRoute(method, endpoint);
}
