import { describe, expect, it } from 'vitest';
import { isPast, pastRange, rangeName, rangeParams, readRange, shiftRange, stepOf, toRecent, windowOf, withRange, yesterday, zoomRange } from './timeRange';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const now = at(31, 23, 30);
const MIN = 60_000, HOUR = 60 * MIN;

describe('고른 시간', () => {
  it('주소에 남긴 시간을 그대로 읽는다', () => {
    const past = pastRange(at(31, 21, 30), at(31, 22, 20));
    for (const range of ['15m', '6h', '7d', '365d', 'today', past]) expect(readRange(new URLSearchParams(withRange('/a?x=1', range).split('?')[1]))).toBe(range);
    for (const bad of ['range=0h', 'range=2m', 'range=9999d', 'range=x', 'from=x&to=y', 'from=2026-12-31T02:00:00Z&to=2026-12-31T01:00:00Z', '']) expect(readRange(new URLSearchParams(bad))).toBeUndefined();
    expect(rangeParams(past)).toEqual({ from: past.split('/')[0], to: past.split('/')[1] });
  });

  it('이름을 붙인다', () => {
    expect(['3h', '24h', '7d', '365d', 'today', '50m'].map((range) => rangeName(range, now))).toEqual(['최근 3시간', '최근 24시간', '최근 7일', '최근 1년', '오늘', '최근 50분']);
    expect(rangeName(yesterday(now), now)).toBe('어제');
    expect(rangeName(pastRange(at(31, 21, 30), at(31, 22, 20)), now)).toBe('12월 31일 21:30 ~ 22:20');
    expect(rangeName(pastRange(at(30, 21, 30), at(31, 2, 10)), now)).toBe('12월 30일 21:30 ~ 12월 31일 02:10');
    expect(rangeName(pastRange(at(31, 21, 30), at(32, 2, 10)), now)).toBe('2026년 12월 31일 21:30 ~ 2027년 1월 1일 02:10');
  });

  it('길이만큼 옮기고 지금에 이르면 최근으로 돌아온다', () => {
    const back = shiftRange('6h', -1, now);
    expect(windowOf(back)).toEqual([now - 12 * HOUR, now - 6 * HOUR]);
    expect(isPast(shiftRange(back, -1, now))).toBe(true);
    expect(shiftRange(back, 1, now + 5 * MIN)).toBe('6h');
    expect(shiftRange('today', -1, now)).toBe(yesterday(now));
    expect(shiftRange(yesterday(now), 1, now)).toBe('today');
    expect(toRecent(pastRange(at(31, 21, 30), at(31, 22, 20)))).toBe('50m');
  });

  it('끌어서 고른 시간은 5분보다 짧지 않고 창을 넘지 않는다', () => {
    const window: [number, number] = [at(31, 20), at(31, 22)];
    expect(zoomRange(at(31, 21, 40), at(31, 21, 10), window)).toEqual([at(31, 21, 10), at(31, 21, 40)]);
    expect(zoomRange(at(31, 21, 9), at(31, 21, 10), window)).toEqual([at(31, 21, 7), at(31, 21, 12)]);
    expect(zoomRange(at(31, 21, 59), at(31, 22), window)).toEqual([at(31, 21, 55), at(31, 22)]);
  });

  it('막대의 길이는 서버와 같다', () => {
    expect([5 * MIN, HOUR, 6 * HOUR, 24 * HOUR, 168 * HOUR].map((length) => stepOf([0, length]) / MIN)).toEqual([1 / 6, 2, 10, 30, 180]);
  });
});
