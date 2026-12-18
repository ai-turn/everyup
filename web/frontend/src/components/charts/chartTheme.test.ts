import { describe, expect, it, test } from 'vitest';
import { edgeTickAnchor, getSeriesDash, metricDisplayUnit, niceTicks, windowGaps } from './chartTheme';

test('metric values are scaled to a readable unit before ticks are picked', () => {
  expect(metricDisplayUnit('s', 0.08)).toEqual({ unit: 'ms', factor: 1000 });
  expect(metricDisplayUnit('s', 2.5)).toEqual({ unit: 's', factor: 1 });
  expect(metricDisplayUnit('ms', 4200)).toEqual({ unit: 's', factor: 0.001 });
  // Decimal nice ticks drawn in binary units read 95.4MB · 190.7MB — scale first.
  const bytes = metricDisplayUnit('By', 340_000_000);
  expect(bytes.unit).toBe('MB');
  expect(niceTicks(340_000_000 * bytes.factor)).toEqual([0, 100, 200, 300, 400]);
  expect(metricDisplayUnit('By', 0).unit).toBe('B');
  expect(metricDisplayUnit('1', 0.12).unit).toBe('');
  expect(metricDisplayUnit('{request}', 3).unit).toBe('건');
  expect(metricDisplayUnit('{message}', 260).unit).toBe('건');
  expect(metricDisplayUnit('{connection}', 30).unit).toBe('개');
});

test('series differ by line pattern from the second one, so lines and legend match without color', () => {
  expect(getSeriesDash(0)).toBeUndefined();
  const dashes = [1, 2, 3, 4, 5].map(getSeriesDash);
  expect(new Set(dashes).size).toBe(5);
  expect(dashes.every(Boolean)).toBe(true);
});

test('collection gaps keep the queried window: before the first sample, between samples, after the last', () => {
  const minute = 60_000;
  const times = [60 * minute, 61 * minute, 62 * minute, 90 * minute, 91 * minute];
  expect(windowGaps(times, [0, 120 * minute])).toEqual([[0, 60 * minute], [62 * minute, 90 * minute], [91 * minute, 120 * minute]]);
  expect(windowGaps([0, minute, 2 * minute], [0, 2 * minute])).toEqual([]);
  expect(windowGaps([], [0, minute])).toEqual([[0, minute]]);
});

test('a slower collection interval is not a gap: 5-minute samples before 1-minute samples', () => {
  const minute = 60_000;
  const times = [...Array.from({ length: 60 }, (_, i) => i * 5 * minute), ...Array.from({ length: 60 }, (_, i) => 300 * minute + i * minute)];
  expect(windowGaps(times, [0, 360 * minute])).toEqual([]);
});

describe('edgeTickAnchor', () => {
  const window: [number, number] = [0, 600];
  it('keeps a tick near either end inside the plot and centers the rest', () => {
    expect(edgeTickAnchor(590, window, 600)).toBe('end');
    expect(edgeTickAnchor(5, window, 600)).toBe('start');
    expect(edgeTickAnchor(300, window, 600)).toBe('middle');
    expect(edgeTickAnchor(300, [5, 5], 600)).toBe('middle');
  });
});
