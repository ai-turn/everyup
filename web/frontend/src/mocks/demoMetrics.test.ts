import { expect, test } from 'vitest';
import { mockRouter } from '../services/mockRouter';
import type { MockScenario } from './demoScenario';
import type { AlertRule, AgentServiceFlat, ContainerServiceUsage, ContainerUsageList, MetricQueryResult, ObservedService, OtelMetricHealth } from '../services/api';

// 서버 메트릭 탭(전체 보기) 데모: 세 서버의 메트릭이 24시간 표본, 기준 초과·복구·이내·미설정, 수집 공백을 모두 보인다. SCENARIOS.md.

function inScenario<T>(scenario: MockScenario, read: () => T): T {
  const global = globalThis as { window?: unknown };
  const previous = global.window;
  global.window = { sessionStorage: { getItem: () => scenario }, location: { search: '' } };
  try { return read(); } finally { global.window = previous; }
}

const over = (value: number, rule: AlertRule) => rule.operator === 'gt' ? value > rule.threshold : rule.operator === 'gte' ? value >= rule.threshold
  : rule.operator === 'lt' ? value < rule.threshold : rule.operator === 'lte' ? value <= rule.threshold : value === rule.threshold;

// 서버의 앱·컨테이너 메트릭마다 `대상/메트릭 → 상태`. 상태는 health(지금)와 24시간 표본(이력)으로 판정한다.
function statuses(serverId: string) {
  const rules = mockRouter<AlertRule[]>('/alert-rules').filter(rule => rule.isEnabled && rule.metric === 'otel_metric');
  const apps = mockRouter<ObservedService[]>('/observed-services').filter(app => app.serverId === serverId && app.signals.includes('metrics'));
  const agent = mockRouter<{ id: string; serverId?: string }[]>('/agents').find(row => row.serverId === serverId);
  const containers = agent ? mockRouter<AgentServiceFlat[]>(`/agents/${agent.id}/services`) : [];
  const targets = [
    ...apps.map(app => ({ name: app.name, base: `/observed-services/${app.id}`, rules: rules.filter(rule => rule.serviceId === app.id) })),
    ...containers.map(row => ({ name: row.name, base: `/agents/${row.agentId}/services/${encodeURIComponent(row.key)}`, rules: rules.filter(rule => rule.agentId === row.agentId && rule.serviceKey === row.key) })),
  ];
  const from = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const result: Record<string, string> = {};
  for (const target of targets) {
    for (const meta of mockRouter<OtelMetricHealth>(`${target.base}/otel-metrics/health`).metrics) {
      const query = mockRouter<MetricQueryResult>(`${target.base}/otel-metrics/query?name=${meta.metricName}&from=${from}`);
      // 24시간 창이 표본으로 차 있다(1시간뿐이던 표본의 회귀 방지).
      expect(Date.parse(query.points[0].createdAt), `${target.name}/${meta.metricName}`).toBeLessThan(Date.now() - 23 * 3_600_000);
      expect(query.pointsTruncated).toBe(false);
      const mine = target.rules.filter(rule => rule.metricName === meta.metricName);
      const hit = query.points.some(point => mine.some(rule => over(point.value, rule)));
      result[`${target.name}/${meta.metricName}`] = meta.breached ? '초과' : !mine.length ? '미설정' : hit ? '복구' : '이내';
    }
  }
  return result;
}

test('the three demo servers show every metric state on the server metrics tab', () => {
  // 일반 서버: 앱 둘.
  expect(statuses('server_mock_batch_host_01')).toEqual({
    'notification-worker/messaging.process.duration': '이내',
    'notification-worker/queue.messages.pending': '미설정',
    'notification-worker/process.memory.usage': '미설정',
    'notification-worker/messaging.client.sent.messages': '미설정',
    'billing-worker/messaging.process.duration': '미설정',
    'billing-worker/queue.messages.pending': '복구',
    'billing-worker/billing.jobs.completed': '미설정',
    'billing-worker/process.memory.usage': '초과',
    'billing-worker/process.cpu.utilization': '이내',
  });
  // Docker 서버: 컨테이너 셋.
  expect(statuses('agent_demo_03')).toMatchObject({
    'jobs/catalog-worker/jvm.memory.used': '이내',
    'jobs/catalog-worker/http.server.request.duration': '미설정',
    'jobs/notification-worker/queue.messages.pending': '초과',
    'redis/redis.memory.used': '복구',
    'redis/redis.clients.connected': '미설정',
  });
  // 혼합 서버: 직접 연결 앱 + 합쳐진 Docker Collector의 컨테이너.
  expect(statuses('server_mock_db_primary_01')).toEqual({
    'catalog-worker/http.server.request.duration': '초과',
    'catalog-worker/jvm.memory.used': '미설정',
    'catalog-worker/http.server.active_requests': '이내',
    'db/pgbouncer/pgbouncer.pools.client.active': '미설정',
    'db/pgbouncer/pgbouncer.pools.client.waiting': '복구',
    'db/pgbouncer/process.memory.usage': '미설정',
    'db/pgbouncer/container.cpu.usage': '미설정',
    'db/pgbouncer/container.memory.usage': '미설정',
    'db/backup-runner/backup.duration': '미설정',
    'db/backup-runner/backup.bytes.written': '미설정',
    'db/backup-runner/process.cpu.utilization': '미설정',
    'db/backup-runner/container.cpu.usage': '미설정',
    'db/backup-runner/container.memory.usage': '미설정',
  });
  // normal 시나리오: 지금 넘은 메트릭이 없고, 지난 복구는 남는다.
  const calm = inScenario('normal', () => ({ ...statuses('server_mock_batch_host_01'), ...statuses('agent_demo_03'), ...statuses('server_mock_db_primary_01') }));
  expect(Object.entries(calm).filter(([, state]) => state === '초과')).toEqual([]);
  expect(calm['billing-worker/queue.messages.pending']).toBe('복구');
});

