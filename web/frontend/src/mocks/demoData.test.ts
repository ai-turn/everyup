import { expect, test } from 'vitest';
import { mockRouter } from '../services/mockRouter';
import type {
  AgentEvent, AgentIncident, AgentServiceFlat, AlertRule, ApiRequest, ApiRequestStats, ApiRequestStatusSummary, InfrastructureResource, LogEntry, LogPattern,
  LogServiceSummary, MetricQueryResult, NotificationHistoryResponse, ObservedService, OtelHistogramQuantiles,
  OtelMetricName, ServiceHistoryPoint, ServiceUptimeDay, TraceDetail, TraceSummary, UptimeMonitor, UptimeMonitorMetric,
} from '../services/api';

// 데모 mock의 응답끼리 서로 맞는지 본다. 화면은 e2e(demo-data.spec.ts, first-visit-fixes.spec.ts)가 본다.

test('demo telemetry stays inside its service and summaries match the rows', () => {
  const services = mockRouter<ObservedService[]>('/observed-services');
  const summaries = mockRouter<LogServiceSummary[]>('/logs/summary');
  const patterns = mockRouter<LogPattern[]>('/logs/patterns');
  const allTraceIds = new Set<string>();
  for (const service of services) {
    const base = `/observed-services/${service.id}`;
    const logs = mockRouter<{ data: LogEntry[]; total: number }>(`${base}/logs?limit=1000`).data;
    // 요약과 패턴은 최근 24시간이다.
    const day = new Date(Date.now() - 24 * 3_600_000).toISOString();
    expect(logs.every(log => log.serviceId === service.id && log.serviceName === service.name)).toBe(true);
    expect(new Set(logs.map(log => log.id)).size).toBe(logs.length);
    if (service.signals.includes('logs')) {
      const summary = summaries.find(row => row.serviceId === service.id)!;
      expect(summary.error).toBe(logs.filter(log => log.level === 'error' && log.createdAt >= day).length);
      for (const pattern of patterns.filter(row => row.serviceId === service.id)) {
        const matched = mockRouter<{ total: number }>(`${base}/logs?from=${day}&fingerprint=${encodeURIComponent(pattern.fingerprint)}`);
        expect(matched.total).toBe(pattern.count);
      }
    }
    const requests = mockRouter<{ data: ApiRequest[]; total: number }>(`${base}/requests?limit=200`);
    // 지난주 비교 요청도 있어 한 페이지보다 많다. 전체 통계는 모든 페이지의 원본과 비교한다.
    for (let offset = requests.data.length; offset < requests.total; offset += 200) {
      requests.data.push(...mockRouter<{ data: ApiRequest[] }>(`${base}/requests?limit=200&offset=${offset}`).data);
    }
    expect(requests.data).toHaveLength(requests.total);
    const status = mockRouter<ApiRequestStatusSummary>(`${base}/request-status-summary`);
    expect(status.count2xx + status.count3xx + status.count4xx + status.count5xx + status.countOther).toBe(requests.total);
    const stats = mockRouter<ApiRequestStats>(`${base}/request-stats`);
    expect(stats.buckets.reduce((count, bucket) => count + bucket.count, 0)).toBe(requests.total);
    expect(stats.buckets.reduce((count, bucket) => count + bucket.errorCount, 0)).toBe(requests.data.filter(row => row.isError).length);
    const traces = mockRouter<TraceSummary[]>(`${base}/traces`);
    for (const row of traces) {
      expect(allTraceIds.has(row.traceId)).toBe(false);
      allTraceIds.add(row.traceId);
      const trace = mockRouter<TraceDetail>(`/traces/${row.traceId}`);
      expect(trace.spans).toHaveLength(row.spanCount);
      expect(trace.spans.every(span => span.serviceId === service.id && span.serviceName === service.name)).toBe(true);
      expect(trace.logs.every(log => log.serviceId === service.id)).toBe(true);
      expect(trace.apiRequests.every(request => request.serviceId === service.id)).toBe(true);
      for (const log of trace.logs) expect(trace.spans.some(span => span.spanId === log.spanId)).toBe(true);
    }
    for (const metric of mockRouter<OtelMetricName[]>(`${base}/otel-metrics`)) {
      const quantiles = mockRouter<OtelHistogramQuantiles | null>(`${base}/otel-metrics/quantiles?name=${metric.metricName}`);
      if (metric.metricType !== 'histogram') expect(quantiles).toBeNull();
      else {
        expect(quantiles!.p99).toBeGreaterThanOrEqual(quantiles!.p95);
        for (const exemplar of quantiles!.exemplars ?? []) expect(traces.some(trace => trace.traceId === exemplar.traceId)).toBe(true);
      }
    }
  }
  const orders = '/observed-services/observed_mock_orders/requests';
  const first = mockRouter<{ data: ApiRequest[] }>(`${orders}?limit=25`);
  const next = mockRouter<{ data: ApiRequest[] }>(`${orders}?limit=25&offset=25`);
  expect(next.data).toHaveLength(25);
  expect(next.data.every(row => !first.data.some(other => other.id === row.id))).toBe(true);
  const errors = mockRouter<{ data: ApiRequest[] }>(`${orders}?errorsOnly=true`);
  expect(errors.data.length).toBeGreaterThan(0);
  expect(errors.data.every(row => row.isError)).toBe(true);
  expect(mockRouter<{ total: number }>(`${orders}?search=checkout`).total).toBe(0);
});

