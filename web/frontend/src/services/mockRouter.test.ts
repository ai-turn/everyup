import { afterEach, expect, test, vi } from 'vitest';
import { api } from './api';
import { request } from './api/base';
import { createInstrumentationRun } from '../features/services/instrumentationApi';
import { MOCK_ROUTE_MISSING, mockRouter } from './mockRouter';
import { ApiError } from '../utils/errors';
import type { AlertRule, ApiRequest, ApiRequestErrorGroups, NotificationChannel } from './api';

test('requests of an app and a container preserve exact messages, including the explicit empty filter', async () => {
  const fetch = vi.fn(async (_url: RequestInfo | URL) => new Response(JSON.stringify({ success: true, data: { data: [], total: 0 } })));
  vi.stubGlobal('fetch', fetch);
  for (const errorMessage of ['upstream timeout & retry', '']) {
    await api.getRequests({ kind: 'direct', observedServiceId: 'orders' }, { errorMessage });
    await api.getRequests({ kind: 'agent', agentId: 'host', serviceKey: 'orders' }, { errorMessage });
    for (const [url] of fetch.mock.calls.slice(-2)) {
      expect(new URL(String(url), 'http://localhost').searchParams.get('errorMessage')).toBe(errorMessage);
    }
  }
});

test('demo message groups return their own rows and clearing the filter restores the endpoint', () => {
  const base = '/observed-services/observed_mock_orders';
  const groups = mockRouter<ApiRequestErrorGroups>(`${base}/request-errors`).groups;
  const failures = groups.filter(group => group.path === '/v1/orders' && group.statusCode === 503);
  expect(failures.length).toBeGreaterThan(1);
  for (const group of failures) {
    const q = new URLSearchParams({ method: group.method, pathTemplate: group.path, minStatus: '503', maxStatus: '503', errorMessage: group.message });
    const result = mockRouter<{ data: ApiRequest[]; total: number }>(`${base}/requests?${q}`);
    expect(result.total).toBe(group.count);
    expect(result.data.every(row => row.error === group.message)).toBe(true);
    q.delete('errorMessage');
    expect(mockRouter<{ total: number }>(`${base}/requests?${q}`).total).toBe(failures.reduce((sum, g) => sum + g.count, 0));
  }
  expect(mockRouter<{ total: number }>(`${base}/requests?errorMessage=`).total).toBe(0);
});

test('the demo requests of a server are those of its apps', () => {
  const total = (base: string) => mockRouter<{ total: number }>(`${base}/requests`).total;
  const sum = total('/observed-services/observed_mock_orders') + total('/observed-services/observed_mock_checkout');
  expect(sum).toBeGreaterThan(0);
  expect(total('/servers/server_mock_edge_host_01')).toBe(sum);
});

afterEach(() => { vi.unstubAllGlobals(); });

