import { afterEach, describe, expect, it, vi } from 'vitest';
import { dayClass, historySlots, historySummary } from './historyDays';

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
      expect([0, 1, 28, 35, 88, 89].map((index) => dayClass(slots[index].day)))
        .toEqual(['bg-crit', 'bg-surface-hover', 'bg-attn', 'bg-attn', 'bg-attn', 'bg-ok']);
      // A day with no record keeps its own date, so the caption can say "기록 없음".
      expect(slots[1]).toEqual({ date: '2026-02-02', day: null });
      expect(historySummary(slots)).toEqual({ partialDays: 3, downDays: 1, maintenanceDays: 0, recordedDays: 5 });
    });
  }

  it('has no recorded day without history (unknown, not 0%)', () => {
    expect(historySummary(historySlots([]))).toMatchObject({ recordedDays: 0, downDays: 0 });
  });
});

describe('dayClass', () => {
  it('puts a failure outside maintenance ahead of the maintenance hatch', () => {
    expect(dayClass({ date: 'd', uptime: 40, maintenance: ['x'] })).toBe('bg-crit');
    expect(dayClass({ date: 'd', uptime: 99, maintenance: ['x'] })).toBe('bg-attn');
    expect(dayClass({ date: 'd', maintenance: ['x'] })).toBe('bg-maintenance');
    expect(dayClass({ date: 'd', uptime: 100 })).toBe('bg-ok');
  });

  // 감사 M8: 체크 721회 중 13회 실패(99.55%)인 오늘이 초록이고 머리글이 `일부 실패 0일`이었다.
  it('counts a day with any failed check as partial, matching the backend day status', () => {
    expect(dayClass({ date: 'd', uptime: 99.55 })).toBe('bg-attn');
    expect(historySummary([{ day: { date: 'd', uptime: 99.99 } }])).toMatchObject({ partialDays: 1 });
  });
});
