import { describe, expect, it } from 'vitest';
import { comparedLogs, comparedRequests, comparedSpan } from './incidentCompare';

const app = (name: string, before: [number, number], after: [number, number]) =>
  ({ name, before: { count: before[0], errors: before[1] }, after: { count: after[0], errors: after[1] } });

describe('comparedRequests', () => {
  it('picks the app whose error rate rose most, not the busiest one', () => {
    expect(comparedRequests([app('busy', [10_000, 100], [10_000, 150]), app('small', [100, 1], [100, 40])]))
      .toMatchObject({ label: 'API 오류율', before: '1.0%', after: '40.0%', source: { name: 'small' } });
  });
  it('says the requests stopped instead of showing fewer errors', () => {
    expect(comparedRequests([app('gone', [1240, 60], [3, 0]), app('worse', [100, 1], [100, 40])]))
      .toMatchObject({ label: 'API 요청', before: '1,240건', after: '3건', source: { name: 'gone' } });
  });
  it('counts errors when there are too few requests for a rate', () => {
    expect(comparedRequests([app('few', [5, 0], [6, 4])])).toMatchObject({ label: 'API 오류', before: '0건', after: '4건' });
  });
  it('adds up the server when nothing got worse, and is empty without requests', () => {
    expect(comparedRequests([app('a', [100, 10], [100, 5]), app('b', [100, 0], [100, 0])])).toEqual({ label: 'API 오류율', before: '5.0%', after: '2.5%', source: undefined });
    expect(comparedRequests([])).toBeNull();
  });
});

it('comparedLogs picks the largest rise, else the whole server', () => {
  expect(comparedLogs([app('a', [0, 50], [0, 60]), app('worker', [0, 0], [0, 38])])).toMatchObject({ before: '0건', after: '38건', source: { name: 'worker' } });
  expect(comparedLogs([app('a', [0, 5], [0, 2]), app('b', [0, 1], [0, 1])])).toEqual({ label: '오류 로그', before: '6건', after: '3건', source: undefined });
});

it('comparedSpan names both sides with their real, equal length', () => {
  const span = (normalUntil: string | null, failedFrom: string | null, seconds: number, ended = false) =>
    comparedSpan({ normalUntil, failedFrom, seconds, requests: [], logs: [], cpu: null, memory: null, failed: [] }, ended);
  expect(span('2026-12-28T10:00:00Z', '2026-12-28T10:05:00Z', 480)).toBe('직전 8분 → 첫 실패 후 8분');
  expect(span('2026-12-27T10:00:00Z', '2026-12-28T10:30:00Z', 3600)).toBe('마지막 정상 전 1시간 → 첫 실패 후 1시간');
  expect(span('2026-12-28T10:00:00Z', '2026-12-28T10:01:00Z', 0)).toBe('첫 실패 2분 뒤부터 비교');
  expect(span('2026-12-28T10:00:00Z', '2026-12-28T10:01:00Z', 0, true)).toBe('2분 안에 끝나 비교하지 않음');
  expect(span(null, null, 0)).toBe('비교할 정상 구간 없음');
});
