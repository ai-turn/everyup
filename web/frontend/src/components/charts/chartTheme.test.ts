import { describe, expect, it, test } from 'vitest';
import { edgeTickAnchor, formatAxisValue, getSeriesDash, metricDisplayUnit, niceTicks, windowGaps } from './chartTheme';

test('metric values are scaled to a readable unit before ticks are picked', () => {
  expect(metricDisplayUnit('s', 0.08)).toEqual({ unit: 'ms', factor: 1000 });
  expect(metricDisplayUnit('s', 2.5)).toEqual({ unit: 's', factor: 1 });
  expect(metricDisplayUnit('ms', 4200)).toEqual({ unit: 's', factor: 0.001 });
  // Decimal nice ticks drawn in binary units read 95.4MB · 190.7MB — scale first.
  const bytes = metricDisplayUnit('By', 340_000_000);
  expect(bytes.unit).toBe('MiB');
  expect(niceTicks(340_000_000 * bytes.factor)).toEqual([0, 100, 200, 300, 400]);
  expect(metricDisplayUnit('By', 0).unit).toBe('B');
  // 1,000 MiB를 넘으면 GiB로 올린다: 축이 `1.0k`가 되지 않는다. 바이트 속도도 같은 단위다.
  expect(metricDisplayUnit('By', 1_050 * 1024 ** 2)).toEqual({ unit: 'GiB', factor: 1024 ** -3 });
  expect(metricDisplayUnit('By/s', 2048).unit).toBe('KiB/s');
  // 0~1 비율은 %다. 1을 넘는 무차원 값은 그냥 수다.
  expect(metricDisplayUnit('1', 0.39)).toEqual({ unit: '%', factor: 100 });
  expect(metricDisplayUnit('1', 12).unit).toBe('');
  expect(metricDisplayUnit('{request}', 3).unit).toBe('건');
  expect(metricDisplayUnit('{message}', 260).unit).toBe('건');
  expect(metricDisplayUnit('{connection}', 30).unit).toBe('개');
});

test('axis ticks keep four digits whole and shorten only from ten thousand', () => {
  expect(formatAxisValue(1000, 'ms')).toBe('1,000');
  expect(formatAxisValue(7500, '')).toBe('7,500');
  expect(formatAxisValue(10_000, '')).toBe('10k');
  expect(formatAxisValue(12_500, '')).toBe('12.5k');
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
