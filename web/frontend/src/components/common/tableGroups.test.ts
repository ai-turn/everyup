import { describe, expect, it } from 'vitest';
import { dateGroupLabel, groupRows } from './tableGroups';

describe('groupRows', () => {
  it('groups neighbours with the same label and keeps the order', () => {
    expect(groupRows([1, 2, 3, 4], (n) => (n < 3 ? 'a' : 'b'))).toEqual([{ label: 'a', rows: [1, 2] }, { label: 'b', rows: [3, 4] }]);
    // 떨어진 같은 이름은 다른 묶음이다(정렬은 부르는 쪽 몫).
    expect(groupRows(['a', 'b', 'a'], (s) => s).map((g) => g.label)).toEqual(['a', 'b', 'a']);
  });
});

describe('dateGroupLabel', () => {
  it('names today and yesterday, adds the year only outside this year', () => {
    const now = new Date(2026, 0, 1, 10);
    expect(dateGroupLabel(new Date(2026, 0, 1, 0, 5), now)).toBe('오늘 · 1월 1일');
    expect(dateGroupLabel(new Date(2025, 11, 31, 23), now)).toBe('어제 · 2025년 12월 31일');
    expect(dateGroupLabel(new Date(2025, 11, 17), now)).toBe('2025년 12월 17일');
    expect(dateGroupLabel(new Date(2026, 11, 17), new Date(2026, 11, 19))).toBe('12월 17일');
  });
});