// 데모는 API 클라이언트의 모든 호출을 mockRouter로 받는다. 경로가 없는 호출을 찾으려고
// fetch 자리에서 mockRouter를 불러, 클라이언트 함수가 실제로 만드는 주소와 메서드를 그대로 넣는다.
test('every API client call the UI can make has a demo mock route', async () => {
  const missing: string[] = [];
  let calls = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    const endpoint = String(url).replace(/^\/api\/v1/, '');
    const method = init?.method ?? 'GET';
    try {
      return new Response(JSON.stringify({ success: true, data: mockRouter(endpoint, method, init?.body) ?? null }));
    } catch (error) {
      if (error instanceof ApiError && error.code === MOCK_ROUTE_MISSING) missing.push(`${method} ${endpoint}`);
      return new Response(JSON.stringify({ success: false, error: { code: 'X', message: String(error) } }), { status: 400 });
    }
  }));

  const clients: Record<string, (...args: never[]) => unknown> = {
    ...api,
    // 묶음 조회는 ID 배열을 받는다(아래 두 인자 모양으로는 부를 수 없다).
    getUptimeBucketsBatch: () => api.getUptimeBucketsBatch(['demo-id'], '1h'),
    getAgentServiceResponseHistory: () => api.getAgentServiceResponseHistory('demo-id', 'demo-id', '6h'),
    getAgentServiceUsage: () => api.getAgentServiceUsage('demo-id', 'demo-id', '6h'),
    getDatabaseQuery: () => api.getDatabaseQuery('demo-id', 1, '6h'),
    createInstrumentationRun: () => createInstrumentationRun('agent-1', 'demo', [], false),
    // request를 바로 부르는 화면(useSetupStatus, useConnectionAddress, LoginPage)
    instrumentationRun: () => request('/agents/agent-1/instrumentation-runs/latest'),
    collectorSetup: () => request('/agents/agent-1/setup-status'),
    observedSetup: () => request('/observed-services/demo-id/setup-status'),
    infrastructureSetup: () => request('/infrastructure-resources/demo-id/setup-status'),
    connection: () => request('/settings/connection'),
    authSetupStatus: () => request('/auth/setup/status'),
    login: () => request('/auth/login', { method: 'POST', body: '{}' }),
    setup: () => request('/auth/setup', { method: 'POST', body: '{}' }),
  };
  const silent: string[] = [];
  for (const [name, call] of Object.entries(clients)) {
    if (typeof call !== 'function') continue;
    const before = calls;
    // 인자 값은 상관없다: 주소와 메서드만 보면 된다. (id, params)와 (agentId, key, params) 두 모양을 넣어 본다.
    for (const args of [['demo-id', {}], ['demo-id', 'demo-id', {}]]) {
      if (calls > before) break;
      await Promise.resolve().then(() => (call as (...args: unknown[]) => unknown)(...args)).catch(() => undefined);
    }
    if (calls === before) silent.push(name);
  }

  expect(missing).toEqual([]);
  // 요청을 보내기 전에 끝난 함수는 위 검사를 빠져나가므로 따로 막는다.
  expect(silent).toEqual([]);
});

test('an unmatched demo route ends as an API error the screens already handle', () => {
  expect(() => mockRouter('/no-such-route', 'POST')).toThrow(ApiError);
  expect(() => mockRouter('/no-such-route')).toThrow(ApiError);
});

test('demo toggles flip the stored state like the real handlers', () => {
  const [rule] = mockRouter<AlertRule[]>('/alert-rules');
  const toggled = mockRouter<{ id: string; isEnabled: boolean }>(`/alert-rules/${rule.id}/toggle`, 'POST');
  expect(toggled).toEqual({ id: rule.id, isEnabled: !rule.isEnabled });
  expect(mockRouter<AlertRule>(`/alert-rules/${rule.id}`).isEnabled).toBe(toggled.isEnabled);

  const [channel] = mockRouter<NotificationChannel[]>('/notifications');
  const before = channel.isEnabled;
  expect(mockRouter<{ isEnabled: boolean }>(`/notifications/${channel.id}/toggle`, 'POST').isEnabled).toBe(!before);
  expect(mockRouter<NotificationChannel[]>('/notifications').find(row => row.id === channel.id)?.isEnabled).toBe(!before);
});

test('the demo log histogram counts the same filtered logs as the list', () => {
  const base = '/observed-services/observed_mock_checkout';
  const from = new Date(Date.now() - 6 * 3_600_000).toISOString();
  const q = new URLSearchParams({ level: 'error', from });
  const list = mockRouter<{ total: number }>(`${base}/logs?${q}&limit=100`);
  const buckets = mockRouter<{ error: number; warn: number; info: number }[]>(`${base}/log-histogram?${q}&bucketMins=10`);
  expect(buckets.reduce((sum, b) => sum + b.error, 0)).toBe(list.total);
  expect(buckets.every(b => b.warn === 0 && b.info === 0)).toBe(true);
});
