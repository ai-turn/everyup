import type { GlobalTimeRange } from '../../components/common';

/** The shortest supported range that contains the start, with a day as the upper limit. */
export function incidentRange(startedAt: string, now: number): GlobalTimeRange {
  const elapsed = now - Date.parse(startedAt);
  return elapsed < 3_600_000 ? '1h' : elapsed < 21_600_000 ? '6h' : '24h';
}

/** 로그 알림 링크의 `at`(알린 시각)을 그 로그가 들어가는 가장 짧은 기간으로 바꾼다. 메시지를 몇 시간 뒤에 열어도 그 로그가 목록에 있다. */
export function alertRange(search: string, now = Date.now()): string {
  const params = new URLSearchParams(search);
  const at = params.get('at');
  if (at === null) return search;
  params.delete('at');
  if (!Number.isNaN(Date.parse(at))) params.set('range', incidentRange(at, now));
  return `?${params}`;
}
