import { describe, expect, it, vi } from 'vitest';
import { formatAgo, formatDate, formatDateTimeRange, formatDuration, formatIncidentTime, formatMs, formatTableTime, withUnit } from './incidentFormat';

describe('formatDuration', () => {
  it('uses at most two units and drops a zero second unit', () => {
    expect([0, 59, 60, 3599, 3600, 3660, 86399, 86400, 90000].map((sec) => formatDuration(sec)))
      .toEqual(['0초', '59초', '1분', '59분', '1시간', '1시간 1분', '23시간 59분', '1일', '1일 1시간']);
  });

  it('keeps every unit of a saved value', () => {
    expect([0, 30, 90, 300, 3661, 5400, 86400, 90061].map((sec) => formatDuration(sec, { exact: true })))
      .toEqual(['0초', '30초', '1분 30초', '5분', '1시간 1분 1초', '1시간 30분', '1일', '1일 1시간 1분 1초']);
  });
});

describe('formatMs', () => {
  it('reads milliseconds below a second and seconds above', () => {
    expect([0.4, 1, 999, 1500].map(formatMs)).toEqual(['<1\u00a0ms', '1\u00a0ms', '999\u00a0ms', '1.50\u00a0s']);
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

describe('formatIncidentTime', () => {
  it('keeps the clock for something that started within a day', () => {
    vi.setSystemTime(new Date('2027-01-01T00:03:00'));
    expect(formatIncidentTime(new Date('2027-01-01T00:01:00').toISOString())).toBe('00:01');
    expect(formatIncidentTime(new Date('2026-12-31T23:57:00').toISOString())).toBe('어제 23:57');
    expect(formatIncidentTime(new Date('2026-12-30T23:57:00').toISOString())).toBe('12월 30일');
  });
});

describe('formatDateTimeRange', () => {
  it.each([
    ['same day', '2026-12-20T15:29:54', '2026-12-20T21:29:54', '12월 20일 15:29:54 ~ 21:29:54'],
    ['across midnight', '2026-12-19T23:55:00', '2026-12-20T00:05:00', '12월 19일 23:55:00 ~ 12월 20일 00:05:00'],
    ['24 hours', '2026-12-19T21:29:54', '2026-12-20T21:29:54', '12월 19일 21:29:54 ~ 12월 20일 21:29:54'],
    ['7 days', '2026-12-18T21:29:54', '2026-12-25T21:29:54', '12월 18일 21:29:54 ~ 12월 25일 21:29:54'],
    ['across years', '2026-12-25T21:29:54', '2027-01-01T21:29:54', '12월 25일 21:29:54 ~ 1월 1일 21:29:54'],
    ['only the day older than 11 months', '2026-01-20T10:00:00', '2026-03-01T10:00:00', '2026년 1월 20일 10:00:00 ~ 3월 1일 10:00:00'],
  ])('formats %s', (_case, from, to, expected) => {
    vi.setSystemTime(new Date('2027-01-02T12:00:00'));
    expect(formatDateTimeRange(Date.parse(from), Date.parse(to), true)).toBe(expected);
  });

  it('defaults to minute precision for chart buckets', () => {
    expect(formatDateTimeRange(Date.parse('2026-12-20T15:29:54'), Date.parse('2026-12-20T21:29:54')))
      .toBe('12월 20일 15:29 ~ 21:29');
  });
});

describe('withUnit', () => {
  const nb = String.fromCharCode(160);
  it('attaches % and Korean units, and spaces Latin units', () => {
    expect(withUnit('72.8', '%')).toBe('72.8%');
    expect(withUnit('584', '건')).toBe('584건');
    expect(withUnit('0.33', '건/s')).toBe('0.33건/s');
    expect(withUnit('120', 'ms')).toBe(`120${nb}ms`);
    expect(withUnit('3.2', 'MiB/s')).toBe(`3.2${nb}MiB/s`);
    expect(withUnit('7', '')).toBe('7');
  });
});

describe('formatTableTime', () => {
  const nb = String.fromCharCode(160);
  it('dates every row once one row is not today, and keeps the date on one line', () => {
    const today = new Date(); today.setHours(20, 16, 0, 0);
    const earlier = new Date(2026, 10, 12, 14, 2);
    expect(formatTableTime(today.toISOString(), false)).toBe('20:16');
    expect(formatTableTime(today.toISOString(), true)).toBe('오늘 20:16');
    expect(formatTableTime(earlier.toISOString(), true)).toBe(`11월${nb}12일 14:02`);
  });
});
