import { describe, expect, it, test } from 'vitest';
import type { AgentServiceFlat, ApiRequestCount, ConnectedAgent, DatabaseStatus, InfrastructureResource, LogServiceSummary, ObservedService, ObservedServiceMetricName, Server, UptimeMonitor } from '../../services/api';
import { appCapabilityState, buildServerRows, capabilityLabel, capabilityUnverified, hasTargets, infrastructurePanelStatus, matchServerTargets, mergeRules, type ServerRow } from './serverStatus';

// 서버·Docker 통합 1단계(ADR 0012): Docker 환경은 같은 ID의 서버다. 화면은 2단계에서 바뀌고, 여기서는 데이터를 묶는 규칙만 본다.
const at = '2026-11-22T00:00:00Z';
const server = (id: string, name: string): Server => ({ id, name, createdAt: at, updatedAt: at });
const agent = (id: string, name: string): ConnectedAgent => ({ id, name, serverId: id, version: '0.3.0', lastSeenAt: new Date().toISOString(), createdAt: at, updatedAt: at });

const direct = server('srv-1', 'web-01');
const dockerServer = server('agent_1', 'prod-server');
const environment = agent('agent_1', 'prod-server');

test('a Docker server carries its Docker Collector, matched by serverId', () => {
  const rows = buildServerRows({ servers: [direct, dockerServer], monitors: [], apps: [], infrastructure: [], agents: [environment] });
  const docker = rows.find((row) => row.server.id === 'agent_1')!;
  expect(docker.targets.docker?.id).toBe('agent_1');
  // 대상이 Docker Collector뿐이어도 "연결한 대상 없음"이 아니다.
  expect(hasTargets(docker.targets)).toBe(true);
  expect(rows.find((row) => row.server.id === 'srv-1')!.targets.docker).toBeUndefined();
});

test('without the Docker list the rows are the direct servers as before', () => {
  const rows = buildServerRows({ servers: [direct], monitors: [], apps: [], infrastructure: [] });
  expect(rows).toHaveLength(1);
  expect(rows[0].targets.docker).toBeUndefined();
  expect(hasTargets(rows[0].targets)).toBe(false);
});

// 아래는 e2e(servers-status·servers-infrastructure·servers-manage)에서 옮긴 판정과 문구다. 화면 배선(원인 링크, 탭의 점)은
// servers-status의 "metric over its threshold" e2e가 대표로 본다.
const app = (id: string, name: string, serverId: string, changes: Partial<ObservedService> = {}): ObservedService =>
  ({ id, name, serverId, signals: ['logs'], isActive: true, lastSeenAt: new Date().toISOString(), createdAt: at, updatedAt: at, ...changes });
const probe = (id: string, serverId: string, changes: Partial<UptimeMonitor> = {}) =>
  ({ id, name: id, serverId, type: 'http', url: 'https://x.test', interval: 30, isActive: true, status: 'healthy', ...changes }) as UptimeMonitor;
const host = (changes: Partial<InfrastructureResource> = {}) =>
  ({ id: 'r1', name: 'web-01', serverId: 'srv-1', isActive: true, adapter: 'otel-collector', lastSeenAt: new Date().toISOString(), createdAt: at, updatedAt: at, ...changes }) as InfrastructureResource;
const rowOf = (rows: ServerRow[], id: string) => rows.find((row) => row.server.id === id)!;

