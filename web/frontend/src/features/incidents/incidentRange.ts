import { pastRange, windowOf, writeRange, type GlobalTimeRange } from '../../components/common/timeRange';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * 그때가 들어가는 기간: 하루 안이면 가장 짧은 최근, 더 오래됐으면 그 앞 1시간부터의 지난 시간이다.
 * `endedAt`은 장애가 끝난 때다. `null`이면 진행 중이라 시작이 들어가는 만큼의 최근(`3d`)을 보인다.
 */
export function incidentRange(startedAt: string, now: number, endedAt?: string | null): GlobalTimeRange {
  const start = Date.parse(startedAt);
  const elapsed = now - start;
  if (elapsed < DAY) return elapsed < HOUR ? '1h' : elapsed < 6 * HOUR ? '6h' : '24h';
  if (endedAt === null) return `${Math.floor(elapsed / DAY) + 1}d`;
  const end = endedAt ? Date.parse(endedAt) : start;
  return pastRange(start - HOUR, Math.min(now, Math.max(start + 5 * HOUR, end + HOUR)));
}

/** 보던 기간에 그때가 들어 있으면 그 기간, 아니면 그때가 들어가는 기간. 다음 화면이 조금 늦게 조회해도 경계에서 빠지지 않게 1분을 더 본다. */
export function rangeIncluding(at: string, viewed: GlobalTimeRange, now = Date.now()): GlobalTimeRange {
  const [from, to] = windowOf(viewed, now + 60_000);
  const time = Date.parse(at);
  return from <= time && time <= to ? viewed : incidentRange(at, now + 60_000);
}

/**
 * 로그·API 요청·메트릭 알림 링크의 `at`(알린 시각)을 그때가 들어가는 기간으로 바꾼다. 메시지를 늦게 열어도 알린 때가 화면에 있다.
 * 숫자뿐인 `at`은 API 요청 차트에서 고른 구간(useRequestQuery)이라 그대로 둔다.
 */
export function alertRange(search: string, now = Date.now()): string {
  const params = new URLSearchParams(search);
  const at = params.get('at');
  if (at === null || /^\d+$/.test(at)) return search;
  params.delete('at');
  if (!Number.isNaN(Date.parse(at))) writeRange(params, incidentRange(at, now));
  return `?${params}`;
}
