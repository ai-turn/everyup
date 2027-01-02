import { stepOf } from '../../components/common/timeRange';
import type { TrafficOwner, UptimeMonitor } from '../../services/api';
import { ongoingOutage } from '../uptime/uptimeState';
import { monitorPath } from '../servers/serverPaths';
import type { RequestWindow } from './useRequestQuery';

/** 창의 구간 폭(ms). 차트·오류 유형·Endpoint 추이가 같은 구간을 쓴다. 서버도 같은 규칙이라 보내지 않는다(stepOf). */
export const requestStep = ({ from, to }: RequestWindow) => stepOf([Date.parse(from), Date.parse(to)]);

/** 상태 줄이 보는 창. 기간과 무관하게 최근 10분이다. */
export const RECENT_MINUTES = 10;

export interface RecentStats { count: number; errorCount: number; p95: number | null }
export interface Baseline { count: number | null; errorCount: number | null; errorRate: number | null; p95: number | null }

/** 차트의 선택 기간과 무관한 최근 10분 창. */
export function recentWindow(now = Date.now()): RequestWindow {
  return { from: new Date(now - RECENT_MINUTES * 60_000).toISOString(), to: new Date(now).toISOString() };
}

export interface RecentVerdict {
  /**
   * 평소(지난주 같은 시간)와 견준 판정. 비교라 상태 모양을 붙이지 않고 중립 아이콘이다(DESIGN.md §4.2 요청 화면).
   * 비교할 평소 값이 없거나 요청이 없으면 비운다(모르는 것을 평소 수준이라 하지 않는다).
   */
  verdict: '평소보다 높음' | '평소 수준' | null;
  /** `평소보다 높음`의 까닭이 오류율이면 'errorRate', 응답 시간만이면 'p95'. 판정 글이 그 칸 아래에 선다. */
  on: 'errorRate' | 'p95' | null;
  errorRate: number | null;
  /** 기준 초과(`▲ 확인 필요`): 오류율이 `ATTENTION_ERROR_RATE` 이상이다(표본이 `MIN_RATE_REQUESTS`건 이상일 때만). */
  attention: boolean;
}

/**
 * API 오류율의 기준(%). 넘으면 상태 모양 `▲ 확인 필요`다(오너 결정 2026-12-20, DESIGN.md §5.2). 서버 개요의 API 카드, API 요청 탭의 띠,
 * 앱 머리말이 이 값 하나를 쓴다. 평소와 견준 판정과 별개라 지난주도 높았어도 확인 필요다.
 */
export const ATTENTION_ERROR_RATE = 20;

/**
 * 요청이 이보다 적으면 오류율(%)로 말하지 않고 건수로 말하며 판정을 붙이지 않는다.
 * 1건이 실패하면 `오류율 100% · 오류율 높음`이 되어 한 번의 실패가 장애처럼 읽혔다.
 */
export const MIN_RATE_REQUESTS = 20;

/** 표본이 적으면(`MIN_RATE_REQUESTS` 미만) 오류를 건수로 쓴다 — `1건 중 1건 실패`. 아니면 null(오류율로 쓴다). */
export function fewRequestsText(count: number, errorCount: number): string | null {
  if (count === 0 || count >= MIN_RATE_REQUESTS) return null;
  return errorCount === 0 ? `요청 ${count}건 · 오류 0건` : `${count}건 중 ${errorCount}건 오류`;
}

/** 오류율의 수치와 단위. 오류가 있는데 반올림해 0이 되면 `0.1% 미만`이다: `0.0%`는 오류가 없었던 것으로 읽힌다. */
export function errorRateFigure(errorCount: number, count: number): { value: string; unit: string } {
  const value = (count > 0 ? errorCount / count * 100 : 0).toFixed(1);
  return errorCount > 0 && value === '0.0' ? { value: '0.1', unit: '% 미만' } : { value, unit: '%' };
}
/** 문장과 표 안의 오류율(`41.1%`, `0.1% 미만`). */
export function errorRateText(errorCount: number, count: number): string {
  const { value, unit } = errorRateFigure(errorCount, count);
  return value + unit;
}

/**
 * 최근 10분을 평소와 견준다. 오류율이 1% 이상이면서 평소의 두 배 이상이거나, p95가 평소의 두 배 이상이면 평소보다 높음.
 * 평소 값이 없으면 오류율 1% 이상만 본다.
 * 오류율이 기준(20%) 이상이면 판정과 별개로 확인 필요(`attention`)이고 `평소 수준`이라 하지 않는다: 평소도 높았다는 것이 지금 괜찮다는 뜻은 아니다.
 * 요청이 없으면 판정하지 않는다. 0건은 "이상 없음"이 아니다(DESIGN.md §2.8). 요청이 `MIN_RATE_REQUESTS`건 미만이어도 판정하지 않는다.
 */
