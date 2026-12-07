import { describe, expect, it } from 'vitest';
import { formatAgo, formatDate, formatDuration } from './incidentFormat';

describe('formatDuration', () => {
  it('uses at most two units and drops a zero second unit', () => {
    expect([0, 59, 60, 3599, 3600, 3660, 86399, 86400, 90000].map(formatDuration))
      .toEqual(['0초', '59초', '1분', '59분', '1시간', '1시간 1분', '23시간 59분', '1일', '1일 1시간']);
  });
});

describe('formatAgo', () => {
  it('reads seconds, minutes, hours and days', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    expect([8_000, 180_000, 7_200_000, 4 * 86_400_000].map((ms) => formatAgo(now - ms, now)))
      .toEqual(['8초 전', '3분 전', '2시간 전', '4일 전']);
  });
});

describe('formatDate', () => {
  it('reads a date key as the local day', () => {
    expect(formatDate('2026-12-05')).toBe('12월 5일');
  });
});
