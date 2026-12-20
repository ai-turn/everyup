import { describe, expect, it } from 'vitest';
import type { ServiceHistoryPoint } from '../../services/api';
import { responsePoints, responseSlots, responseSummary } from './responseSlots';

// e2e uptime-detail-extras·uptime-docker에서 옮긴 계산. 선이 끊기는 모양과 툴팁은 e2e(uptime-response)가 본다.
const MIN = 60_000;
const loadedAt = Date.parse('2026-11-30T12:00:00Z');
const point = (minutesAgo: number, latencyMs: number, uptimePct: number, total: number): ServiceHistoryPoint =>
  ({ time: new Date(loadedAt - minutesAgo * MIN).toISOString(), latencyMs, uptimePct, total });

describe('responseSlots', () => {
  it('counts failed checks from the uptime share and drops latency when every check failed', () => {
    const slots = responseSlots([point(10, 100, 50, 10), point(5, 0, 0, 1), point(2, 80, 100, 3)], loadedAt - 6 * 60 * MIN, loadedAt, 5 * MIN);
    expect(slots.map((slot) => [slot.state, slot.failedChecks, slot.latencyMs])).toEqual([['partial', 5, 100], ['down', 1, null], ['up', 0, 80]]);
  });

  it('passes the server p95 through and has none where the server gave none (under 20 successful checks)', () => {
    const slots = responseSlots([{ ...point(10, 100, 100, 40), p95Ms: 180 }, point(5, 100, 100, 4)], loadedAt - 6 * 60 * MIN, loadedAt, 5 * MIN);
    expect(slots.map((slot) => slot.p95Ms)).toEqual([180, null]);
  });

  it('keeps only buckets with checks inside the chart window', () => {
    const slots = responseSlots([point(400, 100, 100, 1), point(10, 100, 100, 0), point(-1, 100, 100, 1), point(10, 120, 100, 2)], loadedAt - 6 * 60 * MIN, loadedAt, 5 * MIN);
    expect(slots.map((slot) => slot.totalChecks)).toEqual([2]);
  });
});

describe('responseSummary', () => {
  it('counts real checks and weights the average by successful checks', () => {
    const slots = responseSlots([point(10, 100, 50, 10), point(5, 300, 100, 2)], loadedAt - 6 * 60 * MIN, loadedAt, 5 * MIN);
    const summary = responseSummary(slots);
    expect(summary.total).toBe(12);
    expect(summary.failed).toBe(5);
    expect(Math.round(summary.average!)).toBe(157);
  });

  it('does not let a bucket where every check failed pull the average down', () => {
    const slots = responseSlots([point(2, 100, 100, 9), point(1, 0, 0, 1)], loadedAt - 60 * MIN, loadedAt, MIN);
    expect(responseSummary(slots)).toEqual({ total: 10, failed: 1, average: 100 });
  });

  it('has no average without a successful check', () => {
    expect(responseSummary([]).average).toBeNull();
  });
});

describe('responsePoints', () => {
  it('fills empty buckets with explicit null rows and marks a point with no neighbours as isolated', () => {
    const from = loadedAt - 4 * MIN;
    const slots = responseSlots([point(2, 90, 100, 1)], from, loadedAt, MIN);
    const points = responsePoints(slots, [from, loadedAt], MIN);
    expect(points.map((p) => p.missing)).toEqual([true, true, false, true, true]);
    expect(points[2]).toMatchObject({ latencyMs: 90, isolated: true });
    expect(points[4].end).toBe(loadedAt);
  });
});
