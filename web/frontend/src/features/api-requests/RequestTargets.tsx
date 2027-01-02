import { NoValue } from '../../components/common';
import type { ApiRequestTargetCount } from '../../services/api';
import { withUnit } from '../../utils/incidentFormat';
import { TargetCounts } from '../servers/components/TargetCounts';
import { ownerOf, type ServerTarget } from '../servers/serverTargets';
import { ATTENTION_ERROR_RATE, errorRateText, fewRequestsText } from './requestInsights';

const COLUMNS = [
  { key: 'count', name: '요청', label: '요청', width: 'w-14' },
  { key: 'errors', name: '오류율', label: '오류율', width: 'w-16' },
  { key: 'p95', name: 'p95', label: 'p95', width: 'w-16' },
];

/** 대상별 요청: 요청 추이와 같은 요청을 앱과 컨테이너마다 센 수, 오류율, p95. 오류 많은 순이고 요청이 없던 대상은 맨 아래다. */
export function RequestTargets({ targets, counts, onPick }: {
  targets: ServerTarget[];
  /** 아직 받지 못했으면 없다. */
  counts?: ApiRequestTargetCount[];
  onPick: (id: string) => void;
}) {
  const countOf = new Map(counts?.map((count) => [ownerOf(targets, count)?.id, count]));
  const rows = targets.map((target) => ({ target, count: countOf.get(target.id) }))
    .sort((a, b) => (b.count?.errorCount ?? -1) - (a.count?.errorCount ?? -1) || (b.count?.count ?? 0) - (a.count?.count ?? 0) || a.target.name.localeCompare(b.target.name));
  const none = <NoValue focusable={false} className="text-text-muted" reason="이 기간에 받은 요청 없음" />;
  return (
    <TargetCounts title="대상별 요청" columns={COLUMNS} limit={10} onPick={onPick} rows={rows.map(({ target, count }) => {
      if (!counts) return { target };
      if (!count) return { target, values: [none, none, none] };
      // 요청이 적으면 오류율 대신 오류 건수이고 색도 없다(수치 칸, Endpoint 표와 같은 기준).
      const few = fewRequestsText(count.count, count.errorCount) !== null;
      return { target, values: [
        count.count.toLocaleString(),
        few ? `${count.errorCount}건` : <span className={count.errorCount / count.count * 100 >= ATTENTION_ERROR_RATE ? 'text-crit-text' : undefined}>{errorRateText(count.errorCount, count.count)}</span>,
        count.timed > 0 ? withUnit(count.p95.toLocaleString(), 'ms') : <NoValue focusable={false} reason="측정하지 않음" />,
      ] };
    })} />
  );
}
