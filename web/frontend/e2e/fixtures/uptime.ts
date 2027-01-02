import type { Page } from '@playwright/test';
import type { AgentServiceFlat, Server, UptimeMonitor, UptimeMonitorHistory, UptimeMonitorInput, UptimeMonitorMetric, UptimeMonitorSummary } from '../../src/services/api';

export function monitor(id = 'http-monitor', changes: Partial<UptimeMonitor> = {}): UptimeMonitor {
  return { id, name: 'Public API', serverId: 'server-1', type: 'http', isActive: true, url: 'https://api.example.com/health', method: 'GET', expectedStatus: 200, timeout: 5000, interval: 30, status: 'healthy', lastCheckAt: new Date().toISOString(), ...changes };
}

export function dockerService(changes: Partial<AgentServiceFlat> = {}): AgentServiceFlat {
  return { agentId: 'docker-host', agentName: 'Production Docker', key: 'shop:api', name: 'Docker API', checkType: 'http', endpoint: 'http://docker-api:8080/health', healthy: true, seen: true, silenced: false, observedAt: new Date().toISOString(), ...changes };
}

export function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

export async function uptimeFixture(page: Page) {
  const now = Date.now();
  const at = new Date(now).toISOString();
  const state = {
    // 서버 화면은 이 서버의 업타임 탭(/servers/server-1/uptime)에서 모니터를 보여 준다.
    server: { id: 'server-1', name: 'web-01', createdAt: at, updatedAt: at } as Server,
    // Docker 환경은 같은 ID의 서버다(ADR 0012). 백엔드처럼 `GET /servers?include=docker`에만 나온다. null이면 Docker 환경이 없다.
    dockerServer: { id: 'docker-host', name: 'Production Docker', createdAt: at, updatedAt: at } as Server | null,
    monitors: [monitor(), monitor('tcp-monitor', { name: 'Database', type: 'tcp', url: 'db.example.com', port: 5432 })],
    services: [dockerService()],
    metrics: [
      { id: 2, serviceId: 'http-monitor', status: 'failure', responseTime: 5000, errorMessage: 'Connection timed out', checkedAt: new Date(now - 60_000).toISOString() },
      { id: 1, serviceId: 'http-monitor', status: 'success', responseTime: 120, statusCode: 200, checkedAt: new Date(now - 120_000).toISOString() },
    ] satisfies UptimeMonitorMetric[],
    summary: { serviceId: 'http-monitor', totalChecks: 2, successfulChecks: 1, failedChecks: 1, uptime: 50, avgResponseTime: 120, minResponseTime: 120, maxResponseTime: 120 } as UptimeMonitorSummary | null,
    history: { percentage: 99.5, days: [{ date: new Date(now).toLocaleDateString('sv-SE'), status: 'up', uptime: 100 }, { date: new Date(now - 86_400_000).toLocaleDateString('sv-SE'), status: 'partial', uptime: 99 }] } satisfies UptimeMonitorHistory,
    failures: new Map<string, number>(),
    /** failures에 넣은 요청이 돌려줄 오류 코드. 없으면 404는 SERVICE_NOT_FOUND, 나머지는 DATABASE_ERROR다. */
    errorCodes: new Map<string, string>(),
    holds: new Map<string, Promise<void>>(),
    responses: new Map<string, unknown>(),
    requests: [] as { method: string; path: string; query: string; body: UptimeMonitorInput | null }[],
    /** 아래 분기 어디에도 걸리지 않아 기본값([])으로 응답한 요청. 서버 화면이 부르는 API를 빠짐없이 처리하는지 확인할 때 본다. */
    unhandled: [] as string[],
    /** `같은 호스트로 보이는 서버`에서 `다른 호스트`로 답한 쌍(백엔드처럼 POST가 기록하고 GET이 돌려준다). */
    sameHostDismissals: [] as { dockerServerId: string; serverId: string }[],
  };
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = request.method();
    const key = `${method} ${path}`;
    const body = request.postData() ? request.postDataJSON() as UptimeMonitorInput : null;
    state.requests.push({ method, path, query: url.search, body });
    await state.holds.get(key);
    const status = state.failures.get(key);
    if (status) {
      await route.fulfill({ status, json: { success: false, error: { code: state.errorCodes.get(key) ?? (status === 404 ? 'SERVICE_NOT_FOUND' : 'DATABASE_ERROR'), message: 'Fixture request failed' } } });
      return;
    }
    if (state.responses.has(key)) {
      await route.fulfill({ json: { success: true, data: state.responses.get(key) } });
      return;
    }
    let data: unknown = [];
    if (method === 'POST' && path === '/services' && body) {
      const created = monitor(`created-${state.monitors.length}`, { ...body, url: body.url ?? body.host ?? '', status: 'unknown', ...(body.type === 'push' ? { pushToken: 'tok-first' } : {}) });
      state.monitors.push(created);
      data = created;
    } else if (method === 'POST' && /^\/services\/[^/]+\/push-token$/.test(path)) {
      // 백엔드처럼 새 주소를 만들고 이전 주소는 버린다.
      state.monitors = state.monitors.map((item) => path === `/services/${item.id}/push-token` ? { ...item, pushToken: 'tok-second' } : item);
      data = { pushToken: 'tok-second' };
    } else if (method === 'PUT' && body) {
      state.monitors = state.monitors.map((item) => path === `/services/${item.id}` ? { ...item, ...body, url: body.url ?? body.host ?? item.url, status: body.isActive === false ? 'unknown' : item.status } : item);
      data = state.monitors.find((item) => path === `/services/${item.id}`);
    } else if (method === 'DELETE') {
      state.monitors = state.monitors.filter((item) => path !== `/services/${item.id}`);
      await route.fulfill({ status: 204 });
      return;
    } else if (path === '/servers') data = url.searchParams.get('include') === 'docker' && state.dockerServer ? [state.server, state.dockerServer] : [state.server];
    else if (path === `/servers/${state.server.id}`) data = state.server;
    else if (state.dockerServer && path === `/servers/${state.dockerServer.id}`) data = state.dockerServer;
    // 서버 화면이 서버 데이터와 함께 불러오는 다른 대상들. 이 fixture의 서버에는 앱, 인프라, 로그가 없다.
    else if (['/observed-services', '/infrastructure-resources', '/logs/summary', '/observed-services/metric-catalog', '/observed-services/request-counts', '/databases'].includes(path)) data = [];
    else if (path === '/agents/services/all') data = state.services;
    else if (/^\/agents\/[^/]+\/services\/[^/]+\/response-history$/.test(path)) data = { points: [] };
    else if (/^\/agents\/[^/]+\/container-usage$/.test(path)) data = { cores: 4, memoryTotal: 8 * 1024 ** 3, containers: [] };
    else if (/^\/agents\/[^/]+\/services\/[^/]+\/usage$/.test(path)) data = { cores: 4, memoryTotal: 8 * 1024 ** 3, cpu: [], memory: [] };
    else if (path === '/services') data = url.searchParams.get('include') === 'checks' ? state.monitors.map((item) => ({
      ...item, recentChecks: item.recentChecks ?? state.metrics.filter((metric) => metric.serviceId === item.id).slice(0, 10),
    })) : state.monitors;
    else if (/^\/services\/[^/]+\/metrics\/summary$/.test(path)) data = state.summary;
    // 응답 시간 카드는 `response-history`({ points, p95Ms })를, 목록의 띠는 `history`(버킷 배열)를 받는다.
    else if (path === '/metrics/history' || /^\/services\/[^/]+\/metrics\/(response-)?history$/.test(path)) {
      const range = url.searchParams.get('range');
      const hours = range === '1h' ? 1 : range === '6h' ? 6 : 24;
      const step = range === '1h' ? 120_000 : range === '6h' ? 300_000 : 1_200_000;
      const buckets = new Map<number, { total: number; success: number; sum: number }>();
      for (const metric of state.metrics) {
        const at = Date.parse(metric.checkedAt);
        if (at < Date.now() - hours * 3_600_000) continue;
        const t = Math.floor(at / step) * step;
        const bucket = buckets.get(t) ?? { total: 0, success: 0, sum: 0 };
        bucket.total++;
        if (metric.status === 'success') { bucket.success++; bucket.sum += metric.responseTime; }
        buckets.set(t, bucket);
      }
      const points = [...buckets].map(([t, bucket]) => ({ time: new Date(t).toISOString(), total: bucket.total,
        latencyMs: bucket.success ? bucket.sum / bucket.success : 0, uptimePct: bucket.success / bucket.total * 100 }));
      // 묶음 조회(개요)는 모니터마다 같은 버킷을 준다. 이 fixture의 체크는 모니터를 가리지 않는다.
      data = path === '/metrics/history' ? Object.fromEntries((url.searchParams.get('ids') ?? '').split(',').filter(Boolean).map((id) => [id, points]))
        : path.endsWith('/response-history') ? { points } : points;
    }
    else if (/^\/services\/[^/]+\/metrics$/.test(path)) data = state.metrics;
    else if (/^\/services\/[^/]+\/uptime$/.test(path)) data = state.history;
    else if (/^\/services\/[^/]+\/(incidents|failures|maintenance)$/.test(path) || path === '/alert-rules') data = [];
    else if (/^\/services\/[^/]+$/.test(path)) {
      data = state.monitors.find((item) => path === `/services/${item.id}`);
      if (!data) {
        await route.fulfill({ status: 404, json: { success: false, error: { code: 'SERVICE_NOT_FOUND' } } });
        return;
      }
    } else if (path === '/agents') data = state.dockerServer ? [{ id: 'docker-host', name: 'Production Docker', serverId: 'docker-host', lastSeenAt: new Date().toISOString() }] : [];
    else if (path.endsWith('/request-stats')) data = { buckets: [] };
    else if (path.endsWith('/request-overview')) data = { stats: { buckets: [] }, errors: { groups: [], total: 0, count5xx: 0, count4xx: 0, countOtel: 0 }, endpoints: { endpoints: [], total: 0, count: 0, errorCount: 0 } };
    else if (/^\/observed-services\/[^/]+\/setup-status$/.test(path)) data = { signals: [], rejections: [] };
    // 컨테이너 개요의 API 요청(최근 10분). 요청이 없는 컨테이너라 구역이 없다.
    else if (path.endsWith('/request-status-summary')) data = { count2xx: 0, count3xx: 0, count4xx: 0, count5xx: 0, countOther: 0, errorCount: 0, p95: 0, timed: 0 };
    else if (path === '/same-host-dismissals') {
      if (method === 'POST' && body) state.sameHostDismissals.push(body as unknown as { dockerServerId: string; serverId: string });
      data = method === 'POST' ? body : state.sameHostDismissals;
    }
    else state.unhandled.push(key);
    await route.fulfill({ json: { success: true, data } });
  });
  return state;
}