describe('server state and cause', () => {
  const servers = [server('mixed', 'mixed-01'), server('paused', 'paused-01'), server('empty', 'empty-01'), server('apps', 'apps-01'), server('down', 'down-01')];
  const rows = buildServerRows({
    servers, infrastructure: [],
    monitors: [
      probe('Storefront', 'mixed'), probe('Old cron', 'mixed', { isActive: false, status: 'unhealthy' }),
      probe('Nightly job', 'paused', { isActive: false }),
      probe('Search API', 'down', { status: 'unhealthy', activeIncident: { source: 'uptime', targetName: 'Search API', targetPath: '', startedAt: at, durationSec: 300, active: true } }),
    ],
    apps: [app('a-ok', 'orders-api', 'apps'), app('a-wait', 'billing-api', 'apps', { lastSeenAt: undefined })],
  });

  it('lets a healthy target outweigh a paused one', () => {
    expect(rowOf(rows, 'mixed')).toMatchObject({ state: 'healthy', cause: undefined });
  });

  it('says why an idle server is idle, linking the target only when there is one', () => {
    expect(rowOf(rows, 'paused')).toMatchObject({ state: 'idle', cause: { text: 'Nightly job 일시정지', to: '/servers/paused/monitors/Nightly%20job' } });
    // 대상이 없는 서버는 연결 줄(`연결한 대상 없음`)이 까닭을 말하므로 원인을 겹쳐 두지 않는다.
    expect(rowOf(rows, 'empty')).toMatchObject({ state: 'idle', cause: undefined });
  });

  it('needs attention for an app still waiting for data, and names an outage with its duration', () => {
    expect(rowOf(rows, 'apps')).toMatchObject({ state: 'warn', cause: { text: 'billing-api 수신 대기' } });
    expect(rowOf(rows, 'down')).toMatchObject({ state: 'error', cause: { text: 'Search API 응답 없음, 5분째' } });
  });

  it('sorts outages first, then attention, idle and healthy', () => {
    expect(rows.map((row) => row.server.id)).toEqual(['down', 'apps', 'empty', 'paused', 'mixed']);
  });

  it('does not call a server healthy when the list that holds its outage could not be reloaded', () => {
    const input = { servers: [direct], apps: [], infrastructure: [host()], monitors: [probe('Checkout', 'srv-1', { status: 'unhealthy' })] };
    expect(buildServerRows(input)[0].state).toBe('error');
    expect(buildServerRows({ ...input, stale: { monitors: true } })[0]).toMatchObject({ state: 'idle', cause: { text: '업타임 확인 불가' } });
  });
});

describe('metric thresholds', () => {
  const fresh = new Date().toISOString();
  const rows = buildServerRows({
    servers: [server('metrics', 'metrics-01'), server('quiet', 'quiet-01')], monitors: [], infrastructure: [],
    apps: [app('m-app', 'billing-api', 'metrics', { signals: ['logs', 'metrics'] }), app('q-app', 'search-api', 'quiet', { signals: ['metrics'] })],
    metricCatalog: [
      { serviceId: 'm-app', metricName: 'http.server.request.duration', metricType: 'histogram', unit: 's', lastAt: fresh, lastReceivedAt: fresh, breached: true },
      { serviceId: 'q-app', metricName: 'jvm.memory.used', metricType: 'gauge', unit: 'By', lastAt: fresh, lastReceivedAt: fresh },
    ] as ObservedServiceMetricName[],
  });
  const metrics = rowOf(rows, 'metrics');

  it('makes the server of an app with a breached metric need attention, ahead of healthy servers', () => {
    expect(rows.map((row) => row.server.id)).toEqual(['metrics', 'quiet']);
    expect(metrics).toMatchObject({ state: 'warn', cause: { text: 'billing-api 응답 시간 기준 초과', to: '/servers/metrics/apps/m-app?tab=metrics' } });
  });

  it('marks only the metrics capability, since logs only say whether data arrives', () => {
    expect(metrics.capabilities).toMatchObject({ metrics: 'warn', logs: 'healthy' });
    expect(capabilityLabel(metrics, 'metrics', 'warn')).toBe('기준 초과');
    expect(capabilityLabel(metrics, 'logs', 'healthy')).toBe('수집 중');
    const billing = metrics.targets.apps[0];
    expect(appCapabilityState(metrics, 'metrics', billing)).toEqual({ state: 'warn', label: '기준 초과' });
    expect(appCapabilityState(metrics, 'logs', billing)).toEqual({ state: 'healthy', label: '수집 중' });
    expect(appCapabilityState(rowOf(rows, 'quiet'), 'metrics', app('w', 'w', 'quiet', { lastSeenAt: undefined }))).toEqual({ state: 'warn', label: '수신 대기' });
  });

  it('ignores a breached metric of an app whose metrics are not connected', () => {
    const fresh = new Date().toISOString();
    const [row] = buildServerRows({
      servers: [server('logs', 'logs-01')], monitors: [], infrastructure: [], apps: [app('l-app', 'catalog-api', 'logs')],
      metricCatalog: [{ serviceId: 'l-app', metricName: 'x', metricType: 'gauge', unit: '', lastAt: fresh, lastReceivedAt: fresh, breached: true }] as ObservedServiceMetricName[],
    });
    expect(row).toMatchObject({ state: 'healthy', breachedApps: [] });
  });

  it('finds a server by the metric names of its apps and shows the matching metric', () => {
    const catalog = [{ serviceId: 'q-app', metricName: 'jvm.memory.used' }] as ObservedServiceMetricName[];
    const [match] = matchServerTargets(rowOf(rows, 'quiet'), 'jvm.memory', catalog)!;
    expect(match).toMatch(/^search-api /);
    expect(matchServerTargets(rowOf(rows, 'metrics'), 'jvm.memory', catalog)).toBeNull();
    expect(matchServerTargets(rowOf(rows, 'quiet'), 'quiet', catalog)).toEqual([]);
  });
});

