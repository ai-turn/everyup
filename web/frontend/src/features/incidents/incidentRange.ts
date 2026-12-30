import type { GlobalTimeRange } from '../../components/common';

/** The shortest supported range that contains the start, with a day as the upper limit. */
export function incidentRange(startedAt: string, now: number): GlobalTimeRange {
  const elapsed = now - Date.parse(startedAt);
  return elapsed < 3_600_000 ? '1h' : elapsed < 21_600_000 ? '6h' : '24h';
}

/** 보던 기간에 그때가 들어 있으면 그 기간, 아니면 들어가는 가장 짧은 기간. 다음 화면이 조금 늦게 조회해도 경계에서 빠지지 않게 1분을 더 본다. */
export function rangeIncluding(at: string, viewed: GlobalTimeRange, now = Date.now()): GlobalTimeRange {
  const needed = incidentRange(at, now + 60_000);
  return parseInt(needed) > parseInt(viewed) ? needed : viewed;
}

/**
 * 로그·API 요청·메트릭 알림 링크의 `at`(알린 시각)을 그때가 들어가는 가장 짧은 기간으로 바꾼다. 메시지를 몇 시간 뒤에 열어도 알린 때가 화면에 있다.
 * 숫자뿐인 `at`은 API 요청 차트에서 고른 구간(useRequestQuery)이라 그대로 둔다.
 */
export function alertRange(search: string, now = Date.now()): string {
  const params = new URLSearchParams(search);
  const at = params.get('at');
  if (at === null || /^\d+$/.test(at)) return search;
  params.delete('at');
  if (!Number.isNaN(Date.parse(at))) params.set('range', incidentRange(at, now));
  return `?${params}`;
}
