import { describe, expect, test } from 'vitest';
import type { UptimeMonitor } from '../../services/api';
import { bucketWindow, errorRateText, expandLabel, fewRequestsText, fillSlots, groupKey, judgeRecent, monitorIncidents } from './requestInsights';

test('error selection distinguishes messages, including an absent message', () => {
  const endpoint = { method: 'POST', path: '/v1/orders', statusCode: 503 };
  expect(groupKey({ ...endpoint, message: 'timeout' })).not.toBe(groupKey({ ...endpoint, message: 'refused' }));
  expect(groupKey({ ...endpoint, message: '' })).not.toBe(groupKey({ ...endpoint, message: 'timeout' }));
});

test('the same failure of two apps or containers is two error types', () => {
  const failure = { method: 'POST', path: '/v1/orders', statusCode: 503, message: 'timeout' };
  const keys = [{ serviceId: 'a1' }, { serviceId: 'a2' }, { agentId: 'h1', serviceName: 'api' }, { agentId: 'h1', serviceName: 'web' }].map((owner) => groupKey({ ...failure, ...owner }));
  expect(new Set(keys).size).toBe(4);
});

test.each([[1, 5000, '0.1% 미만'], [1, 2000, '0.1%'], [0, 5000, '0.0%'], [0, 0, '0.0%'], [30, 73, '41.1%'], [20, 20, '100.0%']])(
  'the error rate of %i in %i requests reads %s', (errors, count, text) => { expect(errorRateText(errors, count)).toBe(text); });

describe('judgeRecent', () => {
  const calm = { errorRate: 0.2, p95: 120 };
  test('errors well above last week read as higher than usual', () => {
    expect(judgeRecent({ count: 60, errorCount: 20, p95: 130 }, calm)).toEqual({ verdict: '평소보다 높음', on: 'errorRate', errorRate: 33.3, attention: true });
  });
  test('slow responses alone read as higher than usual', () => {
    expect(judgeRecent({ count: 60, errorCount: 0, p95: 1032 }, calm)).toMatchObject({ verdict: '평소보다 높음', on: 'p95', errorRate: 0, attention: false });
  });
  test('a 1% error rate that last week also had is the usual level', () => {
    expect(judgeRecent({ count: 200, errorCount: 2, p95: 118 }, { errorRate: 0.8, p95: 122 })).toEqual({ verdict: '평소 수준', on: 'errorRate', errorRate: 1, attention: false });
  });
  test('without last week only the absolute error rate decides, and the verdict stays silent', () => {
    expect(judgeRecent({ count: 100, errorCount: 0, p95: 118 }, { errorRate: null, p95: null })).toEqual({ verdict: null, on: null, errorRate: 0, attention: false });
    expect(judgeRecent({ count: 100, errorCount: 3, p95: 118 }, { errorRate: null, p95: null })).toMatchObject({ verdict: '평소보다 높음' });
  });
  test('an error rate over the line needs attention and is never the usual level, even when last week was as bad', () => {
    expect(judgeRecent({ count: 30, errorCount: 30, p95: 5001 }, { errorRate: 60, p95: 5000 })).toEqual({ verdict: null, on: null, errorRate: 100, attention: true });
    expect(judgeRecent({ count: 100, errorCount: 19, p95: 118 }, { errorRate: 15, p95: 120 })).toMatchObject({ verdict: '평소 수준', attention: false });
    // 데모의 orders-api: 73건 중 30건(41.1%)은 지난주와 견준 판정과 별개로 확인 필요다(오너 결정 2026-12-20).
    expect(judgeRecent({ count: 73, errorCount: 30, p95: 1032 }, { errorRate: 0.5, p95: 120 })).toMatchObject({ errorRate: 41.1, attention: true });
    expect(judgeRecent({ count: 100, errorCount: 20, p95: 118 }, calm).attention).toBe(true);
  });
  test('a handful of requests gets no verdict, and its errors are counted, not rated', () => {
    // 1건 실패가 `오류율 100% · 오류율 높음`으로 장애처럼 읽혔다.
    expect(judgeRecent({ count: 1, errorCount: 1, p95: 5001 }, { errorRate: null, p95: null })).toEqual({ verdict: null, on: null, errorRate: 100, attention: false });
    expect(judgeRecent({ count: 19, errorCount: 10, p95: 100 }, calm).verdict).toBeNull();
    expect(judgeRecent({ count: 20, errorCount: 10, p95: 100 }, calm).verdict).toBe('평소보다 높음');
    expect(fewRequestsText(1, 1)).toBe('1건 중 1건 오류');
    expect(fewRequestsText(3, 0)).toBe('요청 3건 · 오류 0건');
    expect(fewRequestsText(20, 1)).toBeNull();
    expect(fewRequestsText(0, 0)).toBeNull();
  });
  test('no requests is unknown, not healthy', () => {
    expect(judgeRecent({ count: 0, errorCount: 0, p95: null }, calm)).toEqual({ verdict: null, on: null, errorRate: null, attention: false });
  });
});

test('bucketWindow covers one bucket without touching the next', () => {
  const at = Date.parse('2026-12-13T06:10:00.000Z');
  expect(bucketWindow(at, 600_000)).toEqual({ from: '2026-12-13T06:10:00.000Z', to: '2026-12-13T06:19:59.999Z' });
});

test('fillSlots lines sparse points up with the window and fills gaps with 0', () => {
  const window = { from: '2026-12-13T06:00:00.000Z', to: '2026-12-13T06:49:00.000Z' };
  const points = [{ time: '2026-12-13T06:10:00.000Z', count: 3 }, { time: '2026-12-13T06:40:00.000Z', count: 7 }];
  expect(fillSlots(points, window, (p) => p.count, 0, 600_000)).toEqual([0, 3, 0, 0, 7]);
  expect(fillSlots(undefined, window, () => 1, 0, 600_000)).toEqual([0, 0, 0, 0, 0]);
  expect(fillSlots(points, window, (p) => p.count, null, 600_000)).toEqual([null, 3, null, null, 7]);
});

test('the expand button says how many rows it really shows', () => {
  expect(expandLabel(40, 40)).toBe('모두 보기 (40개)');
  expect(expandLabel(200, 8632)).toBe('상위 200개 보기');
});

test('monitorIncidents lists only monitors that are down with an active incident', () => {
  const base = { serverId: 's1', type: 'http', url: 'https://a', method: 'GET', expectedStatus: 200, timeout: 5000, interval: 30 } as const;
  const monitors = [
    { ...base, id: 'm1', name: 'Checkout API', isActive: true, status: 'unhealthy', activeIncident: { source: 'uptime', targetName: 'Checkout API', targetPath: '/x', startedAt: '2026-12-13T06:24:00.000Z', durationSec: 360, active: true } },
    { ...base, id: 'm2', name: 'Storefront', isActive: true, status: 'healthy' },
    { ...base, id: 'm3', name: 'Paused', isActive: false, status: 'unhealthy', activeIncident: { source: 'uptime', targetName: 'Paused', targetPath: '/y', startedAt: '2026-12-13T05:00:00.000Z', durationSec: 10, active: true } },
  ] as unknown as UptimeMonitor[];
  expect(monitorIncidents('s1', monitors)).toEqual([{ id: 'm1', name: 'Checkout API', startedAt: '2026-12-13T06:24:00.000Z', to: '/servers/s1/monitors/m1' }]);
});