// 기준은 개요의 API 카드와 같다(judgeRecent): 최근 10분의 요청 20건 이상, 오류율 20% 이상.
describe('API error rate', () => {
  const orders = app('orders', 'orders-api', 'api', { signals: ['traces', 'metrics'] });
  const base = { servers: [server('api', 'api-01')], monitors: [], infrastructure: [], apps: [orders] };
  const judge = (count: number, errorCount: number, changes: Partial<Parameters<typeof buildServerRows>[0]> = {}) =>
    buildServerRows({ ...base, requestCounts: [{ serviceId: 'orders', count, errorCount }], ...changes })[0];

  it('makes the server need attention at the threshold, and links the requests tab of the app', () => {
    const row = judge(73, 30);
    expect(row).toMatchObject({ state: 'warn', apiErrorApps: ['orders'], capabilities: { api: 'warn', metrics: 'healthy' },
      cause: { text: 'orders-api API 오류율 41.1%(기준 20%)', to: '/servers/api/apps/orders?tab=requests' } });
    expect(capabilityLabel(row, 'api', 'warn')).toBe('오류율 기준 초과');
    expect(appCapabilityState(row, 'api', orders)).toEqual({ state: 'warn', label: '오류율 기준 초과' });
    expect(judge(20, 4).state).toBe('warn');
  });

  it.each([['below the threshold', 100, 19], ['with only 19 requests', 19, 19], ['with no requests', 0, 0]])('stays healthy %s', (_, count, errorCount) => {
    expect(judge(count, errorCount)).toMatchObject({ state: 'healthy', cause: undefined, issues: [], apiErrorApps: [], capabilities: { api: 'healthy' } });
  });

  it('does not judge an app whose connection is off or that sends no requests here', () => {
    expect(judge(100, 100, { apps: [{ ...orders, isActive: false }] })).toMatchObject({ state: 'idle', apiErrorApps: [] });
    expect(judge(100, 100, { apps: [{ ...orders, signals: ['logs'] }] })).toMatchObject({ state: 'healthy', apiErrorApps: [] });
  });

  it('judges without the error rate when the counts never loaded, and keeps judging apps of an earlier list', () => {
    expect(judge(100, 100, { requestCounts: null })).toMatchObject({ state: 'healthy', apiErrorApps: [] });
    expect(judge(100, 100, { stale: { apps: true } })).toMatchObject({ state: 'warn', apiErrorApps: ['orders'] });
  });

  it('puts the error rate after monitors and before infrastructure, the highest rate first', () => {
    const apps = [orders, app('pay', 'payments-api', 'api', { signals: ['traces'] })];
    const input = { ...base, apps, infrastructure: [host({ serverId: 'api', memoryUsage: 80 })],
      requestCounts: [{ serviceId: 'orders', count: 50, errorCount: 15 }, { serviceId: 'pay', count: 50, errorCount: 45 }] };
    expect(buildServerRows(input)[0].issues.map((issue) => issue.text)).toEqual(['payments-api API 오류율 90.0%(기준 20%)', 'orders-api API 오류율 30.0%(기준 20%)', '메모리 80.0%(기준 70%)']);
    const [down] = buildServerRows({ ...input, monitors: [probe('Checkout', 'api', { status: 'unhealthy' })] });
    expect(down).toMatchObject({ state: 'error', cause: { text: 'Checkout 응답 없음' } });
    expect(down.issues.map((issue) => issue.kind)).toEqual(['monitor', 'app', 'app', 'infrastructure']);
  });

  it('lists both problems of one app: the error rate and a metric over its threshold', () => {
    const row = judge(73, 30, { metricCatalog: [{ serviceId: 'orders', metricName: 'http.server.request.duration', metricType: 'histogram', unit: 's', lastAt: at, lastReceivedAt: at, breached: true }] as ObservedServiceMetricName[] });
    expect(row.issues.map((issue) => [issue.id, issue.detail, issue.to])).toEqual([
      ['orders', 'API 오류율 41.1%', '/servers/api/apps/orders?tab=requests'],
      ['orders', '응답 시간 기준 초과', '/servers/api/apps/orders?tab=metrics'],
    ]);
    expect([capabilityLabel(row, 'api', 'warn'), capabilityLabel(row, 'metrics', 'warn')]).toEqual(['오류율 기준 초과', '기준 초과']);
  });

  describe('of containers', () => {
    const container = (key: string) => ({ agentId: 'agent_1', agentName: 'prod-server', key, name: key.split(':')[1], checkType: 'http', endpoint: '', healthy: true, seen: true }) as AgentServiceFlat;
    const docker = (requestCounts: ApiRequestCount[], agents = [environment]) => buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], agents,
      services: [container('shop:web'), container('shop:cart')], requestCounts })[0];

    it('names the one container over the threshold even when the total is below it, and leaves the containers tab alone', () => {
      const row = docker([{ agentId: 'agent_1', count: 1000, errorCount: 30 }, { agentId: 'agent_1', serviceKey: 'shop:web', count: 50, errorCount: 30 }, { agentId: 'agent_1', serviceKey: 'shop:cart', count: 950, errorCount: 0 }]);
      expect(row).toMatchObject({ state: 'warn', containers: 'healthy', capabilities: { api: 'warn' }, cause: { text: 'web API 오류율 60.0%(기준 20%)', to: '/servers/agent_1/containers/shop%3Aweb?tab=requests' } });
      expect(row.issues).toHaveLength(1);
      expect(row.apiContainers).toEqual(['shop:web', 'shop:cart']); // 나쁜 것부터
      expect(capabilityLabel(row, 'api', 'warn')).toBe('오류율 기준 초과');
    });

    it('needs attention when only the total is over, as the card shows the total', () => {
      const row = docker([{ agentId: 'agent_1', count: 30, errorCount: 12 }, { agentId: 'agent_1', serviceKey: 'shop:web', count: 15, errorCount: 6 }, { agentId: 'agent_1', serviceKey: 'shop:cart', count: 15, errorCount: 6 }]);
      expect(row).toMatchObject({ state: 'warn', capabilities: { api: 'warn' }, cause: { text: 'API 오류율 40.0%(기준 20%)', to: '/servers/agent_1/api' } });
      expect(row.issues).toMatchObject([{ kind: 'docker', name: 'prod-server' }]);
      expect(row.apiContainers).toHaveLength(2);
    });

    it('ignores requests a Collector does not collect', () => {
      const profile = { kind: 'basic', capabilities: ['uptime', 'logs'] };
      expect(docker([{ agentId: 'agent_1', count: 30, errorCount: 30 }], [{ ...environment, profile } as ConnectedAgent])).toMatchObject({ state: 'healthy', capabilities: { api: null } });
    });
  });
});