test('demo monitor details and infrastructure values agree', () => {
  const monitors = mockRouter<UptimeMonitor[]>('/services?type=http,tcp,icmp,push');
  const services = mockRouter<ObservedService[]>('/observed-services');
  const infrastructure = mockRouter<InfrastructureResource[]>('/infrastructure-resources').filter(row => row.adapter === 'otel-collector');
  expect(services.length).toBeGreaterThan(0);
  for (const monitor of monitors.filter(row => row.isActive)) {
    const metrics = mockRouter<UptimeMonitorMetric[]>(`/services/${monitor.id}/metrics`);
    expect(metrics.length).toBeGreaterThan(0);
    expect(metrics.every(row => row.serviceId === monitor.id)).toBe(true);
    const history = mockRouter<{ time: string; total: number }[]>(`/services/${monitor.id}/metrics/history?range=6h`);
    expect(history.length).toBeGreaterThan(0);
    expect(history.every(row => row.time && row.total > 0)).toBe(true);
  }
  for (const resource of infrastructure) {
    const info = mockRouter<{ cpu: { usage: number }; memory: { usage: number }; disk: { usage: number } }>(`/hosts/${resource.id}/system/info`);
    expect(info.cpu.usage).toBe(resource.cpuUsage);
    expect(info.memory.usage).toBe(resource.memoryUsage);
    expect(info.disk.usage).toBe(resource.diskUsage);
  }
  const first = mockRouter<NotificationHistoryResponse>('/notification-history?limit=25');
  const second = mockRouter<NotificationHistoryResponse>('/notification-history?limit=25&offset=25');
  expect(first.items.length + second.items.length).toBe(first.total);
  expect(second.items.every(row => !first.items.some(other => other.id === row.id))).toBe(true);
});

test('every failed request of the ongoing demo incident opens its own trace', () => {
  const base = '/observed-services/observed_mock_orders';
  const failures = mockRouter<{ data: ApiRequest[] }>(`${base}/requests?minStatus=503&maxStatus=503&limit=200`).data.filter(row => row.requestId.includes('incident') && !row.requestId.endsWith('-last-week'));
  expect(failures.length).toBeGreaterThan(5);
  const listed = mockRouter<TraceSummary[]>(`${base}/traces`).map(row => row.traceId);
  for (const request of failures) {
    expect(listed).toContain(request.traceId);
    const trace = mockRouter<TraceDetail>(`/traces/${request.traceId}`);
    expect(trace.apiRequests.map(row => row.id)).toEqual([request.id]);
    expect(trace.spans[0]).toMatchObject({ spanId: request.spanId, durationMs: request.durationMs, attributes: { 'url.path': request.path, 'http.response.status_code': request.statusCode } });
    expect(trace.spans[trace.spans.length - 1].statusMessage).toBe(request.error);
    expect(trace.logs.map(log => [log.level, log.message])).toEqual([['error', `orders-api: ${request.error}`]]);
  }
});

test('the calls of a demo trace run one after another inside the request and last as long as their message says', () => {
  const bases = [
    ...mockRouter<ObservedService[]>('/observed-services').map(app => `/observed-services/${app.id}`),
    ...mockRouter<AgentServiceFlat[]>('/agents/services/all').map(row => `/agents/${row.agentId}/services/${encodeURIComponent(row.key)}`),
  ];
  for (const base of bases) for (const { traceId } of mockRouter<TraceSummary[]>(`${base}/traces`)) {
    const { spans: [root, ...calls], logs } = mockRouter<TraceDetail>(`/traces/${traceId}`);
    let end = root.startUnixNano;
    for (const call of calls) {
      expect(call.startUnixNano, call.name).toBeGreaterThanOrEqual(end);
      end = call.endUnixNano;
      const said = /after (\d+)ms/.exec(call.statusMessage ?? '');
      if (said) expect(call.durationMs).toBe(Number(said[1]));
    }
    expect(end).toBeLessThanOrEqual(root.endUnixNano);
    expect(calls.reduce((sum, call) => sum + call.durationMs, 0)).toBeLessThanOrEqual(root.durationMs);
    // 로그는 3일, 트레이스는 7일 동안 남아 있다.
    if (root.statusCode === 'ERROR' && Date.parse(root.createdAt) > Date.now() - 2.9 * 86_400_000) expect(logs.filter(log => log.level === 'error'), root.name).toHaveLength(1);
  }
});

