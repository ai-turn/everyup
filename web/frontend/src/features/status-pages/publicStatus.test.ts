import { describe, expect, it } from 'vitest';
import type { PublicMonitor, PublicStatusPage } from '../../services/api/statusPages';
import { dateIn, daySlots, dayTone, formatDay, formatDuration, formatPercent, pageSummary } from './publicStatus';

const monitor = (name: string, status: PublicMonitor['status'], extra: Partial<PublicMonitor> = {}): PublicMonitor =>
  ({ name, status, uptime: 100, days: [], ...extra });

const page = (monitors: PublicMonitor[], extra: Partial<PublicStatusPage> = {}): PublicStatusPage => ({
  name: 'Acme', theme: 'visitor', timezone: 'Asia/Seoul', showUptime: true, showIncidents: true, showMaintenance: true,
  showResponseTime: false, items: [{ section: 'API' }, ...monitors.map((m) => ({ monitor: m }))], incidents: [],
  generatedAt: '2026-12-01T12:40:00Z', ...extra,
});

const now = new Date('2026-12-01T12:40:00Z');

describe('pageSummary', () => {
  it('says all is well with the count and the last check', () => {
    expect(pageSummary(page([monitor('웹', 'up'), monitor('API', 'paused')], { lastCheckAt: '2026-12-01T12:39:00Z' }), now))
      .toEqual({ tone: 'healthy', title: '모든 시스템 정상', sub: '모니터 2개, 마지막 확인 1분 전', band: 'ok' });
  });

  it('names the down monitor and how long it has been down', () => {
    const summary = pageSummary(page([monitor('웹', 'up'), monitor('관리자 콘솔', 'down', { downSince: '2026-12-01T12:26:00Z' })]), now);
    expect(summary).toMatchObject({ tone: 'error', title: '일부 시스템 장애', sub: '관리자 콘솔 응답 없음, 14분째', band: 'incident' });
  });

  it('does not call a full outage partial', () => {
    expect(pageSummary(page([monitor('웹', 'down'), monitor('API', 'down')]), now).title).toBe('모든 시스템 장애');
  });

  it('waits when nothing has been checked and says so when nothing is published', () => {
    expect(pageSummary(page([monitor('웹', 'pending')]), now).title).toBe('확인 대기 중');
    expect(pageSummary(page([]), now).title).toBe('공개한 모니터가 없습니다');
  });
});

describe('daySlots', () => {
  it('ends on today, oldest first, and leaves unrecorded days empty', () => {
    const slots = daySlots([{ date: '2026-12-01', uptime: 99 }, { date: '2026-11-30', uptime: 40 }], '2026-12-01', 3);
    expect(slots).toEqual([{ date: '2026-11-29', uptime: null }, { date: '2026-11-30', uptime: 40 }, { date: '2026-12-01', uptime: 99 }]);
  });

  it('keeps 90 distinct dates across month ends', () => {
    const slots = daySlots([], '2026-03-01');
    expect(new Set(slots.map((s) => s.date)).size).toBe(90);
    expect(slots[89].date).toBe('2026-03-01');
    expect(slots[88].date).toBe('2026-02-28');
  });
});

describe('formatting', () => {
  it('uses the app bar cut-offs', () => {
    expect([null, 100, 99.5, 99.4, 50, 49.9].map(dayTone)).toEqual(['none', 'ok', 'ok', 'partial', 'partial', 'down']);
  });

  it('floors percentages so 99.996 never reads 100', () => {
    expect(formatPercent(99.996)).toBe('99.99%');
    expect(formatPercent(100)).toBe('100.00%');
  });

  it('formats durations in Korean units', () => {
    expect([10_000, 23 * 60_000, 65 * 60_000, 120 * 60_000, 27 * 3_600_000].map(formatDuration)).toEqual(['1분', '23분', '1시간 5분', '2시간', '1일 3시간']);
  });

  it('reads days in the page zone', () => {
    // 2026-12-01 20:00 UTC is already 12월 2일 in Seoul.
    expect(dateIn('Asia/Seoul', new Date('2026-12-01T20:00:00Z'))).toBe('2026-12-02');
    expect(formatDay('2026-12-01T20:00:00Z', 'Asia/Seoul', new Date('2026-12-01T21:00:00Z'))).toBe('오늘');
    expect(formatDay('2026-11-28T00:12:00Z', 'Asia/Seoul', now)).toBe('11월 28일');
  });
});
