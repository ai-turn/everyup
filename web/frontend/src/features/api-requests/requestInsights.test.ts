import { describe, expect, test } from 'vitest';
import type { UptimeMonitor } from '../../services/api';
import { bucketWindow, fillSlots, groupKey, judgeRecent, monitorIncidents } from './requestInsights';

test('error selection distinguishes messages, including an absent message', () => {
  const endpoint = { method: 'POST', path: '/v1/orders', statusCode: 503 };
  expect(groupKey({ ...endpoint, message: 'timeout' })).not.toBe(groupKey({ ...endpoint, message: 'refused' }));
  expect(groupKey({ ...endpoint, message: '' })).not.toBe(groupKey({ ...endpoint, message: 'timeout' }));
});

describe('judgeRecent', () => {
  const calm = { errorRate: 0.2, p95: 120 };
  test('errors well above last week read as higher than usual', () => {
    expect(judgeRecent({ count: 60, errorCount: 20, p95: 130 }, calm)).toEqual({ verdict: '평소보다 높음', errorRate: 33.3 });
  });
  test('slow responses alone read as higher than usual', () => {
    expect(judgeRecent({ count: 60, errorCount: 0, p95: 1032 }, calm)).toMatchObject({ verdict: '평소보다 높음', errorRate: 0 });
  });
  test('a 1% error rate that last week also had is the usual level', () => {
    expect(judgeRecent({ count: 200, errorCount: 2, p95: 118 }, { errorRate: 0.8, p95: 122 })).toEqual({ verdict: '평소 수준', errorRate: 1 });
  });
  test('without last week only the absolute error rate decides, and the verdict stays silent', () => {
    expect(judgeRecent({ count: 100, errorCount: 0, p95: 118 }, { errorRate: null, p95: null })).toEqual({ verdict: null, errorRate: 0 });
    expect(judgeRecent({ count: 100, errorCount: 3, p95: 118 }, { errorRate: null, p95: null })).toMatchObject({ verdict: '평소보다 높음' });
  });
  test('a high error rate is never the usual level, even when last week was as bad', () => {
    expect(judgeRecent({ count: 3, errorCount: 3, p95: 5001 }, { errorRate: 60, p95: 5000 })).toEqual({ verdict: '오류율 높음', errorRate: 100 });
    expect(judgeRecent({ count: 100, errorCount: 19, p95: 118 }, { errorRate: 15, p95: 120 })).toMatchObject({ verdict: '평소 수준' });
  });
  test('no requests is unknown, not healthy', () => {
    expect(judgeRecent({ count: 0, errorCount: 0, p95: null }, calm)).toEqual({ verdict: null, errorRate: null });
  });
});

test('bucketWindow covers one bucket without touching the next', () => {
  const at = Date.parse('2026-12-13T06:10:00.000Z');
  expect(bucketWindow(at, 10)).toEqual({ from: '2026-12-13T06:10:00.000Z', to: '2026-12-13T06:19:59.999Z' });
});

test('fillSlots lines sparse points up with the window and fills gaps with 0', () => {
  const window = { from: '2026-12-13T06:00:00.000Z', to: '2026-12-13T06:49:00.000Z' };
  const points = [{ time: '2026-12-13T06:10:00.000Z', count: 3 }, { time: '2026-12-13T06:40:00.000Z', count: 7 }];
  expect(fillSlots(points, window, 10, (p) => p.count, 0)).toEqual([0, 3, 0, 0, 7]);
  expect(fillSlots(undefined, window, 10, () => 1, 0)).toEqual([0, 0, 0, 0, 0]);
  expect(fillSlots(points, window, 10, (p) => p.count, null)).toEqual([null, 3, null, null, 7]);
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
