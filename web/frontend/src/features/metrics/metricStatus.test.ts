import { expect, test } from 'vitest';
import { lastBreach, metricStatus, worstLatest, worstOf } from './metricStatus';
import type { OtelMetricPoint } from '../../services/api';

const point = (value: number, minute: number, path = 'a'): OtelMetricPoint =>
  ({ id: minute, metricName: 'queue', metricType: 'gauge', value, attributes: { path }, createdAt: new Date(1_700_000_000_000 + minute * 60_000).toISOString() });
const rule = { operator: 'gt' as const, threshold: 120 };

test('judges each state from server health, rules and the samples read', () => {
  const calm = [point(40, 0), point(50, 1)];
  // 임계값 초과는 장애(빨간 네모)가 아니라 확인 필요(세모)다.
  expect(metricStatus({ breached: true }, calm, [rule], true)).toMatchObject({ rank: 2, label: '임계값 초과', tone: 'warn' });
  expect(metricStatus({}, calm, [rule], false)).toMatchObject({ rank: -1, label: '기준 확인 불가' });
  expect(metricStatus({ conflicting: true }, calm, [rule], true)).toMatchObject({ rank: -1, label: '기준 확인 불가' });
  expect(metricStatus({}, calm, [], true)).toMatchObject({ rank: 0, label: '기준 미설정' });
  expect(metricStatus({}, null, [rule], true)).toMatchObject({ rank: -1, label: '판정 보류' });
  expect(metricStatus({}, calm, [rule], true)).toMatchObject({ rank: 0, label: '기준 이내' });
  // 넘었다가 같은 시리즈가 기준 안으로 돌아왔다.
  expect(metricStatus({}, [point(143, 0), point(40, 1)], [rule], true)).toMatchObject({ rank: 1, label: '회복' });
  // 다른 시리즈만 낮다 — 넘은 시리즈의 마지막 값이 아직 밖이면 단정하지 않는다.
  expect(metricStatus({}, [point(143, 0), point(40, 1, 'b')], [rule], true)).toMatchObject({ rank: -1, label: '판정 보류' });
});

test('the breach label points at the last exceeding sample in the range', () => {
  const hit = lastBreach([point(130, 0), point(150, 1), point(40, 2), point(125, 3, 'b'), point(10, 4)], [rule]);
  expect(hit).toMatchObject({ value: 125, attributes: { path: 'b' } });
  expect(lastBreach([point(40, 0)], [rule])).toBeUndefined();
  expect(lastBreach([point(5, 0)], [{ operator: 'lt', threshold: 10 }])?.value).toBe(5);
});

// 기준 초과 카드의 머리 수치는 마지막 초과 표본이 아니라 지금 가장 나쁜 시리즈다(server-metrics #5: 675 ms 대신 900 ms).
test('the breached card leads with the series furthest past the rule', () => {
  const points = [point(900, 0, 'process'), point(910, 1, 'process'), point(675, 2, 'commit')];
  expect(metricStatus({ breached: true }, points, [rule], true).lead).toMatchObject({ value: 910, attributes: { path: 'process' } });
  // 아래로 넘는 규칙은 가장 작은 값이다.
  expect(worstLatest([point(5, 0), point(2, 0, 'b')], [{ operator: 'lt', threshold: 10 }])?.attributes).toEqual({ path: 'b' });
  expect(worstLatest([point(40, 0)], [rule])).toBeUndefined();
});

// 다중 시리즈 카드의 대표 수치: 규칙이 없거나 위로 넘는 규칙이면 가장 큰 값, 아래로 넘는 규칙만 있으면 가장 작은 값.
test('worstOf follows the rule direction', () => {
  const items = [{ value: 420 }, { value: 560 }, { value: 300 }];
  expect(worstOf(items, [])).toBe(items[1]);
  expect(worstOf(items, [rule])).toBe(items[1]);
  expect(worstOf(items, [{ operator: 'lte', threshold: 10 }])).toBe(items[2]);
  expect(worstOf([], [])).toBeUndefined();
});
