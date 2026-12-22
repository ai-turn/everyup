import { expect, test, vi } from 'vitest';
import type { ApiRequestStatusSummary } from '../../services/api';
import { loadRecentRequestStatus } from './recentRequestStatus';

const summary = (over: Partial<ApiRequestStatusSummary> = {}): ApiRequestStatusSummary => ({
  count2xx: 100, count3xx: 0, count4xx: 0, count5xx: 0, countOther: 0, errorCount: 0, p95: 120, timed: 100, ...over,
});

test('uses whole-window percentiles and the same ten minutes last week, independent of chart range', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(summary({ p95: 240 })).mockResolvedValueOnce(summary());
  const result = await loadRecentRequestStatus(fetch, Date.parse('2026-12-13T06:03:00Z'));
  expect(fetch.mock.calls).toEqual([
    [{ from: '2026-12-13T05:53:00.000Z', to: '2026-12-13T06:03:00.000Z' }],
    [{ from: '2026-12-06T05:53:00.000Z', to: '2026-12-06T06:03:00.000Z' }],
  ]);
  expect(result).toEqual({ recent: { count: 100, errorCount: 0, p95: 240 }, baseline: { count: 100, errorCount: 0, errorRate: 0, p95: 120 } });
});

test('missing comparison data does not discard the recent status, and unknown durations stay unknown', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(summary({ timed: 0 })).mockRejectedValueOnce(new Error('unavailable'));
  expect(await loadRecentRequestStatus(fetch)).toEqual({ recent: { count: 100, errorCount: 0, p95: null }, baseline: { count: null, errorCount: null, errorRate: null, p95: null } });
});

test('a recent summary failure can be retried instead of claiming zero requests', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(summary());
  await expect(loadRecentRequestStatus(fetch)).rejects.toThrow('unavailable');
});