export function judgeRecent(recent: RecentStats, baseline: Pick<Baseline, 'errorRate' | 'p95'>): RecentVerdict {
  if (recent.count === 0) return { verdict: null, on: null, errorRate: null, attention: false };
  const errorRate = Math.round((recent.errorCount / recent.count) * 1000) / 10;
  // 표본이 적으면 판정하지 않는다: 몇 건으로는 평소보다 높은지도, 오류율이 높은지도 말할 수 없다(수치는 건수로 쓴다).
  if (recent.count < MIN_RATE_REQUESTS) return { verdict: null, on: null, errorRate, attention: false };
  const attention = errorRate >= ATTENTION_ERROR_RATE;
  const errorsHigh = errorRate >= 1 && (baseline.errorRate === null || errorRate >= 2 * baseline.errorRate);
  const latencyHigh = recent.p95 !== null && baseline.p95 !== null && recent.p95 >= 2 * baseline.p95;
  if (errorsHigh || latencyHigh) return { verdict: '평소보다 높음', on: errorsHigh ? 'errorRate' : 'p95', errorRate, attention };
  // 평소도 오류가 많았으면 2배 규칙이 성립하지 않는다(평소 60%면 100%도 2배가 아니다). 기준을 넘었으면 평소 수준이라 하지 않는다.
  const known = !attention && (baseline.errorRate !== null || baseline.p95 !== null);
  return { verdict: known ? '평소 수준' : null, on: known ? 'errorRate' : null, errorRate, attention };
}

/** 차트에서 고른 구간의 창. 아래 오류 유형·Endpoint·요청 목록이 이 창으로 좁아진다. */
export function bucketWindow(at: number, step: number): RequestWindow {
  return { from: new Date(at).toISOString(), to: new Date(at + step - 1).toISOString() };
}

/**
 * 구간별 값을 창의 슬롯에 맞춘 배열로. 서버는 값이 있는 구간만 주므로 빈 구간은 `missing`이다:
 * 건수는 0(요청이 없던 구간), 응답 시간은 null(선을 끊는다, DESIGN.md §4.2 데이터를 정직하게 그리는 규칙).
 */
export function fillSlots<T extends { time: string }, V>(points: T[] | undefined, window: RequestWindow, pick: (point: T) => V, missing: V, step = requestStep(window)): V[] {
  const from = Math.floor(Date.parse(window.from) / step) * step;
  const to = Date.parse(window.to);
  const bySlot = new Map((points ?? []).map((point) => [Math.floor(Date.parse(point.time) / step) * step, pick(point)]));
  const out: V[] = [];
  for (let t = from; t < to; t += step) out.push(bySlot.has(t) ? bySlot.get(t) as V : missing);
  return out;
}

/** 표를 펼치는 버튼. 서버가 앞의 일부만 줬으면 `모두`라 하지 않고 실제로 보이는 수를 말한다. */
export const expandLabel = (shown: number, total: number) => total > shown ? `상위 ${shown.toLocaleString()}개 보기` : `모두 보기 (${total.toLocaleString()}개)`;

/** 서버 전체의 표에서 줄을 가르는 키의 앞부분. 같은 경로라도 앱이 다르면 다른 줄이다. 앱 하나의 표에서는 비어 있다. */
export const ownerKey = ({ serviceId, agentId, serviceName }: TrafficOwner) => serviceId ?? (agentId ? `${agentId}/${serviceName}` : '');

/** 오류 유형 하나의 정확한 키: 대상 + Endpoint + 상태 코드 + 메시지(빈 메시지도 구별한다). */
export interface ErrorGroupKey extends TrafficOwner { method: string; path: string; statusCode: number; message: string }
export const groupKey = (group: ErrorGroupKey) => ownerKey(group) + JSON.stringify([group.method, group.path, group.statusCode, group.message]);

/** 펼친 행의 요청을 고르는 조건. 상태 코드와 메시지가 없으면 그 Endpoint의 모든 요청이다. */
export type RequestGroup = Omit<ErrorGroupKey, 'statusCode' | 'message'> & Partial<Pick<ErrorGroupKey, 'statusCode' | 'message'>>;

/** 차트의 장애 띠 하나: 업타임 모니터의 진행 중 장애. 누르면 그 모니터 페이지(장애 이력)로 간다. */
export interface RequestIncident { id: string; name: string; startedAt: string; to: string }

/** 서버의 모니터 중 응답 없는 것. 같은 서버의 API 탭 차트에 띠로 보여 요청 오류와 업타임 장애를 한 축에서 잇는다. */
export function monitorIncidents(serverId: string, monitors: UptimeMonitor[]): RequestIncident[] {
  return monitors.flatMap((monitor) => {
    const outage = ongoingOutage(monitor);
    return outage ? [{ id: monitor.id, name: monitor.name, startedAt: outage.startedAt, to: monitorPath(serverId, monitor.id) }] : [];
  });
}
