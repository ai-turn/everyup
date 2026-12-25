import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceHistoryPoint, UptimeMonitor } from '../../services/api';
import { combineBuckets, mergeBuckets, slotKind, STRIP_SLOTS, stripLabel, stripSlots, worstBuckets, type SlotKind } from './uptimeBuckets';
import { formatUptimePair, latencyText, matchesMonitorSearch, uptimeFigure, uptimeText } from './monitorKind';
import { certWarnDaysOf, dockerCheckShare, dockerUptimeFigures, uptimeKpis } from './uptimeKpis';
import { checkFailureText, checkHistoryNote, ongoingOutage, uptimeState, withRawError } from './uptimeState';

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

describe('stripSlots', () => {
  // 지금(12:05)이 든 20분 버킷이 12:00~12:20이라 창은 어제 12:20~오늘 12:20, 칸은 40분씩 36개다.
  const now = Date.parse('2026-11-30T12:05:00Z');
  const at = (iso: string, uptimePct: number, total: number) => bucket(iso, uptimePct, total);

  it('always draws 36 slots of no data when there are no checks', () => {
    const slots = stripSlots([], now);
    expect(slots).toHaveLength(STRIP_SLOTS);
    expect(slots.every((slot) => slotKind(slot) === 'none')).toBe(true);
  });

  it('places a single bucket at its time instead of filling the strip', () => {
    const kinds = stripSlots([at('2026-11-30T12:00:00Z', 100, 3)], now).map(slotKind);
    expect(kinds[STRIP_SLOTS - 1]).toBe('ok');
    expect(kinds.filter((kind) => kind === 'none')).toHaveLength(STRIP_SLOTS - 1);
  });

  it('merges the two 20-minute buckets of a slot by check count and drops buckets older than the window', () => {
    const slots = stripSlots([
      at('2026-11-29T12:00:00Z', 0, 5), // 창 밖(창은 12:20부터)
      at('2026-11-29T12:20:00Z', 100, 3),
      at('2026-11-29T12:40:00Z', 0, 1),
      at('2026-11-30T00:20:00Z', 50, 2),
    ], now);
    expect(slots[0]).toEqual({ total: 4, pct: 75 });
    expect(slots[18]).toEqual({ total: 2, pct: 50 });
    expect(slots.reduce((sum, slot) => sum + slot.total, 0)).toBe(6);
  });
});

