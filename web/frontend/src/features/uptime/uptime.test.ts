import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceHistoryPoint, UptimeMonitor } from '../../services/api';
import { combineBuckets, mergeBuckets } from './uptimeBuckets';
import { uptimeKpis } from './uptimeKpis';
import { uptimeState } from './uptimeState';

const bucket = (time: string, uptimePct: number, total: number): ServiceHistoryPoint => ({ time, uptimePct, total, latencyMs: 0 });

describe('mergeBuckets', () => {
  it('weights each slot by check count and keeps a trailing half slot', () => {
    const slots = mergeBuckets([bucket('a', 100, 3), bucket('b', 0, 1), bucket('c', 50, 2)]);
    expect(slots).toEqual([{ total: 4, pct: 75 }, { total: 2, pct: 50 }]);
  });

  it('treats a slot without checks as 0% with no checks, not as NaN', () => {
    expect(mergeBuckets([bucket('a', 100, 0), bucket('b', 100, 0)])).toEqual([{ total: 0, pct: 0 }]);
  });
});

describe('combineBuckets', () => {
  it('merges monitors by time, weighted by checks, oldest first', () => {
    const a = [bucket('2026-11-30T01:00:00Z', 100, 1), bucket('2026-11-30T00:00:00Z', 100, 2)];
    const b = [bucket('2026-11-30T01:00:00Z', 0, 3)];
    expect(combineBuckets([a, b]).map(p => [p.time, p.uptimePct, p.total])).toEqual([
      ['2026-11-30T00:00:00Z', 100, 2],
      ['2026-11-30T01:00:00Z', 25, 4],
    ]);
  });

  it('does not change the input series', () => {
    const a = [bucket('t', 100, 1)];
    combineBuckets([a, [bucket('t', 0, 1)]]);
    expect(a[0]).toEqual(bucket('t', 100, 1));
  });
});

describe('uptimeKpis', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T00:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  const cert = (certExpiresAt: string) => uptimeKpis({ uptime24h: 99.5, certExpiresAt })[2];

  it('shows a missing uptime as - and 0% as a real value', () => {
    expect(uptimeKpis({ uptime24h: null, uptime30d: 0 }).map(s => s.value)).toEqual(['-', '0.00%']);
  });

  it('warns 14 days before the certificate expires and errors after', () => {
    expect(cert('2026-12-15T00:00:00Z')).toMatchObject({ value: '15일 남음', tone: undefined });
    expect(cert('2026-12-14T00:00:00Z')).toMatchObject({ value: '14일 남음', tone: 'warn' });
    // Days are rounded down, like the server's CertDaysLeft, so later today is 0 days.
    expect(cert('2026-11-30T12:00:00Z')).toMatchObject({ value: '오늘 만료', tone: 'warn' });
    expect(cert('2026-11-29T00:00:00Z')).toMatchObject({ value: '만료됨', tone: 'error' });
  });

  it('warns at the enabled certificate rule threshold instead of 14 days', () => {
    expect(uptimeKpis({ certExpiresAt: '2026-12-15T00:00:00Z', certWarnDays: 30 })[2].tone).toBe('warn');
    expect(uptimeKpis({ certExpiresAt: '2026-12-10T00:00:00Z', certWarnDays: 7 })[2].tone).toBeUndefined();
  });

  it('has no certificate stat without a certificate', () => {
    expect(uptimeKpis({ uptime24h: 1 })).toHaveLength(2);
  });
});

describe('uptimeState', () => {
  const monitor = (patch: Partial<UptimeMonitor>) => ({ isActive: true, status: 'healthy', ...patch }) as UptimeMonitor;

  it('reports a paused monitor as paused whatever its last status', () => {
    expect(uptimeState(monitor({ isActive: false, status: 'unhealthy' }))).toBe('paused');
    expect(uptimeState(monitor({ status: 'unhealthy' }))).toBe('down');
    expect(uptimeState(monitor({ status: 'unknown' as UptimeMonitor['status'] }))).toBe('waiting');
  });
});
