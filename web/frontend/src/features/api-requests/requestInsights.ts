import type { GlobalTimeRange } from '../../components/common';
import type { UptimeMonitor } from '../../services/api';
import { ongoingOutage } from '../uptime/uptimeState';
import { monitorPath } from '../servers/serverPaths';
import type { RequestWindow } from './useRequestQuery';

/** 기간마다 구간 폭(분). 차트·오류 묶음·Endpoint 추이가 같은 구간을 쓴다(30~60개 구간). */
export const RANGE_BUCKETS: Record<GlobalTimeRange, number> = { '1h': 2, '6h': 10, '24h': 30 };
export const RANGE_LABEL: Record<GlobalTimeRange, string> = { '1h': '1시간', '6h': '6시간', '24h': '24시간' };

/** 상태 줄이 보는 창. 기간과 무관하게 최근 10분이다. */
export const RECENT_MINUTES = 10;

export interface RecentStats { count: number; errorCount: number; p95: number | null }
export interface Baseline { errorRate: number | null; p95: number | null }

/** 차트의 선택 기간과 무관한 최근 10분 창. */
export function recentWindow(now = Date.now()): RequestWindow {
  return { from: new Date(now - RECENT_MINUTES * 60_000).toISOString(), to: new Date(now).toISOString() };
}

export interface RecentVerdict {
  /**
   * 평소(지난주 같은 시간)와 견준 판정. 임계 판정이 아니라 비교라 상태 모양(장애·정상)을 붙이지 않는다(DESIGN.md §5.2).
   * 비교할 평소 값이 없거나 요청이 없으면 비운다(모르는 것을 평소 수준이라 하지 않는다).
   */
  verdict: '평소보다 높음' | '오류율 높음' | '평소 수준' | null;
  errorRate: number | null;
}

/** 이 오류율(%) 이상이면 평소를 넘지 않아도 `평소 수준`이라 하지 않는다. */
export const ABSOLUTE_HIGH_ERROR_RATE = 20;

/**
 * 요청이 이보다 적으면 오류율(%)로 말하지 않고 건수로 말하며 판정을 붙이지 않는다.
 * 1건이 실패하면 `오류율 100% · 오류율 높음`이 되어 한 번의 실패가 장애처럼 읽혔다.
 */
export const MIN_RATE_REQUESTS = 20;

/** 표본이 적으면(`MIN_RATE_REQUESTS` 미만) 오류를 건수로 쓴다 — `1건 중 1건 실패`. 아니면 null(오류율로 쓴다). */
export function fewRequestsText(count: number, errorCount: number): string | null {
  if (count === 0 || count >= MIN_RATE_REQUESTS) return null;
  return errorCount === 0 ? `요청 ${count}건 · 실패 없음` : `${count}건 중 ${errorCount}건 실패`;
}

/**
 * 최근 10분을 평소와 견준다. 오류율이 1% 이상이면서 평소의 두 배 이상이거나, p95가 평소의 두 배 이상이면 평소보다 높음.
 * 평소 값이 없으면 오류율 1% 이상만 본다.
 * 평소를 넘지 않아도 오류율이 20% 이상이면 `오류율 높음`이다: 평소도 높았다는 것이 지금 괜찮다는 뜻은 아니다.
 * 요청이 없으면 판정하지 않는다. 0건은 "이상 없음"이 아니다(DESIGN.md §2.8). 요청이 `MIN_RATE_REQUESTS`건 미만이어도 판정하지 않는다.
 */
export function judgeRecent(recent: RecentStats, baseline: Baseline): RecentVerdict {
  if (recent.count === 0) return { verdict: null, errorRate: null };
  const errorRate = Math.round((recent.errorCount / recent.count) * 1000) / 10;
  // 표본이 적으면 판정하지 않는다: 몇 건으로는 평소보다 높은지도, 오류율이 높은지도 말할 수 없다(수치는 건수로 쓴다).
  if (recent.count < MIN_RATE_REQUESTS) return { verdict: null, errorRate };
  const errorsHigh = errorRate >= 1 && (baseline.errorRate === null || errorRate >= 2 * baseline.errorRate);
  const latencyHigh = recent.p95 !== null && baseline.p95 !== null && recent.p95 >= 2 * baseline.p95;
  if (errorsHigh || latencyHigh) return { verdict: '평소보다 높음', errorRate };
  // 평소도 오류가 많았으면 2배 규칙이 성립하지 않는다(평소 60%면 100%도 2배가 아니다). 그래도 평소 수준이라 하지 않는다.
  if (errorRate >= ABSOLUTE_HIGH_ERROR_RATE) return { verdict: '오류율 높음', errorRate };
  const known = baseline.errorRate !== null || baseline.p95 !== null;
  return { verdict: known ? '평소 수준' : null, errorRate };
}

/** 차트에서 고른 구간의 창. 아래 오류 묶음·Endpoint·요청 목록이 이 창으로 좁아진다. */
export function bucketWindow(at: number, bucketMins: number): RequestWindow {
  return { from: new Date(at).toISOString(), to: new Date(at + bucketMins * 60_000 - 1).toISOString() };
}

/**
 * 구간별 값을 창의 슬롯에 맞춘 배열로. 서버는 값이 있는 구간만 주므로 빈 구간은 `missing`이다:
 * 건수는 0(요청이 없던 구간), 응답 시간은 null(선을 끊는다, DESIGN.md §4.2 데이터를 정직하게 그리는 규칙).
 */
export function fillSlots<T extends { time: string }, V>(points: T[] | undefined, window: RequestWindow, bucketMins: number, pick: (point: T) => V, missing: V): V[] {
  const step = bucketMins * 60_000;
  const from = Math.floor(Date.parse(window.from) / step) * step;
  const to = Date.parse(window.to);
  const bySlot = new Map((points ?? []).map((point) => [Math.floor(Date.parse(point.time) / step) * step, pick(point)]));
  const out: V[] = [];
  for (let t = from; t <= to; t += step) out.push(bySlot.has(t) ? bySlot.get(t) as V : missing);
  return out;
}

/** 오류 묶음 하나의 정확한 키: Endpoint + 상태 코드 + 메시지(빈 메시지도 구별한다). */
export interface ErrorGroupKey { method: string; path: string; statusCode: number; message: string }
export const groupKey = (group: ErrorGroupKey) => JSON.stringify([group.method, group.path, group.statusCode, group.message]);

/** 차트의 장애 띠 하나: 업타임 모니터의 진행 중 장애. 누르면 그 모니터 페이지(장애 이력)로 간다. */
export interface RequestIncident { id: string; name: string; startedAt: string; to: string }

/** 서버의 모니터 중 응답 없는 것. 같은 서버의 API 탭 차트에 띠로 보여 요청 오류와 업타임 장애를 한 축에서 잇는다. */
export function monitorIncidents(serverId: string, monitors: UptimeMonitor[]): RequestIncident[] {
  return monitors.flatMap((monitor) => {
    const outage = ongoingOutage(monitor);
    return outage ? [{ id: monitor.id, name: monitor.name, startedAt: outage.startedAt, to: monitorPath(serverId, monitor.id) }] : [];
  });
}
