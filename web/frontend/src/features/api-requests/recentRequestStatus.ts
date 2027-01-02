import { useEffect, useState } from 'react';
import { api, type ApiRequestStatusSummary, type TrafficSource } from '../../services/api';
import type { MetricCell } from '../../components/common';
import { errorRateFigure, fewRequestsText, judgeRecent, recentWindow, type Baseline, type RecentStats, type RecentVerdict } from './requestInsights';
import type { RequestWindow } from './useRequestQuery';

export type SummaryFetch = (window: RequestWindow) => Promise<ApiRequestStatusSummary>;
export interface RecentRequestStatus { recent: RecentStats; baseline: Baseline }

/** 앱 하나, 컨테이너 하나, 또는 서버 전체의 요청 요약. */
export const requestSummary = (source: TrafficSource): SummaryFetch => (window) => api.getRequestStatusSummary(source, window);
export const directSummary = (observedServiceId: string) => requestSummary({ kind: 'direct', observedServiceId });
/** serviceKey가 없으면 그 Docker Collector가 모으는 모든 컨테이너의 합이다. */
export const agentSummary = (agentId: string, serviceKey?: string): SummaryFetch =>
  serviceKey ? requestSummary({ kind: 'agent', agentId, serviceKey }) : (window) => api.getAgentRequestStatusSummary(agentId, window);

const NO_VERDICT: RecentVerdict = { verdict: null, on: null, errorRate: null, attention: false };
const WEEK_MS = 7 * 24 * 3600_000;

/** p95는 버킷 백분위로 합칠 수 없다. 현재와 지난주 같은 시간의 전체 통계를 각각 조회한다. `window`가 없으면 최근 10분이다. */
export async function loadRecentRequestStatus(fetch: SummaryFetch, now = Date.now(), window = recentWindow(now)): Promise<RecentRequestStatus> {
  const [from, to] = [Date.parse(window.from), Date.parse(window.to)];
  const [current, previous] = await Promise.allSettled([
    fetch(window),
    // 7일이 넘으면 지난주가 이번 기간과 겹친다.
    to - from > WEEK_MS ? Promise.reject() : fetch({ from: new Date(from - WEEK_MS).toISOString(), to: new Date(to - WEEK_MS).toISOString() }),
  ]);
  if (current.status === 'rejected') throw current.reason;
  const toStats = (summary: ApiRequestStatusSummary): RecentStats => ({
    count: summary.count2xx + summary.count3xx + summary.count4xx + summary.count5xx + summary.countOther,
    errorCount: summary.errorCount,
    p95: summary.timed > 0 ? summary.p95 : null,
  });
  const prior = previous.status === 'fulfilled' ? toStats(previous.value) : null;
  return {
    recent: toStats(current.value),
    baseline: { count: prior && prior.count, errorCount: prior && prior.errorCount, errorRate: prior && prior.count > 0 ? prior.errorCount / prior.count * 100 : null, p95: prior?.p95 ?? null },
  };
}

export type RecentRequests =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; recent: RecentStats; baseline: Baseline; judged: RecentVerdict;
    /** 고른 출처. 추세선을 그릴 때 값과 같은 출처를 조회한다. */ source: SummaryFetch; /** 최근 10분의 끝(epoch ms). */ at: number;
    /** 최근 10분이 아니라 지난 시간의 값이면 그 기간의 이름. */ period?: string };

/** 가장 나쁜 쪽: 기준 초과가 먼저, 그다음 오류율이 높은 쪽, 그다음 p95가 느린 쪽. */
function worse(a: Extract<RecentRequests, { state: 'ready' }>, b: Extract<RecentRequests, { state: 'ready' }>) {
  return Number(b.judged.attention) - Number(a.judged.attention)
    || (b.judged.errorRate ?? -1) - (a.judged.errorRate ?? -1)
    || (b.recent.p95 ?? -1) - (a.recent.p95 ?? -1);
}

/**
 * 최근 10분 요청(RED) 하나. 서버 개요의 API 카드·API 요청 탭의 띠·앱 머리말이 같은 조회와 판정을 쓴다.
 * 출처가 여럿(서버의 앱들)이면 가장 나쁜 하나를 보인다(업타임 칸의 `N개 중 최저`와 같다). 일부만 실패하면 나머지로 판정한다.
 * `past`를 넘기면 최근 10분 대신 그 지난 시간의 값이고, 지금을 말하는 판정은 하지 않는다.
 * fetches와 past는 호출부가 useMemo로 고정한다(바뀌면 다시 조회한다).
 */
export function useRecentRequests(fetches: readonly SummaryFetch[], refreshKey = 0, past?: RequestWindow & { name: string }) {
  const [result, setResult] = useState<RecentRequests>({ state: 'loading' });
  const [retryKey, setRetryKey] = useState(0);
  useEffect(() => {
    if (fetches.length === 0) return;
    let alive = true;
    const at = Date.now();
    Promise.allSettled(fetches.map((fetch) => loadRecentRequestStatus(fetch, at, past && { from: past.from, to: past.to }))).then((settled) => {
      if (!alive) return;
      const ready = settled.flatMap((one, index) => one.status === 'fulfilled'
        ? [{ state: 'ready' as const, ...one.value, judged: past ? NO_VERDICT : judgeRecent(one.value.recent, one.value.baseline), source: fetches[index], at, period: past?.name }] : []);
      setResult(ready.sort(worse)[0] ?? { state: 'failed' });
    });
    return () => { alive = false; };
  }, [fetches, refreshKey, retryKey, past]);
  return { result, retry: () => { setResult({ state: 'loading' }); setRetryKey((key) => key + 1); } };
}

/** 기준을 넘은 오류율의 표시. 서버 개요의 API 칸, 요청 탭의 오류율 칸, 앱 머리말이 같은 낱말이다(DESIGN.md §5.2). */
export const ATTENTION_STATUS = { tone: 'warn', label: '확인 필요' } as const;

/** 오류 칸의 값: 요청이 적으면 오류율 대신 건수다(`fewRequestsText`와 같은 기준). 요청이 없으면 값이 없다. */
export function errorFigure({ recent }: Extract<RecentRequests, { state: 'ready' }>): Pick<MetricCell, 'value' | 'unit'> & { few: boolean } {
  if (recent.count === 0) return { value: '-', few: false };
  const few = fewRequestsText(recent.count, recent.errorCount) !== null;
  return few ? { value: recent.errorCount.toLocaleString(), unit: '건', few } : { ...errorRateFigure(recent.errorCount, recent.count), few };
}
