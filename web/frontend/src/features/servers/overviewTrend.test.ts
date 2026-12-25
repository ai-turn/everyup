import { describe, expect, it } from 'vitest';
import type { ChartData } from '../../types/infra';
import { thresholdBase, usageTrend } from './overviewTrend';

describe('thresholdBase', () => {
  it('draws the line only when a value reached the limit now or within the window', () => {
    expect(thresholdBase([10, 69.9, null], 70)).toBeUndefined();
    expect(thresholdBase([], 70)).toBeUndefined();
    expect(thresholdBase([10, 70, 20], 70)).toEqual({ value: 70, label: '기준 70%' });
    expect(thresholdBase([null, 41.1], 20)).toEqual({ value: 20, label: '기준 20%' });
  });
});

describe('usageTrend', () => {
  const minute = 60_000;
  const chart = (minutes: number[]) => ({
    data: minutes.map((m) => ({ t: m * minute, cpu: 30 })), series: [{ key: 'cpu' }], window: [0, 360 * minute],
  }) as unknown as ChartData;

  it('ends at the value on the card, on a 0 to 100% scale', () => {
    const { points, yMax, base } = usageTrend(chart([350, 355]), 71, 70);
    expect(points[points.length - 1]).toMatchObject({ t: 360 * minute, v: 71 });
    expect(yMax).toBe(100);
    expect(base?.label).toBe('기준 70%');
  });

  it('breaks the line where collection stopped', () => {
    const { points } = usageTrend(chart([0, 5, 10, 15, 200, 205, 210, 355]), 30, 70);
    expect(points.some((point) => point.v == null)).toBe(true);
  });
});