test('health agrees with the samples: last received, fresh series and the stopped metric', () => {
  const health = mockRouter<OtelMetricHealth>('/observed-services/observed_mock_catalog/otel-metrics/health').metrics;
  for (const meta of health) {
    const { points } = mockRouter<MetricQueryResult>(`/observed-services/observed_mock_catalog/otel-metrics/query?name=${meta.metricName}`);
    expect(meta.lastAt).toBe(points[points.length - 1].createdAt);
    expect(meta.lastReceivedAt).toBe(meta.lastAt);
  }
  // attention: JVM 메모리는 7분째 수신이 없어 지금 시리즈가 없다. normal에서는 계속 들어온다.
  const jvm = health.find(meta => meta.metricName === 'jvm.memory.used')!;
  expect(Date.now() - Date.parse(jvm.lastAt)).toBeGreaterThan(6 * 60_000);
  expect(jvm.freshSeries).toBe(0);
  expect(health.find(meta => meta.metricName === 'http.server.request.duration')!.freshSeries).toBe(2);
  const calm = inScenario('normal', () => mockRouter<OtelMetricHealth>('/observed-services/observed_mock_catalog/otel-metrics/health').metrics);
  expect(calm.find(meta => meta.metricName === 'jvm.memory.used')!.freshSeries).toBe(1);
});

test('one demo metric has a collection gap of one to two hours', () => {
  const from = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { points } = mockRouter<MetricQueryResult>(`/observed-services/observed_mock_billing/otel-metrics/query?name=process.cpu.utilization&from=${from}`);
  const times = points.map(point => Date.parse(point.createdAt));
  const widest = Math.max(...times.slice(1).map((t, i) => t - times[i]));
  expect(widest).toBeGreaterThanOrEqual(60 * 60_000);
  expect(widest).toBeLessThanOrEqual(125 * 60_000);
});

test('containers use less than their server, and no more than their limits', () => {
  for (const scenario of ['attention', 'normal'] as const) inScenario(scenario, () => {
    for (const agentId of ['agent_demo_01', 'agent_demo_03', 'agent_demo_04']) {
      const { points } = mockRouter<{ points: { cpu: number; memUsage: number }[] }>(`/hosts/${agentId}/system/metrics?range=24h`);
      const services = mockRouter<AgentServiceFlat[]>(`/agents/${agentId}/services`);
      const usage = services.map(row => mockRouter<ContainerServiceUsage>(`/agents/${agentId}/services/${encodeURIComponent(row.key)}/usage?range=24h`));
      const highest = (samples: ContainerServiceUsage['cpu']) => Math.max(...samples.map(([, value]) => value));
      const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
      // 컨테이너마다 가장 높던 값을 더해도 서버의 가장 낮던 값보다 작다: 어느 시각에도 어긋나지 않는다.
      expect(sum(usage.map(row => highest(row.cpu))), `${scenario} ${agentId}`).toBeLessThan(Math.min(...points.map(point => point.cpu)) / 100 * usage[0].cores);
      expect(sum(usage.map(row => highest(row.memory))), `${scenario} ${agentId}`).toBeLessThan(Math.min(...points.map(point => point.memUsage)) / 100 * usage[0].memoryTotal);
      services.forEach((row, i) => {
        expect(highest(usage[i].cpu), row.name).toBeLessThanOrEqual(row.cpuLimit ?? Infinity);
        expect(highest(usage[i].memory), row.name).toBeLessThanOrEqual(row.memoryLimit ?? Infinity);
      });
    }
  });
});

test('every container list of the demo has CPU and memory without gaps', () => {
  for (const agentId of ['agent_demo_01', 'agent_demo_03', 'agent_demo_04', 'agent_demo_05']) {
    const usage = mockRouter<ContainerUsageList>(`/agents/${agentId}/container-usage`);
    expect(usage.cores).toBeGreaterThan(0);
    expect(usage.containers.length).toBe(mockRouter<AgentServiceFlat[]>(`/agents/${agentId}/services`).length);
    for (const row of usage.containers) for (const line of [row.cpu!, row.memory!]) {
      expect(line.now, row.serviceName).toBeGreaterThan(0);
      expect(line.values.filter(value => value === null).length, row.serviceName).toBeLessThanOrEqual(1);
    }
  }
  // Docker Collector가 스스로 보내는 값만 있는 컨테이너는 메트릭 탭의 대상이 아니다.
  expect(mockRouter<string[]>('/agents/agent_demo_03/metric-containers')).toContain('redis');
});
