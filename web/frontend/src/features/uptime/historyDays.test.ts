import { afterEach, describe, expect, it, vi } from 'vitest';
import { dayKind, historySlots, historySummary } from './historyDays';

// e2e uptime-history.spec.ts에서 옮겼다. 키보드·hover 캡션은 e2e(Asia/Seoul)가 계속 본다.
const days = [
  { date: '2026-01-31', uptime: 0 }, { date: '2026-02-01', uptime: 0 },
  { date: '2026-03-01', uptime: 99.4 }, { date: '2026-03-08', uptime: 99.5 },
  { date: '2026-04-30', uptime: 50 }, { date: '2026-05-01', uptime: 100 }, { date: '2026-05-02', uptime: 0 },
];
afterEach(() => { vi.unstubAllEnvs(); });

describe('historySlots', () => {
  for (const tz of ['Asia/Seoul', 'America/New_York']) {
    it(`gives each of the 90 calendar days one slot in ${tz}, across the DST change`, () => {
      vi.stubEnv('TZ', tz);
      const slots = historySlots(days, new Date('2026-05-01T12:00:00Z'));
      expect(slots).toHaveLength(90);
      expect(slots[0].date).toBe('2026-02-01');
      expect(slots[89].date).toBe('2026-05-01');
      expect(new Set(slots.map((slot) => slot.date)).size).toBe(90);
      expect([0, 1, 28, 35, 88, 89].map((index) => dayKind(slots[index].day)))
        .toEqual(['fail', 'none', 'partial', 'partial', 'partial', 'ok']);
      // A day with no record keeps its own date, so the caption can say "기록 없음".
      expect(slots[1]).toEqual({ date: '2026-02-02', day: null });
      expect(historySummary(slots)).toEqual({ partialDays: 3, downDays: 1, maintenanceDays: 0, recordedDays: 5, complete: false });
    });
  }

  it('has no recorded day without history (unknown, not 0%)', () => {
    expect(historySummary(historySlots([]))).toMatchObject({ recordedDays: 0, downDays: 0, complete: false });
  });

  it('is complete when only today has no check yet', () => {
    const slots = historySlots([]).map((slot) => ({ day: { date: slot.date, uptime: 100 } as { date: string; uptime: number } | null }));
    expect(historySummary([...slots.slice(0, -1), { day: null }])).toMatchObject({ recordedDays: 89, complete: true });
    expect(historySummary([{ day: null }, ...slots.slice(1)])).toMatchObject({ recordedDays: 89, complete: false });
  });
});

describe('dayKind', () => {
  it('puts a failure outside maintenance ahead of the maintenance hatch', () => {
    expect(dayKind({ date: 'd', uptime: 40, maintenance: ['x'] })).toBe('fail');
    expect(dayKind({ date: 'd', uptime: 99, maintenance: ['x'] })).toBe('partial');
    expect(dayKind({ date: 'd', maintenance: ['x'] })).toBe('maintenance');
    expect(dayKind({ date: 'd', uptime: 100 })).toBe('ok');
  });

  // 감사 detail-uptime 8: `fail`은 업타임 50% 미만인 날이다. 0%가 아니어도 세므로 "전체 실패"라 부르지 않는다.
  it('calls a day under 50% uptime "절반 이상 실패", not a full failure', () => {
    expect(dayKind({ date: 'd', uptime: 49.9 })).toBe('fail');
    expect(dayKind({ date: 'd', uptime: 50 })).toBe('partial');
  });

  // 감사 M8: 체크 721회 중 13회 실패(99.55%)인 오늘이 초록이고 머리글이 `일부 실패 0일`이었다.
  it('counts a day with any failed check as partial, matching the backend day status', () => {
    expect(dayKind({ date: 'd', uptime: 99.55 })).toBe('partial');
    expect(historySummary([{ day: { date: 'd', uptime: 99.99 } }])).toMatchObject({ partialDays: 1 });
  });
});