describe('infrastructurePanelStatus', () => {
  it('gives the usage and its threshold as the reason', () => {
    expect(infrastructurePanelStatus(host({ cpuUsage: 10, memoryUsage: 72.8, diskUsage: 30 }), false)).toEqual({ tone: 'warn', label: '확인 필요', detail: '메모리 72.8%(기준 70%)', stale: false });
  });

  it('says why collection stopped without repeating the state', () => {
    expect(infrastructurePanelStatus(host({ lastSeenAt: new Date(Date.now() - 3_600_000).toISOString() }), false)).toMatchObject({ label: '확인 필요', detail: '수신 끊김' });
    expect(infrastructurePanelStatus(host({ lastSeenAt: undefined }), false)).toMatchObject({ label: '확인 필요', detail: '수신 대기' });
    expect(infrastructurePanelStatus(host({ isActive: false }), false)).toMatchObject({ label: '대기', detail: '연결 중지됨' });
    expect(infrastructurePanelStatus(host(), true)).toMatchObject({ label: '확인 불가', stale: true });
  });
});

describe('mergeRules', () => {
  it('blocks another server with infrastructure once one is in the merge, but not one already checked', () => {
    const rows = buildServerRows({
      servers: [server('a', 'a'), server('b', 'b'), server('c', 'c')], monitors: [], apps: [],
      infrastructure: [host({ id: 'ra', serverId: 'a' }), host({ id: 'rb', serverId: 'b' })],
    });
    const [a, b, c] = ['a', 'b', 'c'].map((id) => rowOf(rows, id));
    const { blockedBy } = mergeRules(a, [], new Set(), false);
    expect(blockedBy(b)).toBe('이미 인프라가 연결되어 있습니다');
    expect(blockedBy(c)).toBeNull();
    expect(mergeRules(a, [b], new Set(['b']), false).blockedBy(b)).toBeNull();
    // 인프라 목록을 모르면 막지 않는다(서버가 최종 판정한다).
    expect(mergeRules(a, [], new Set(), true).blockedBy(b)).toBeNull();
  });

  it('allows only one Docker Collector', () => {
    const rows = buildServerRows({ servers: [direct, dockerServer, server('agent_2', 'other')], monitors: [], apps: [], infrastructure: [], agents: [environment, agent('agent_2', 'other')] });
    expect(mergeRules(rowOf(rows, 'agent_1'), [], new Set(), false).blockedBy(rowOf(rows, 'agent_2'))).toBe('Docker Collector가 이미 있습니다');
  });
});