const endpoint = '/agents/agent_demo_01/services/shop%3Apayment-worker';

test('the ongoing demo outage has failed checks and linked HTTP evidence', () => {
  const points = mockRouter<ServiceHistoryPoint[]>(`${endpoint}/history?range=6h`);
  expect(points.some(point => Date.parse(point.time) >= Date.now() - 6 * 3_600_000 && point.uptimePct < 100)).toBe(true);
  const rows = mockRouter<{ data: ApiRequest[] }>(`${endpoint}/requests?limit=100`).data;
  const request = rows.find(row => row.path === '/api/v1/payments');
  expect(request).toBeDefined();
  expect(request!.isError).toBe(true);
  const trace = mockRouter<TraceDetail>(`/traces/${request!.traceId}`);
  expect(trace.apiRequests.some(row => row.id === request!.id)).toBe(true);
});

test('the first traced timeout log links to a failed operation', () => {
  const rows = mockRouter<{ data: LogEntry[] }>(`${endpoint}/logs?limit=100`).data;
  const error = rows.find(log => log.level === 'error' && log.traceId)!;
  const trace = mockRouter<TraceDetail>(`/traces/${error.traceId}`);
  expect(trace.spans.some(span => span.statusCode === 'ERROR')).toBe(true);
  expect(trace.logs.some(log => log.id === error.id)).toBe(true);
});

test('demo alert history reads like the alerts the backend sends and matches each rule', () => {
  const rules = mockRouter<AlertRule[]>('/alert-rules');
  const rows = mockRouter<NotificationHistoryResponse>('/notification-history?limit=100').items;
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    const rule = rules.find(r => r.id === row.ruleId)!;
    // 내부 표기(`cpu gt 80`)가 아니라 백엔드의 기본 문장이다(alerter/plain.go).
    expect(row.message).not.toBe(rule.name);
    expect(row.message).toMatch(/입니다|했습니다|받았습니다|없습니다|찹니다|^막힌 쿼리 2개, 2분째/); // DB 규칙은 화면의 이유를 그대로 적는다
    expect(row.message).not.toMatch(/에러|지연/);
    expect(row.message).not.toMatch(/\b(gt|gte|lt|lte)\b/);
    // 켜져 있고 그 채널로 보내는 규칙만 발송 기록을 남긴다.
    expect(rule.isEnabled).toBe(true);
    if (rule.channelIds.length) expect(rule.channelIds).toContain(row.channelId);
  }
  for (const rule of rules) {
    const latest = rows.find(row => row.ruleId === rule.id);
    expect(rule.lastTriggeredAt).toBe(latest?.createdAt);
  }
});

test('a metric rule fired exactly when its samples crossed the threshold in the last 24 hours', () => {
  const from = new Date(Date.now() - 24 * 3_600_000).toISOString();
  for (const rule of mockRouter<AlertRule[]>('/alert-rules').filter(row => row.metric === 'otel_metric')) {
    const base = rule.serviceId ? `/observed-services/${rule.serviceId}` : `/agents/${rule.agentId}/services/${encodeURIComponent(rule.serviceKey!)}`;
    const crossed = mockRouter<MetricQueryResult>(`${base}/otel-metrics/query?name=${rule.metricName}&from=${from}`).points.find(point => point.value > rule.threshold);
    const fired = rule.lastTriggeredAt && rule.lastTriggeredAt >= from ? rule.lastTriggeredAt : undefined;
    expect(!!fired, rule.name).toBe(!!crossed);
    if (crossed) expect(Math.abs(Date.parse(fired!) - Date.parse(crossed.createdAt)), rule.name).toBeLessThan(6 * 60_000); // 24시간 조회의 점은 5분 간격이다
  }
});

