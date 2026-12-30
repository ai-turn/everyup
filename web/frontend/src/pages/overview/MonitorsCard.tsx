import { Link } from 'react-router-dom';
import { RefreshCwOff } from 'lucide-react';
import { useKeptState } from '../../hooks/useKeptState';
import { ListMore, Tooltip } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import type { ServiceHistoryPoint, UptimeMonitor } from '../../services/api';
import { monitorPath } from '../../features/servers/serverPaths';
import { UptimeStrip } from '../../features/uptime/components/UptimeStrip';
import { STRIP_PERIOD, uptimeText } from '../../features/uptime/monitorKind';
import { UPTIME_STATE_LIGHT, UPTIME_STATE_MARK, uptimeState } from '../../features/uptime/uptimeState';

/** 먼저 보이는 모니터 수. 나머지는 그 자리에서 펼친다. */
const PREVIEW = 6;

/**
 * 개요의 업타임 모니터 카드(DESIGN.md §4.8): 머리 `업타임 모니터 9개` | `90일`, 행은 상태 모양 · 이름 · 90일 업타임이고 그 아래 이름 열부터 24시간 띠가 한 줄을 다 쓴다.
 * 맨 아래 축 `24시간 전`·`지금`이 띠의 기간을, 머리의 `90일`이 숫자의 기간을 말한다. 장애가 먼저, 이름순(부르는 쪽이 정렬한다).
 */
export function MonitorsCard({ monitors, buckets, failed, unknown }: {
  monitors: { monitor: UptimeMonitor; serverId: string }[];
  buckets: Record<string, ServiceHistoryPoint[]>;
  failed: ReadonlySet<string>;
  /** 모니터 목록을 불러오지 못했다(개수를 단정하지 않는다). */
  unknown: boolean;
}) {
  const [expanded, setExpanded] = useKeptState('monitors', false);
  const shown = expanded ? monitors : monitors.slice(0, PREVIEW);
  const hidden = monitors.length - PREVIEW;
  return (
    <section aria-labelledby="overview-monitors" data-layout-card className="flex h-full flex-col p-4 surface-card sm:p-5">
      <div className="flex min-h-10 items-center justify-between gap-4">
        <h2 id="overview-monitors" className="type-card-title text-text-muted">업타임 모니터{!unknown && ` ${monitors.length}개`}</h2>
        {monitors.length > 0 && <span className="type-caption text-text-faint">90일</span>}
      </div>
      {/* 목록을 불러오지 못했고 받아 둔 모니터도 없으면 "없음"이 아니라 모른다고 말한다. 색은 아이콘에만 싣는다(§5.3). */}
      {unknown && monitors.length === 0 && (
        <p className="mt-label flex items-center gap-3 type-body text-text-muted"><RefreshCwOff className="shrink-0 text-attn-text" />업타임 모니터를 불러오지 못해 확인할 수 없음</p>
      )}
      <ul className="mt-label flex flex-col gap-label" aria-label="업타임 모니터">
        {shown.map(({ monitor, serverId }) => {
          const state = uptimeState(monitor);
          const [tone, label] = UPTIME_STATE_LIGHT[state];
          const strip = buckets[monitor.id];
          return (
            <li key={monitor.id}>
              {/* 행 전체가 모니터 상세로 가는 링크다. hover 채움은 카드 위라 hover-fill이다(§1.8). */}
              <Tooltip content={monitor.name} overflow><Link to={monitorPath(serverId, monitor.id)} className="-mx-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-label rounded-md px-2 py-1 transition-colors hover:bg-hover-fill active:bg-press-fill">
                <span className="flex h-5 min-w-5 items-center justify-center"><StatusShape tone={tone} mark={UPTIME_STATE_MARK[state]} label={label} /></span>
                <span data-overflow className="min-w-0 truncate type-label text-text">{monitor.name}</span>
                <span className="type-label tabular-nums text-text">{state === 'paused' ? '일시정지' : uptimeText(monitor)}</span>
                <span className="col-start-2 col-end-4">
                  {failed.has(monitor.id)
                    ? <span className="inline-flex items-center gap-1 type-caption text-text-muted"><RefreshCwOff className="text-attn-text" />기록 확인 불가</span>
                    : strip ? <UptimeStrip buckets={strip} className="w-full" /> : <span className="block h-3.5" />}
                </span>
              </Link></Tooltip>
            </li>
          );
        })}
      </ul>
      {/* 띠의 기간 축. 숫자 열의 기간은 머리의 `90일`이 말한다(§2.7). */}
      {monitors.length > 0 && <p aria-hidden="true" className="mt-label flex justify-between ps-8 type-caption text-text-faint"><span>{STRIP_PERIOD} 전</span><span>지금</span></p>}
      {hidden > 0 && (
        <div className="mt-label -mx-2 [&>button]:px-2">
          <ListMore expanded={expanded} onToggle={() => setExpanded((value) => !value)} label={expanded ? '접기' : `${hidden}개 더 보기`} />
        </div>
      )}
    </section>
  );
}
