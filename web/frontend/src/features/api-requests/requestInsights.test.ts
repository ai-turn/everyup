import { describe, expect, test } from 'vitest';
import type { ApiRequestStatBucket, UptimeMonitor } from '../../services/api';
import { baselineFrom, bucketWindow, fillSlots, judgeRecent, monitorIncidents, sumBuckets } from './requestInsights';

const bucket = (over: Partial<ApiRequestStatBucket>): ApiRequestStatBucket => ({
  time: '2026-12-13T06:00:00.000Z', count: 0, errorCount: 0, count2xx: 0, count3xx: 0, count4xx: 0, count5xx: 0, p50: 0, p95: 0, p99: 0, timed: 0, ...over,
});

describe('judgeRecent', () => {
  const calm = { errorRate: 0.2, p95: 120 };
  test('errors well above last week read as higher than usual', () => {
    expect(judgeRecent({ count: 60, errorCount: 20, p95: 130 }, calm)).toEqual({ tone: 'error', verdict: '평소보다 높음', errorRate: 33.3 });
  });
  test('slow responses alone read as higher than usual', () => {
    expect(judgeRecent({ count: 60, errorCount: 0, p95: 1032 }, calm)).toMatchObject({ tone: 'error', verdict: '평소보다 높음', errorRate: 0 });
  });
  test('a 1% error rate that last week also had is the usual level', () => {
    expect(judgeRecent({ count: 200, errorCount: 2, p95: 118 }, { errorRate: 0.8, p95: 122 })).toEqual({ tone: 'healthy', verdict: '평소 수준', errorRate: 1 });
  });
  test('without last week only the absolute error rate decides, and the verdict stays silent', () => {
    expect(judgeRecent({ count: 100, errorCount: 0, p95: 118 }, { errorRate: null, p95: null })).toEqual({ tone: 'healthy', verdict: null, errorRate: 0 });
    expect(judgeRecent({ count: 100, errorCount: 3, p95: 118 }, { errorRate: null, p95: null })).toMatchObject({ tone: 'error', verdict: '평소보다 높음' });
  });
  test('no requests is unknown, not healthy', () => {
    expect(judgeRecent({ count: 0, errorCount: 0, p95: null }, calm)).toEqual({ tone: 'idle', verdict: null, errorRate: null });
  });
});

test('sumBuckets merges the two slots a 10 minute window can straddle', () => {
  expect(sumBuckets([bucket({ count: 30, errorCount: 1, p95: 90, timed: 30 }), bucket({ count: 30, errorCount: 19, p95: 1032, timed: 30 })]))
    .toEqual({ count: 60, errorCount: 20, p95: 1032 });
  expect(sumBuckets([bucket({ count: 4 })]).p95).toBeNull();
});

test('baselineFrom uses the whole window for the error rate and the median bucket p95', () => {
  expect(baselineFrom([
    bucket({ count: 100, errorCount: 1, p95: 110, timed: 100 }),
    bucket({ count: 100, errorCount: 0, p95: 130, timed: 100 }),
    bucket({ count: 100, errorCount: 0, p95: 900, timed: 100 }),
    bucket({ count: 5, errorCount: 0, timed: 0 }),
  ])).toEqual({ errorRate: 0.3, p95: 130 });
  expect(baselineFrom([])).toEqual({ errorRate: null, p95: null });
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
