import type { ApiRequestStatusSummary } from '../../services/api';
import { recentWindow, type Baseline, type RecentStats } from './requestInsights';
import type { RequestWindow } from './useRequestQuery';

export type SummaryFetch = (window: RequestWindow) => Promise<ApiRequestStatusSummary>;
export interface RecentRequestStatus { recent: RecentStats; baseline: Baseline }

/** p95는 버킷 백분위로 합칠 수 없다. 현재와 지난주 같은 10분의 전체 통계를 각각 조회한다. */
export async function loadRecentRequestStatus(fetch: SummaryFetch, now = Date.now()): Promise<RecentRequestStatus> {
  const [current, previous] = await Promise.allSettled([
    fetch(recentWindow(now)),
    fetch(recentWindow(now - 7 * 24 * 3600_000)),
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
    baseline: { errorRate: prior && prior.count > 0 ? prior.errorCount / prior.count * 100 : null, p95: prior?.p95 ?? null },
  };
}