test('container rollup, response time and events agree with each container', () => {
  const containers = mockRouter<AgentServiceFlat[]>('/agents/services/all');
  for (const agentId of new Set(containers.map(row => row.agentId))) {
    const mine = containers.filter(row => row.agentId === agentId);
    const days = mine.map(row => mockRouter<ServiceUptimeDay[]>(`/agents/${agentId}/services/${encodeURIComponent(row.key)}/uptime?days=90`));
    const rollup = mockRouter<ServiceUptimeDay[]>(`/agents/${agentId}/uptime?days=90`);
    expect(rollup).toHaveLength(90);
    rollup.forEach((day, i) => {
      expect(day.date).toBe(days[0][i].date);
      expect(day.totalChecks - day.healthyChecks).toBe(days.reduce((sum, rows) => sum + rows[i].totalChecks - rows[i].healthyChecks, 0));
    });
    for (const row of mine.filter(service => service.healthy && service.checkType !== 'docker')) {
      const points = mockRouter<ServiceHistoryPoint[]>(`/agents/${agentId}/services/${encodeURIComponent(row.key)}/history?range=24h`).filter(point => point.latencyMs > 0);
      const mean = points.reduce((sum, point) => sum + point.latencyMs, 0) / points.length;
      expect(Math.abs(mean / parseFloat(row.lastLatency!) - 1), row.name).toBeLessThan(0.15);
    }
    const incidents = mockRouter<AgentIncident[]>(`/agents/${agentId}/incidents`);
    // 배너의 경과(outageSec)와 컨테이너 상세의 `장애 지속`이 같은 장애를 말한다.
    for (const row of mine) expect(row.outageSec, row.name).toBe(incidents.find(incident => incident.active && incident.key === row.key)?.durationSec);
    for (const event of mine.flatMap(row => mockRouter<AgentEvent[]>(`/agents/${agentId}/services/${encodeURIComponent(row.key)}/events`))) {
      const at = Date.parse(event.time);
      const times = incidents.filter(row => row.serviceName === event.serviceName).map(row => Date.parse(event.type === 'alert_sent' ? row.startedAt : row.endedAt ?? ''));
      expect(times.some(time => Math.abs(time - at) < 5000), event.message).toBe(true);
    }
  }
});

// 발동 중인 규칙은 실제로 기준을 넘은 규칙이고, 정상 시나리오에는 발동도 그 알림도 없다.
test('firing rules, their incidents and the history tell one story', () => {
  const firing = () => mockRouter<AlertRule[]>('/alert-rules').filter(rule => rule.firingSince);
  const recent = () => mockRouter<NotificationHistoryResponse>('/notification-history?limit=100').items.filter(row => Date.parse(row.createdAt) > Date.now() - 3 * 3_600_000);
  expect(firing().map(rule => rule.id).sort()).toEqual(['db-memory', 'orders-errors', 'preset-container-down', 'preset-db-attention', 'preset-disk-forecast', 'rule_uptime_mock_checkout']);
  for (const rule of firing()) {
    const sent = recent().find(row => row.ruleId === rule.id)!;
    expect(Math.abs(Date.parse(sent.createdAt) - Date.parse(rule.firingSince!)), rule.name).toBeLessThan(10_000);
    // 컨테이너의 장애는 컨테이너 상세가 보인다. 확인하는 화면이 없다.
    if (rule.metric === 'container_down') continue;
    expect(mockRouter<{ rule?: string; targetName: string }>(`/incidents/${sent.incidentId}`).targetName, rule.name).toBeTruthy();
  }
  // 백엔드 평가기처럼 5분 창에 요청이 20건 이상일 때만 판정한다(request_evaluator.go).
  const orders = firing().find(rule => rule.id === 'orders-errors')!;
  const requests = mockRouter<{ data: ApiRequest[] }>('/observed-services/observed_mock_orders/requests?limit=200').data;
  const breachedAt = (at: number) => {
    const rows = requests.filter(row => Date.parse(row.createdAt) <= at && Date.parse(row.createdAt) > at - 5 * 60_000);
    return rows.length >= 20 && rows.filter(row => row.isError).length / rows.length * 100 > orders.threshold;
  };
  const since = Date.parse(orders.firingSince!);
  expect(breachedAt(since - 90_000)).toBe(false);
  for (let at = since; at <= Date.now(); at += 60_000) expect(breachedAt(at)).toBe(true);

  const global = globalThis as { window?: unknown };
  global.window = { sessionStorage: { getItem: () => 'normal' }, location: { search: '' } };
  try {
    expect(firing()).toEqual([]);
    expect(recent().filter(row => row.incidentId)).toEqual([]);
    expect(mockRouter<NotificationHistoryResponse>('/notification-history?limit=100').total).toBeGreaterThan(0);
  } finally { delete global.window; }
});

test('a timeout log agrees with the duration of its trace', () => {
  for (const service of ['shop%3Aapi', 'shop%3Apayment-worker']) {
    const base = `/agents/agent_demo_01/services/${service}`;
    const log = mockRouter<{ data: LogEntry[] }>(`${base}/logs?limit=100`).data.find(row => row.traceId && /after 5000ms/.test(row.message))!;
    const trace = mockRouter<TraceDetail>(`/traces/${log.traceId}`);
    expect(trace.apiRequests.length).toBeGreaterThan(0);
    for (const request of trace.apiRequests) {
      expect(request.durationMs).toBeGreaterThanOrEqual(5000);
      expect(request.statusCode).toBe((log.metadata as { attributes: Record<string, unknown> }).attributes['http.status_code']);
      expect((log.metadata as { attributes: Record<string, unknown> }).attributes['http.route']).toBe(request.pathTemplate);
    }
  }
});
