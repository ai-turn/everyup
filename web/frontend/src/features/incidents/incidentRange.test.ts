import { expect, it } from 'vitest';
import { alertRange } from './incidentRange';

// 로그 알림은 알린 레벨과 시각을 주소에 담는다. 메시지를 늦게 열수록 그 로그가 들어가는 더 긴 기간이 된다.
it.each([
  ['10분 뒤', '2026-12-28T10:10:00Z', '1h'], ['2시간 뒤', '2026-12-28T12:00:00Z', '6h'],
  ['7시간 뒤', '2026-12-28T17:00:00Z', '24h'], ['이틀 뒤', '2026-12-30T10:00:00Z', '24h'],
])('opens a log alert on a range that holds the log: %s', (_, now, range) => {
  expect(alertRange('?tab=logs&at=2026-12-28T10%3A00%3A00Z&level=error', Date.parse(now))).toBe(`?tab=logs&level=error&range=${range}`);
});

it('leaves other links alone, and a broken time to the default range', () => {
  expect(alertRange('?range=6h&pattern=a%20b')).toBe('?range=6h&pattern=a%20b');
  expect(alertRange('?at=x&level=warn')).toBe('?level=warn');
});