// P1(서버 상세·Docker 정확성): Docker Collector의 기능 판정은 하나이고, 컨테이너 목록 실패는 0개가 아니다.
describe('Docker Collector capabilities and container failures', () => {
  const quiet = { ...environment, lastSeenAt: '2026-01-01T00:00:00Z' };

  it('counts metrics as collected when the profile is empty, like the setup guide', () => {
    const [row] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], agents: [environment], services: [] });
    expect(row.capabilities.metrics).toBe('healthy');
    const [narrow] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], services: [],
      agents: [{ ...environment, profile: { kind: 'basic', capabilities: ['uptime', 'logs'] } } as ConnectedAgent] });
    expect(narrow.capabilities.metrics).toBeNull();
  });

  it('marks the metrics tab when a container metric is over its rule, and only on that Docker server', () => {
    const fresh = new Date().toISOString();
    const container = (agentId: string, key: string) => ({ agentId, agentName: agentId, key, name: key.split(':')[1], checkType: 'http', endpoint: '', healthy: true, seen: true });
    const rows = buildServerRows({ servers: [dockerServer, server('agent_2', 'other')], monitors: [], apps: [], infrastructure: [],
      services: [container('agent_1', 'shop:notify'), container('agent_2', 'shop:quiet')] as never,
      agents: [environment, agent('agent_2', 'other')],
      metricCatalog: [
        { serviceId: '', agentId: 'agent_1', serviceKey: 'shop:notify', metricName: 'queue.depth', metricType: 'gauge', lastAt: fresh, breached: true },
        { serviceId: '', agentId: 'agent_2', serviceKey: 'shop:quiet', metricName: 'queue.depth', metricType: 'gauge', lastAt: fresh },
      ] as ObservedServiceMetricName[] });
    const breached = rows.find((row) => row.server.id === 'agent_1')!;
    expect(breached.capabilities.metrics).toBe('warn');
    expect(capabilityLabel(breached, 'metrics', 'warn')).toBe('기준 초과');
    // 앱과 같이 서버가 확인 필요이고, 원인은 그 컨테이너의 메트릭 탭으로 간다.
    expect(breached).toMatchObject({ state: 'warn', cause: { to: '/servers/agent_1/containers/shop%3Anotify?tab=metrics' } });
    expect(breached.cause?.text).toMatch(/^notify .*기준 초과$/);
    expect(rows.find((row) => row.server.id === 'agent_2')!.capabilities.metrics).toBe('healthy');
  });

  it('names a silent Docker Collector instead of waiting for data', () => {
    const [row] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], agents: [quiet], services: [] });
    expect(row.capabilities.logs).toBe('warn');
    expect(capabilityLabel(row, 'logs', 'warn')).toBe('Docker Collector 수신 끊김');
  });

  it('marks containers unknown when their list failed, and only then', () => {
    const [failed] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], agents: [environment], services: null });
    expect(failed.containersUnknown).toBe(true);
    const [loaded] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], agents: [environment], services: [] });
    expect(loaded.containersUnknown).toBe(false);
  });

  it('does not call Docker data unconnected when the Docker Collector list failed', () => {
    const [row] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], agents: null, services: [] });
    expect((['logs', 'api', 'metrics'] as const).map((key) => capabilityUnverified(row, key))).toEqual([true, true, true]);
    expect(row).toMatchObject({ containers: 'idle', containersUnknown: true, state: 'idle', cause: { text: 'Docker Collector 확인 불가' } });
  });

  it('keeps the last containers by name only, never for a status', () => {
    const last = [{ agentId: 'agent_1', agentName: 'prod-server', key: 'web', name: 'web', checkType: 'http', endpoint: '', healthy: false, seen: true }] as never;
    const [row] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], agents: [environment], services: null, lastServices: last });
    expect(row.knownContainers).toHaveLength(1);
    expect(row).toMatchObject({ targets: { containers: [] }, issues: [], unverified: true });
  });

  // 배너 문장이다. 경과는 백엔드가 준 값만 쓰고, 개요 표는 원인(detail)과 경과(elapsed)를 따로 쓴다.
  it.each([
    [{ lastError: 'dial tcp: refused', outageSec: 720 }, 'web 응답 없음, 12분째: dial tcp: refused', '응답 없음', '12분'],
    [{ outageSec: 720 }, 'web 응답 없음, 12분째', '응답 없음', '12분'],
    [{ lastError: 'dial tcp: refused' }, 'web 응답 없음: dial tcp: refused', '응답 없음', undefined],
    [{}, 'web 응답 없음', '응답 없음', undefined],
    [{ checkType: 'docker', lastError: '컨테이너가 재시작을 반복합니다(15분 동안 6번)', outageSec: 720 }, 'web 재시작 반복, 12분째: 15분 동안 6번', '재시작 반복', '12분'],
  ])('names a container outage with its duration and reason: %o', (changes, text, detail, elapsed) => {
    const [row] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], infrastructure: [], agents: [environment],
      services: [{ agentId: 'agent_1', agentName: 'prod-server', key: 'web', name: 'web', checkType: 'http', endpoint: '', healthy: false, seen: true, ...changes }] as never });
    expect(row.cause?.text).toBe(text);
    expect(row.issues[0]).toMatchObject({ text, detail });
    expect(row.issues[0].elapsed).toBe(elapsed);
  });

  it('lists the outage before what only needs attention, whatever the target kind', () => {
    // 종류 순(인프라 → 컨테이너)이면 개요 원인 칸이 `메모리 80.0%(기준 70%), web 응답 없음`으로 장애 까닭이 뒤였다.
    const [row] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], agents: [environment],
      infrastructure: [host({ serverId: 'agent_1', memoryUsage: 80 })],
      services: [{ agentId: 'agent_1', agentName: 'prod-server', key: 'web', name: 'web', checkType: 'http', endpoint: '', healthy: false, seen: true }] as never });
    expect(row.issues.map((issue) => [issue.kind, issue.state])).toEqual([['container', 'error'], ['infrastructure', 'warn']]);
  });
});