describe('stripLabel', () => {
  const kinds = (...list: SlotKind[]) => list;

  it('does not call a strip without checks all successful', () => {
    expect(stripLabel(kinds('none', 'none'))).toBe('24시간 체크 없음');
    expect(stripLabel(kinds('none', 'maintenance'))).toBe('24시간 체크 없음, 점검 구간 1개');
  });

  it('counts slots without checks next to a clean result', () => {
    expect(stripLabel(kinds('ok', 'ok'))).toBe('24시간 체크 모두 성공');
    expect(stripLabel(kinds('none', 'ok'))).toBe('24시간 체크 모두 성공, 체크 없는 구간 1개');
  });

  it('names failed and partly failed slots', () => {
    expect(stripLabel(kinds('fail', 'partial', 'ok', 'none'))).toBe('24시간 중 실패 구간 1개, 일부 실패 구간 1개, 체크 없는 구간 1개');
    expect(stripLabel(kinds('partial', 'maintenance', 'ok'))).toBe('24시간 중 일부 실패 구간 1개, 점검 구간 1개');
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

describe('worstBuckets', () => {
  // 서버의 띠는 숫자(가장 낮은 모니터)와 같은 기준이다: 칸마다 그 시간대에 가장 나빴던 모니터의 결과.
  it('takes the lowest uptime among monitors with checks at each time, oldest first', () => {
    const a = [bucket('2026-11-30T01:00:00Z', 100, 5), bucket('2026-11-30T00:00:00Z', 50, 2)];
    const b = [bucket('2026-11-30T01:00:00Z', 0, 1), bucket('2026-11-30T00:00:00Z', 100, 9)];
    expect(worstBuckets([a, b]).map(p => [p.time, p.uptimePct, p.total])).toEqual([
      ['2026-11-30T00:00:00Z', 50, 2],
      ['2026-11-30T01:00:00Z', 0, 1],
    ]);
  });

  it('a monitor without checks does not hide a failing one, and maintenance shows when nothing was checked', () => {
    expect(worstBuckets([[bucket('t', 0, 0)], [bucket('t', 100, 3)]])[0]).toMatchObject({ uptimePct: 100, total: 3 });
    const paused = { ...bucket('t', 0, 0), maintenance: 4 };
    expect(worstBuckets([[bucket('t', 0, 0)], [paused]])[0]).toEqual(paused);
  });
});

describe('uptimeKpis', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T00:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  const cert = (certExpiresAt: string) => uptimeKpis({ uptime24h: 99.5, certExpiresAt })[1];

  it('makes 90 days the one headline and puts 30 days then 24 hours on the line below; 0% is a real value', () => {
    expect(uptimeKpis({ uptime90d: 99.99, uptime30d: 0, uptime24h: 99.55 })).toEqual([{ label: '90일 업타임', value: '99.99', unit: '%', detail: '30일 0.00% · 24시간 99.55%' }]);
    expect(uptimeKpis({ uptime24h: null })[0]).toMatchObject({ value: '-', detail: undefined });
    expect(uptimeKpis({ uptime90d: 99.87, name: '응답률' })[0].label).toBe('90일 응답률');
  });

  it('shows a failed 30-day fetch as 확인 불가, not as - (no checks yet)', () => {
    expect(uptimeKpis({ uptime24h: 99.5, uptime30d: 'failed' })[0].detail).toBe('30일 확인 불가 · 24시간 99.50%');
  });

  it('warns 14 days before the certificate expires and errors after', () => {
    expect(cert('2026-12-15T00:00:00Z')).toMatchObject({ value: '15', unit: '일 남음', tone: undefined });
    expect(cert('2026-12-14T00:00:00Z')).toMatchObject({ value: '14', unit: '일 남음', tone: 'warn' });
    // Days are rounded down, like the server's CertDaysLeft, so later today is 0 days.
    expect(cert('2026-11-30T12:00:00Z')).toMatchObject({ value: '오늘 만료', tone: 'warn' });
    expect(cert('2026-11-29T00:00:00Z')).toMatchObject({ value: '만료됨', tone: 'error' });
  });

  it('warns at the enabled certificate rule threshold instead of 14 days', () => {
    expect(uptimeKpis({ certExpiresAt: '2026-12-15T00:00:00Z', certWarnDays: 30 })[1].tone).toBe('warn');
    expect(uptimeKpis({ certExpiresAt: '2026-12-10T00:00:00Z', certWarnDays: 7 })[1].tone).toBeUndefined();
  });

  it('has no certificate stat without a certificate', () => {
    expect(uptimeKpis({ uptime24h: 1 })).toHaveLength(1);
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

// 아래는 e2e(uptime-search·uptime-docker·uptime-docker-list·uptime-workspace·uptime-checks)에서 옮긴 규칙이다.
const probe = (patch: Partial<UptimeMonitor>) => ({ id: 'm', name: 'Public API', type: 'http', url: 'https://api.example.com/health', interval: 30, isActive: true, status: 'healthy', ...patch }) as UptimeMonitor;

describe('matchesMonitorSearch', () => {
  const tcp = probe({ name: 'Database', type: 'tcp', url: 'db.example.com', port: 5432 });

  it('matches names without case or outer whitespace sensitivity', () => {
    for (const query of [' public aPI ', 'api', '']) expect(matchesMonitorSearch(probe({}), query), query).toBe(true);
    expect(matchesMonitorSearch(tcp, 'DaTaBaSe')).toBe(true);
    expect(matchesMonitorSearch(tcp, 'api')).toBe(false);
  });

  it('matches the displayed HTTP address and the TCP host with its port', () => {
    expect(matchesMonitorSearch(probe({}), 'HTTPS://API.EXAMPLE.COM/HEALTH')).toBe(true);
    for (const query of ['db.example.com:5432', '5432']) expect(matchesMonitorSearch(tcp, query), query).toBe(true);
    expect(matchesMonitorSearch(probe({}), 'docker-api:8080')).toBe(false);
  });
});

describe('uptimeFigure', () => {
  it.each([[99.997, '99.99'], [7_775_999 / 7_776_000 * 100, '99.99'], [100, '100.00'], [0, '0.00'], [8.2, '8.20'], [57 / 100 * 100, '57.00'], [99.5, '99.50']])(
    'cuts %s to %s, so an outage never reads as 100.00', (percent, text) => { expect(uptimeFigure(percent)).toBe(text); });
});

describe('list figures', () => {
  it('shows 90-day uptime as the headline with 24h beside it, and 0% is a value, not "no data"', () => {
    expect(uptimeText(probe({ uptime90d: 99.5, uptime: 10 }))).toBe('99.50%');
    expect(uptimeText(probe({ uptime90d: 0 }))).toBe('0.00%');
    expect(uptimeText(probe({ uptime: 99 }))).toBe('-');
    expect(formatUptimePair(99.99, 99.5)).toEqual({ value: '99.99%', detail: '24시간 99.50%' });
    expect(formatUptimePair(undefined, undefined)).toEqual({ value: '-', detail: undefined });
    expect(latencyText(probe({ responseTime: 1200 }))).toBe('1,200\u00a0ms');
    expect(latencyText(probe({}))).toBe('-');
  });
});

describe('inline check history', () => {
  const incident = { source: 'uptime', targetName: 'Public API', targetPath: '/x', startedAt: '2026-11-30T00:00:00Z', durationSec: 60, active: true } as UptimeMonitor['activeIncident'];
  const check = {} as NonNullable<UptimeMonitor['recentChecks']>[number];

  it('tells waiting, unavailable and paused apart instead of showing a check', () => {
    expect(checkHistoryNote(probe({ status: 'unknown' as UptimeMonitor['status'], recentChecks: [] }))).toBe('첫 체크 대기');
    expect(checkHistoryNote(probe({ type: 'push', recentChecks: [] }))).toBe('첫 신호 대기');
    expect(checkHistoryNote(probe({}))).toBe('체크 기록 확인 불가');
    expect(checkHistoryNote(probe({ isActive: false, status: 'unhealthy', recentChecks: [] }))).toBe('체크 기록 없음');
    expect(checkHistoryNote(probe({ recentChecks: [check] }))).toBeNull();
  });

  it('does not invent an ongoing outage for a paused, waiting or unverified monitor', () => {
    expect(ongoingOutage(probe({ status: 'unhealthy', activeIncident: incident }))).toBe(incident);
    expect(ongoingOutage(probe({ status: 'unhealthy', activeIncident: incident }), true)).toBeUndefined();
    expect(ongoingOutage(probe({ isActive: false, status: 'unhealthy', activeIncident: incident }))).toBeUndefined();
    expect(ongoingOutage(probe({ status: 'unknown' as UptimeMonitor['status'], activeIncident: incident }))).toBeUndefined();
  });
});

describe('dockerUptimeFigures', () => {
  const day = (daysAgo: number, healthyChecks: number, totalChecks: number) =>
    ({ date: new Date(Date.parse('2026-11-30T00:00:00Z') - daysAgo * 86_400_000).toISOString().slice(0, 10), uptimePct: 0, healthyChecks, totalChecks });

  it('weights 24h by checks per bucket and 30/90 days by checks per day', () => {
    const figures = dockerUptimeFigures([bucket('a', 100, 9), bucket('b', 0, 1)], [day(0, 9, 10), day(1, 90, 90), day(40, 0, 100)]);
    expect(figures).toEqual({ uptime24h: 90, uptime30d: 99, uptime90d: 49.5 });
  });

  it('gives the server overview the same 90-day figure as the container page', () => {
    const days = [day(0, 0, 1), day(1, 99, 99)].map((row) => ({ ...row, uptimePct: row.healthyChecks / row.totalChecks * 100 }));
    expect(dockerCheckShare(days)).toBe(99);
    expect(dockerUptimeFigures([], days).uptime90d).toBe(99);
  });

  it('reads no checks as unknown, not 0%', () => {
    const unknown = { uptime24h: null, uptime30d: null, uptime90d: null };
    expect(dockerUptimeFigures([], [])).toEqual(unknown);
    expect(dockerUptimeFigures([bucket('a', 100, 0)], [day(0, 0, 0)])).toEqual(unknown);
  });
});

describe('certWarnDaysOf', () => {
  it('warns at the most generous enabled certificate rule, or the default without one', () => {
    const rule = (threshold: number) => ({ threshold }) as Parameters<typeof certWarnDaysOf>[0][number];
    expect(certWarnDaysOf([rule(7), rule(30)])).toBe(30);
    expect(certWarnDaysOf([])).toBeUndefined();
  });
});

describe('checkFailureText', () => {
  it('does not repeat the status code a readable message already leads with', () => {
    expect(checkFailureText({ statusCode: 503, errorMessage: 'HTTP 503: 서버 오류 응답입니다' })).toBe('HTTP 503: 서버 오류 응답입니다');
  });

  it('keeps the code in front of older raw messages and connection errors', () => {
    expect(checkFailureText({ statusCode: 503, errorMessage: 'Non-2xx status: 503' })).toBe('HTTP 503, Non-2xx status: 503');
    expect(checkFailureText({ errorMessage: '연결이 거부되었습니다' })).toBe('연결이 거부되었습니다');
  });
});

describe('withRawError', () => {
  it('adds the raw error only when there is one that says something else', () => {
    expect(withRawError('연결이 거부되었습니다', 'dial tcp: connection refused')).toBe('연결이 거부되었습니다 · 원문: dial tcp: connection refused');
    expect(withRawError('upstream timeout')).toBe('upstream timeout');
    expect(withRawError('same', 'same')).toBe('same');
  });
});
