import { describe, expect, it } from 'vitest';
import type { RecentRequests } from './recentRequestStatus';
import { errorTrend, trendQuery } from './errorTrend';

const at = Date.parse('2026-12-25T06:04:00Z');
const ready = (count: number, errorCount: number) => ({
  state: 'ready', at, recent: { count, errorCount }, judged: { errorRate: count ? Math.round((errorCount / count) * 1000) / 10 : null },
}) as unknown as Extract<RecentRequests, { state: 'ready' }>;
const bucket = (time: string, count: number, errorCount: number) => ({ time: `2026-12-25T${time}:00Z`, count, errorCount }) as Parameters<typeof errorTrend>[0][number];
const iso = (points: { t: number; v: number }[]) => points.map(({ t, v }) => [new Date(t).toISOString().slice(11, 16), v]);

describe('trendQuery', () => {
  it('asks only for full 10-minute buckets, so the window changes once every 10 minutes', () => {
    expect(trendQuery(at)).toEqual({ from: '2026-12-25T00:00:00.000Z', to: '2026-12-25T06:00:00.000Z', bucketMins: 10 });
    expect(trendQuery(at + 5 * 60_000)).toEqual(trendQuery(at));
    expect(trendQuery(at + 6 * 60_000)).not.toEqual(trendQuery(at));
  });
});

describe('errorTrend', () => {
  it('ends at the value on the card and leaves out a bucket that is not full yet', () => {
    const { few, points } = errorTrend([bucket('05:40', 40, 2), bucket('06:00', 25, 25)], ready(50, 20));
    expect(few).toBe(false);
    expect(iso(points)).toEqual([['05:50', 5], ['06:04', 40]]);
  });

  it('merges quiet buckets until they hold enough requests, so 1 of 3 does not read as 33%', () => {
    const { points } = errorTrend([bucket('05:00', 3, 1), bucket('05:10', 9, 0), bucket('05:20', 8, 0), bucket('05:30', 3, 3)], ready(50, 0));
    expect(iso(points)).toEqual([['05:30', 5], ['06:04', 0]]);
  });

  it('draws counts when the card shows a count, with 0 for buckets the server left out but nothing before the connection', () => {
    const { few, points } = errorTrend([bucket('05:40', 4, 2)], ready(8, 3), Date.parse('2026-12-25T05:30:00Z'));
    expect(few).toBe(true);
    expect(iso(points)).toEqual([['05:40', 0], ['05:50', 2], ['06:00', 0], ['06:04', 3]]);
  });

  it('has no last point without a request in the last 10 minutes', () => {
    expect(iso(errorTrend([bucket('05:00', 40, 4)], ready(0, 0)).points)).toEqual([['05:10', 10]]);
  });
});