test('a Docker server waiting for its first report is idle, host included', () => {
  const [row] = buildServerRows({ servers: [dockerServer], monitors: [], apps: [], services: [], agents: [{ ...environment, version: undefined }],
    infrastructure: [host({ id: 'agent_1', serverId: 'agent_1', adapter: 'everyup-agent', lastSeenAt: undefined })] });
  expect(row.state).toBe('idle');
  // 이름 아래 연결 줄이 `Docker Collector 설치 대기`로 이미 말한다.
  expect(row.cause).toBeUndefined();
  expect(row.capabilities.infrastructure).toBe('idle');
  expect(row.issues).toEqual([]);
});

test('the error log column counts containers with their server, so the servers add up to every summary', () => {
  const summary = (error: number, scope: Partial<LogServiceSummary>) => ({ serviceName: 'x', warn: 0, error, errorLastHour: 0, buckets: [], ...scope }) as LogServiceSummary;
  const base = {
    servers: [direct, dockerServer, server('empty', 'empty')], monitors: [], infrastructure: [], services: [],
    apps: [app('orders', 'orders', 'srv-1', { signals: ['logs'] }), app('detached', 'detached', 'srv-1', { signals: ['metrics'] })], agents: [environment],
  };
  const summaries = [summary(5, { serviceId: 'orders' }), summary(2, { serviceId: 'detached' }), summary(7, { agentId: 'agent_1', serviceName: 'shop/api' }), summary(1, { agentId: 'agent_1', serviceName: 'shop/gone' })];
  const each = <T,>(rows: ServerRow[], pick: (row: ServerRow) => T) => ['srv-1', 'agent_1', 'empty'].map((id) => pick(rowOf(rows, id)));
  expect(each(buildServerRows({ ...base, logSummaries: summaries }), (row) => row.errorLogs)).toEqual([7, 8, undefined]);
  // 받은 로그가 없는 Docker 서버는 `-`, 조회에 실패하면 확인 불가, 연결하지 않은 서버는 둘 다 아니다.
  expect(rowOf(buildServerRows({ ...base, logSummaries: [] }), 'agent_1')).toMatchObject({ errorLogs: undefined, unavailable: [] });
  expect(each(buildServerRows({ ...base, logSummaries: null }), (row) => row.unavailable)).toEqual([['errorLogs'], ['errorLogs'], []]);
  expect(rowOf(buildServerRows({ ...base, agents: null, logSummaries: summaries }), 'agent_1').errorLogs).toBe(8);
});

