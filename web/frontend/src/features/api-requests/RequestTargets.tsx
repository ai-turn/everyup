import { NoValue } from '../../components/common';
import { TrendBars } from '../../components/charts';
import { Skeleton } from '../../components/skeleton';
import type { ApiRequestTargetCount } from '../../services/api';
import { withUnit } from '../../utils/incidentFormat';
import { TargetCounts } from '../servers/components/TargetCounts';
import { ownerOf, type ServerTarget } from '../servers/serverTargets';
import { ATTENTION_ERROR_RATE, errorRateText, fewRequestsText, fillSlots, requestStep } from './requestInsights';
import type { RequestWindow } from './useRequestQuery';

const COLUMNS = [
  { key: 'count', name: '요청', label: '요청', width: 'w-14' },
  { key: 'errors', name: '오류율', label: '오류율', width: 'w-16' },
  { key: 'p95', name: 'p95', label: 'p95', width: 'w-16' },
];

/** 보이는 대상 수. 더 많으면 하나 적게 보이고 나머지는 펼친다. 여섯 줄의 추이가 왼쪽 차트의 높이에 들어간다. */
const LIMIT = 6;

/** 요청 추이가 받은 자료 가운데 대상별 요청이 쓰는 것. */
export interface TargetRequests {
  counts: ApiRequestTargetCount[];
  /** 대상의 `series`가 따르는 구간의 시작 시각들. */
  times: string[];
  window: RequestWindow;
  /** 차트에서 고른 구간의 시작(epoch ms). */
  at?: number;
}

/**
 * 대상별 요청: 요청 추이와 같은 요청을 앱과 컨테이너마다 센 수, 오류율, p95와 작은 추이. 오류 많은 순이고 요청이 없던 대상은 맨 아래다.
 * 구간을 고르면 수치와 순서는 그 구간의 것이고, 추이는 기간 전체를 그대로 보이며 그 구간을 표시한다.
 */
export function RequestTargets({ targets, data, onPick }: {
  targets: ServerTarget[];
  /** 아직 받지 못했으면 없다. */
  data?: TargetRequests;
  onPick: (id: string) => void;
}) {
  if (!data) {
    return <TargetCounts title="대상별 요청" columns={COLUMNS} limit={LIMIT} picked={false} onPick={onPick} rows={targets.map((target) => ({ target, below: <Skeleton className="size-full rounded" /> }))} />;
  }
  const { counts, times, window, at } = data;
  const countOf = new Map(counts.map((count) => [ownerOf(targets, count)?.id, count]));
  const picked = at === undefined ? undefined : times.findIndex((time) => Date.parse(time) === at);
  const rows = targets.map((target) => {
    const all = countOf.get(target.id);
    // 구간의 p95는 측정한 요청이 없으면 0이다.
    const shown = !all || picked === undefined ? all
      : { count: all.series.count[picked] ?? 0, errorCount: all.series.errorCount[picked] ?? 0, p95: all.series.p95[picked] ?? 0, timed: all.series.p95[picked] ?? 0 };
    return { target, all, shown };
  }).sort((a, b) => (b.shown?.errorCount ?? 0) - (a.shown?.errorCount ?? 0) || (b.shown?.count ?? 0) - (a.shown?.count ?? 0)
    || (b.all?.errorCount ?? 0) - (a.all?.errorCount ?? 0) || (b.all?.count ?? 0) - (a.all?.count ?? 0) || a.target.name.localeCompare(b.target.name));
  const none = <NoValue focusable={false} className="text-text-muted" reason={picked === undefined ? '이 기간에 받은 요청 없음' : '이 구간에 받은 요청 없음'} />;
  const step = requestStep(window);
  const selected = at === undefined ? undefined : Math.floor(at / step) - Math.floor(Date.parse(window.from) / step);
  return (
    <TargetCounts title="대상별 요청" columns={COLUMNS} limit={LIMIT} picked={picked !== undefined} onPick={onPick} rows={rows.map(({ target, all, shown }) => {
      const below = all && <TrendBars selected={selected} slots={fillSlots(
        times.map((time, index) => ({ time, count: all.series.count[index], errors: all.series.errorCount[index] })), window, ({ count, errors }) => ({ count, errors }), { count: 0, errors: 0 })} />;
      if (!shown?.count) return { target, below, values: [none, none, none] };
      // 요청이 적으면 오류율 대신 오류 건수이고 색도 없다(수치 칸, Endpoint 표와 같은 기준).
      const few = fewRequestsText(shown.count, shown.errorCount) !== null;
      return { target, below, values: [
        shown.count.toLocaleString(),
        few ? `${shown.errorCount}건` : <span className={shown.errorCount / shown.count * 100 >= ATTENTION_ERROR_RATE ? 'text-crit-text' : undefined}>{errorRateText(shown.errorCount, shown.count)}</span>,
        shown.timed > 0 ? withUnit(shown.p95.toLocaleString(), 'ms') : <NoValue focusable={false} reason="측정하지 않음" />,
      ] };
    })} />
  );
}
