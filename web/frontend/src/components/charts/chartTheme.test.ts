import { describe, expect, it, test } from 'vitest';
import { compareTier, tickFits, getChartTheme, tierLabel, tierLine, formatAxisValue, getSeriesDash, lineDots, metricDisplayUnit, metricValueFormatter, niceTicks, niceYAxis, windowGaps } from './chartTheme';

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
  expect(metricDisplayUnit('{cpu}', 0.4)).toEqual({ unit: '코어', factor: 1 });
});

test('axis ticks keep four digits whole and shorten only from ten thousand', () => {
  expect(formatAxisValue(1000, 'ms')).toBe('1,000');
  expect(formatAxisValue(7500, '')).toBe('7,500');
  expect(formatAxisValue(10_000, '')).toBe('10k');
  expect(formatAxisValue(12_500, '')).toBe('12.5k');
});

test('one chart writes every number with the same digits: counts stay whole, mixed values share decimals', () => {
  // `20건`이 이름표에서는 `20.0건`, 기준에서는 `100`이던 어긋남.
  const count = metricValueFormatter([1, 20, 1200, 100, NaN]);
  expect([1, 20, 1200].map(count)).toEqual(['1', '20', '1,200']);
  expect(count(17.25)).toBe('17.3'); // 정수 차트의 평균
  expect([90, 45.26, 8].map(metricValueFormatter([45.26, 8.1, 90]))).toEqual(['90.0', '45.3', '8.0']);
  expect([500, 318.4].map(metricValueFormatter([318.4, 500]))).toEqual(['500', '318']);
  expect(metricValueFormatter([0.5, 0.004])(0.004)).toBe('0.004');
  const ticks = [0, 0.5, 1, 1.5];
  expect(ticks.map(tick => formatAxisValue(tick, 'ms', ticks))).toEqual(['0', '0.5', '1.0', '1.5']);
  expect([0, 50, 100].map(tick => formatAxisValue(tick, '%', [0, 50, 100]))).toEqual(['0', '50', '100']);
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

describe('tickFits', () => {
  const window: [number, number] = [0, 600];
  it('keeps a tick near either end inside the plot and centers the rest', () => {
    expect(tickFits(590, window, 600)).toBe(false);
    expect(tickFits(5, window, 600)).toBe(false);
    expect(tickFits(300, window, 600)).toBe(true);
    expect(tickFits(300, [5, 5], 600)).toBe(true);
  });
});

test('count axes only use whole-number ticks', () => {
  // 요청 1건 축이 0·0.25·0.50·0.75·1이었다.
  expect(niceTicks(1)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect(niceYAxis(1, '건').ticks).toEqual([0, 1]);
  expect(niceYAxis(3, '건').ticks).toEqual([0, 1, 2, 3]);
  expect(niceYAxis(10, '건').ticks).toEqual([0, 5, 10]);
  expect(niceYAxis(100, '건').ticks).toEqual([0, 25, 50, 75, 100]);
  // 단위가 없거나 세는 단위가 아니면 그대로다.
  expect(niceYAxis(1, 'ms').ticks).toEqual([0, 0.25, 0.5, 0.75, 1]);
});

test('lineDots marks values a line cannot show, and the latest value', () => {
  expect(lineDots([null, 5, null])).toEqual([null, 'isolated', null]);
  expect(lineDots([1, 2, null, 3])).toEqual([null, null, null, 'isolated']);
  expect(lineDots([1, 2, 3, null])).toEqual([null, null, 'last', null]);
  expect(lineDots([null, null])).toEqual([null, null]);
});

describe('선 단계', () => {
  it('주인공은 강조색 2px, 비교 선은 중립 1~3단을 거쳐 나머지 묶음이 된다', () => {
    expect(tierLine('hero', getChartTheme())).toMatchObject({ stroke: 'var(--accent)', strokeWidth: 2, strokeDasharray: undefined });
    expect([0, 1, 2, 3, 7].map(compareTier)).toEqual([1, 2, 3, 'rest', 'rest']);
    expect(tierLine(3, getChartTheme())).toMatchObject({ stroke: 'var(--text-faint)', strokeWidth: 1.5, strokeDasharray: '4 3' });
    expect(tierLine(3, getChartTheme(), '2 2').strokeDasharray).toBe('2 2');
    expect(tierLabel('hero').tone).toBe('strong');
    expect(tierLabel(1)).toEqual({ tone: 'muted', swatch: { color: 'var(--text-muted)', dash: undefined } });
  });
});