describe('databases', () => {
  const db = (changes: Partial<DatabaseStatus> = {}): DatabaseStatus => ({
    id: 'orders', serverId: 'srv-1', name: 'orders-db', kind: 'postgresql', address: '', status: 'collecting', lastSeenAt: at, createdAt: at, updatedAt: at, attention: [], missing: [], ...changes,
  });
  const row = (databases: DatabaseStatus[] | null, stale = false) =>
    buildServerRows({ servers: [direct], monitors: [], apps: [], infrastructure: [], databases, stale: { databases: stale } })[0];

  it('makes the server need a look and links to that database', () => {
    const blocked = row([db({ id: 'cache', name: 'cache' }), db({ attention: [{ reason: 'blocked', count: 3 }] })]);
    expect(blocked).toMatchObject({ state: 'warn', databases: 'warn', cause: { text: expect.stringContaining('orders-db'), to: '/servers/srv-1/databases?db=orders' } });
    expect(row([db()])).toMatchObject({ state: 'healthy', databases: 'healthy', cause: undefined });
  });

  it('does not judge a database from a list that failed to load', () => {
    expect(row(null)).toMatchObject({ databasesUnknown: true, databases: null });
    const stale = row([db({ attention: [{ reason: 'blocked', count: 3 }] })], true);
    expect(stale.state).not.toBe('warn');
    expect(stale.databases).toBe('idle');
  });
});
