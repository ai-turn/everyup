import { useMemo } from 'react';
import { Equal, TrendingUp } from 'lucide-react';
import { Button, MetricStrip, type MetricCell } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { Skeleton } from '../../components/skeleton';
import { isPast, rangeName, type GlobalTimeRange } from '../../components/common/timeRange';
import { withUnit } from '../../utils/incidentFormat';
import { errorRateText, fewRequestsText, RECENT_MINUTES, type RecentVerdict } from './requestInsights';
import { ATTENTION_STATUS, errorFigure, useRecentRequests, type SummaryFetch } from './recentRequestStatus';
import type { RequestWindow } from './useRequestQuery';

const RECENT = `최근 ${RECENT_MINUTES}분`;

/** 지난주와 견준 판정(`평소보다 높음`·`평소 수준`). 비교라 상태 모양이 아니라 중립 아이콘이다. */
function VerdictNote({ judged }: { judged: RecentVerdict }) {
  if (!judged.verdict) return null;
  const Icon = judged.verdict === '평소보다 높음' ? TrendingUp : Equal;
  return <span className="inline-flex items-center gap-1.5"><Icon aria-hidden="true" />{judged.verdict}</span>;
}

function FailedLine({ retry, period }: { retry: () => void; period: string }) {
  return (
    <p role="status" className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1">
      <span className="inline-flex items-center gap-2"><StatusShape tone="idle" /><span className="type-label text-text">{period} 요청 확인 불가</span></span>
      <Button variant="ghost" size="sm" onClick={retry}>다시 시도</Button>
    </p>
  );
}

/**
 * 최근 10분 요청(RED)의 메트릭 띠: 요청 · 오류율 · p95 세 칸(G19 순서). 최근을 보는 동안에는 기간 선택과 무관하고, 지난 시간을 보면 그 시간의 합계다.
 * 오류율이 기준을 넘으면 그 칸 라벨 옆에 `▲ 확인 필요`, 지난주와 견준 판정은 그 까닭의 칸 아래 줄이다(DESIGN.md §4.2 요청 화면).
 * API 요청 탭(서버·앱·컨테이너)과 컨테이너 개요가 쓴다.
 */
export function RecentRequestStrip({ fetchSummary, refreshKey, range, window }: { fetchSummary: SummaryFetch; refreshKey?: number; range: GlobalTimeRange; window: RequestWindow }) {
  const fetches = useMemo(() => [fetchSummary], [fetchSummary]);
  const past = useMemo(() => isPast(range) ? { ...window, name: rangeName(range) } : undefined, [range, window]);
  const { result, retry } = useRecentRequests(fetches, refreshKey, past);
  return <RecentRequestCells result={result} retry={retry} period={past?.name} />;
}

export function RecentRequestCells({ result, retry, period = RECENT }: ReturnType<typeof useRecentRequests> & { period?: string }) {
  if (result.state === 'loading') return <div className="@container"><div className="grid grid-cols-2 gap-tile @3xl:grid-cols-3">
    <Skeleton className="h-31 rounded-card" label={`${period} 요청을 불러오는 중`} /><Skeleton className="h-31 rounded-card" /><Skeleton className="h-31 rounded-card @max-3xl:col-span-2" />
  </div></div>;
  if (result.state === 'failed') return <FailedLine retry={retry} period={period} />;
  const { recent, baseline, judged } = result;
  const errors = errorFigure(result);
  // 새 기간의 값을 기다리는 동안에는 앞 값과 그 기간의 이름이 함께 남는다.
  const shown = result.period ?? RECENT;
  // 보조 줄은 지난주 같은 10분의 값이다. 받지 못했거나 견줄 요청이 없었으면 쓰지 않는다. 판정은 그 까닭의 칸에서 앞에 선다.
  const note = (on: RecentVerdict['on'] | 'count', lastWeek: string | null) => {
    const verdict = judged.verdict !== null && judged.on === on;
    if (!verdict && lastWeek === null) return undefined;
    return <span className="inline-flex flex-wrap items-center gap-x-2">{verdict && <VerdictNote judged={judged} />}{lastWeek !== null && <span>지난주 같은 시간 {lastWeek}</span>}</span>;
  };
  const cells: MetricCell[] = [
    { key: 'count', label: `요청 · ${shown}`, value: recent.count.toLocaleString(), unit: '건', detail: note('count', baseline.count === null ? null : `${baseline.count.toLocaleString()}건`) },
    { key: 'errors', label: errors.few ? '오류' : '오류율', status: judged.attention ? ATTENTION_STATUS : undefined, value: errors.value, unit: errors.unit, detail: note('errorRate', baseline.errorCount === null || !baseline.count ? null : errors.few ? `${baseline.errorCount}건` : errorRateText(baseline.errorCount, baseline.count)) },
    { key: 'p95', label: 'p95', value: recent.p95 === null ? '-' : recent.p95.toLocaleString(), unit: recent.p95 === null ? undefined : 'ms', detail: note('p95', baseline.p95 === null ? null : withUnit(baseline.p95.toLocaleString(), 'ms')) },
  ];
  // 한 줄이던 때와 같이 갱신된 값을 화면 낭독기가 알린다(role=status).
  return <div role="status"><MetricStrip label={`${shown} 요청`} cells={cells} /></div>;
}

/**
 * 앱 머리말 상태 줄의 RED 한 줄: `최근 10분 · 요청 73건 · 오류율 41.1% · p95 1,032 ms`와 평소와 견준 판정.
 * 기준을 넘었다는 `▲ 확인 필요`는 탭과 같은 판정이라 머리말(AppHeader)이 이 줄 앞에 둔다.
 * 수집 상태(`수집 중`)는 건강이 아니라 정상 모양을 싣지 않는다(DESIGN.md §4.7 대상 상세의 틀).
 */
export function RecentRequestLine({ fetchSummary, refreshKey }: { fetchSummary: SummaryFetch; refreshKey?: number }) {
  const fetches = useMemo(() => [fetchSummary], [fetchSummary]);
  const { result } = useRecentRequests(fetches, refreshKey);
  if (result.state === 'loading') return null;
  if (result.state === 'failed') return <span>최근 {RECENT_MINUTES}분 요청 확인 불가</span>;
  const { recent, judged } = result;
  // 요청이 적으면 `3건 중 1건 실패`가 요청 수와 오류를 함께 말한다.
  const few = fewRequestsText(recent.count, recent.errorCount);
  const counts = few ? [few] : [`요청 ${recent.count.toLocaleString()}건`, recent.errorCount === 0 ? '오류 0건' : `오류율 ${errorRateText(recent.errorCount, recent.count)}`];
  const figures = recent.count === 0 ? ['요청 없음']
    : [...counts, ...(recent.p95 === null ? [] : [`p95 ${withUnit(recent.p95.toLocaleString(), 'ms')}`])];
  return (
    <>
      <span className="type-label tabular-nums text-text">{[`최근 ${RECENT_MINUTES}분`, ...figures].join(' · ')}</span>
      <VerdictNote judged={judged} />
    </>
  );
}
