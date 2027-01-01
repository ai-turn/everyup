import { expect, it } from 'vitest';
import { alertRange, incidentRange, rangeIncluding } from './incidentRange';

// 로그·API 요청·메트릭 알림은 알린 시각을 주소에 담는다. 메시지를 늦게 열수록 그때가 들어가는 더 긴 기간이 된다.
it.each([
  ['10분 뒤', '2026-12-28T10:10:00Z', '1h'], ['2시간 뒤', '2026-12-28T12:00:00Z', '6h'],
  ['7시간 뒤', '2026-12-28T17:00:00Z', '24h'],
])('opens a log alert on a range that holds the log: %s', (_, now, range) => {
  expect(alertRange('?tab=logs&at=2026-12-28T10%3A00%3A00Z&level=error', Date.parse(now))).toBe(`?tab=logs&level=error&range=${range}`);
});

// 하루가 지난 일은 최근 24시간에 없다. 그 앞 1시간부터의 지난 시간을 연다.
it('opens anything older than a day on its own time', () => {
  const now = Date.parse('2026-12-31T12:00:00Z'), at = '2026-12-28T10:00:00Z';
  expect(alertRange(`?tab=logs&at=${at}`, now)).toBe('?tab=logs&from=2026-12-28T09%3A00%3A00Z&to=2026-12-28T15%3A00%3A00Z');
  expect(incidentRange(at, now, '2026-12-29T02:00:00Z')).toBe('2026-12-28T09:00:00Z/2026-12-29T03:00:00Z');
  // 끝나지 않은 장애는 지금까지 본다.
  expect(incidentRange(at, now, null)).toBe('4d');
});

it('leaves other links alone, and a broken time to the default range', () => {
  expect(alertRange('?range=6h&pattern=a%20b')).toBe('?range=6h&pattern=a%20b');
  // 숫자는 API 요청 차트에서 고른 구간이다.
  expect(alertRange('?range=6h&at=1798452000000')).toBe('?range=6h&at=1798452000000');
  expect(alertRange('?at=x&level=warn')).toBe('?level=warn');
});

// 트레이스 패널의 `API 요청 목록에서 보기`: 보던 기간을 지키되 그 트레이스가 목록에서 빠지지 않는다.
it.each([
  ['30분 전, 1시간', '2026-12-28T10:30:00Z', '1h', '1h'], ['30분 전, 24시간', '2026-12-28T10:30:00Z', '24h', '24h'],
  ['2시간 전, 1시간', '2026-12-28T12:00:00Z', '1h', '6h'], ['7시간 전, 6시간', '2026-12-28T17:00:00Z', '6h', '24h'],
  ['59분 30초 전, 1시간', '2026-12-28T10:59:30Z', '1h', '6h'],
] as const)('keeps the viewed range when it holds the trace, else widens it: %s', (_, now, viewed, range) => {
  expect(rangeIncluding('2026-12-28T10:00:00Z', viewed, Date.parse(now))).toBe(range);
});
