import type { GlobalTimeRange, StatusTone } from '../../components/common';
import type { ApiRequestStatBucket, UptimeMonitor } from '../../services/api';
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

/** 최근 10분 창. 10분 구간 하나로 받되, 정각 경계에 걸리면 둘로 나뉘어 오므로 합친다. */
export function recentWindow(now = Date.now()): RequestWindow {
  return { from: new Date(now - RECENT_MINUTES * 60_000).toISOString(), to: new Date(now).toISOString() };
}

export function sumBuckets(buckets: ApiRequestStatBucket[]): RecentStats {
  const count = buckets.reduce((sum, b) => sum + b.count, 0);
  const errorCount = buckets.reduce((sum, b) => sum + b.errorCount, 0);
  const timed = buckets.filter((b) => b.timed > 0);
  return { count, errorCount, p95: timed.length ? Math.max(...timed.map((b) => b.p95)) : null };
}

/** 지난주 같은 창의 평소 값: 오류율은 합계로, p95는 구간 p95의 중앙값으로. */
export function baselineFrom(buckets: ApiRequestStatBucket[]): Baseline {
  const count = buckets.reduce((sum, b) => sum + b.count, 0);
  const errors = buckets.reduce((sum, b) => sum + b.errorCount, 0);
  const p95s = buckets.filter((b) => b.timed > 0).map((b) => b.p95).sort((a, b) => a - b);
  return {
    errorRate: count > 0 ? Math.round((errors / count) * 1000) / 10 : null,
    p95: p95s.length ? p95s[Math.floor(p95s.length / 2)] : null,
  };
}

export interface RecentVerdict {
  tone: StatusTone;
  /** 상태 줄의 판정 글. 비교할 평소 값이 없으면 비운다(모르는 것을 평소 수준이라 하지 않는다). */
  verdict: string | null;
  errorRate: number | null;
}

/**
 * "지금 이 API 서버가 정상인가"의 판정. 최근 10분 오류율이 1% 이상이면서 평소의 두 배 이상이거나,
 * p95가 평소의 두 배 이상이면 평소보다 높음(장애 모양). 평소 값이 없으면 오류율 1% 이상만 본다.
 * 요청이 없으면 모름(대기 모양)이다. 0건은 "이상 없음"이 아니다(DESIGN.md §2.8).
 */
export function judgeRecent(recent: RecentStats, baseline: Baseline): RecentVerdict {
  if (recent.count === 0) return { tone: 'idle', verdict: null, errorRate: null };
  const errorRate = Math.round((recent.errorCount / recent.count) * 1000) / 10;
  const errorsHigh = errorRate >= 1 && (baseline.errorRate === null || errorRate >= 2 * baseline.errorRate);
  const latencyHigh = recent.p95 !== null && baseline.p95 !== null && recent.p95 >= 2 * baseline.p95;
  if (errorsHigh || latencyHigh) return { tone: 'error', verdict: '평소보다 높음', errorRate };
  const known = baseline.errorRate !== null || baseline.p95 !== null;
  return { tone: 'healthy', verdict: known ? '평소 수준' : null, errorRate };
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

/** 오류 묶음 하나를 가리키는 키: 요청 목록의 Endpoint + 상태 코드 필터가 된다. */
export interface ErrorGroupKey { method: string; path: string; statusCode: number }
export const groupKey = (group: ErrorGroupKey) => `${group.method} ${group.path} ${group.statusCode}`;

/** 차트의 장애 띠 하나: 업타임 모니터의 진행 중 장애. 누르면 그 모니터 페이지(장애 이력)로 간다. */
export interface RequestIncident { id: string; name: string; startedAt: string; to: string }

/** 서버의 모니터 중 응답 없는 것. 같은 서버의 API 탭 차트에 띠로 보여 요청 오류와 업타임 장애를 한 축에서 잇는다. */
export function monitorIncidents(serverId: string, monitors: UptimeMonitor[]): RequestIncident[] {
  return monitors.flatMap((monitor) => {
    const outage = ongoingOutage(monitor);
    return outage ? [{ id: monitor.id, name: monitor.name, startedAt: outage.startedAt, to: monitorPath(serverId, monitor.id) }] : [];
  });
}
