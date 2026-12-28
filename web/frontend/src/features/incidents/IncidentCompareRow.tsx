import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { NoValue, Tooltip, withRange } from '../../components/common';
import { Skeleton } from '../../components/skeleton';
import { api, type IncidentCompare, type IncidentSourceChange, type IncidentUsageChange } from '../../services/api';
import { containerPath } from '../docker/dockerPaths';
import { appPath, serverPath } from '../servers/serverPaths';
import type { ServerRow } from '../servers/serverStatus';
import { comparedLogs, comparedRequests, comparedSpan, type Compared } from './incidentCompare';
import { incidentRange } from './incidentRange';

type Source = IncidentSourceChange & { name: string; path: (tab: 'requests' | 'logs') => string };

/** 응답의 앱과 컨테이너에 이름과 주소를 붙인다. 그 사이에 지운 것은 뺀다. */
function named({ server, targets }: ServerRow, changes: IncidentSourceChange[]): Source[] {
  return changes.flatMap((change): Source[] => {
    const app = targets.apps.find(({ id }) => id === change.serviceId);
    if (app) return [{ ...change, name: app.name, path: (tab) => appPath(server.id, app.id, tab) }];
    const container = targets.containers.find(({ agentId, key }) => agentId === change.agentId && key === change.serviceKey);
    return container ? [{ ...change, name: container.name, path: (tab) => `${containerPath(server.id, container.key)}?tab=${tab}` }] : [];
  });
}

/** 라벨(그 데이터의 화면) → 앞뒤 값 → 무엇의 값인지. 불러오는 동안에도 세 줄이라 아래 카드가 움직이지 않는다. */
function Cell({ label, to, note, children }: { label: string; to?: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-intra">
      <dt className="type-card-title text-text-muted">{to ? <Link to={to} className="text-text link-underline">{label}</Link> : label}</dt>
      <dd className="flex min-h-5 items-center type-label tabular-nums text-text">{children}</dd>
      <dd className="max-w-full type-caption-stack text-text-faint">{note ? <Tooltip content={note} overflow><span className="block truncate">{note}</span></Tooltip> : '\u00a0'}</dd>
    </div>
  );
}

const Values = ({ before, after }: { before: string; after: string }) => <span className="whitespace-nowrap"><span className="text-text-muted">{before} → </span>{after}</span>;

/** 앞뒤를 견주는 가장 긴 길이(백엔드 compareMax, 초) */
const FULL = 3600;

/**
 * 업타임 장애 카드의 아래 줄이자 끝난 장애 화면의 첫 카드: 마지막 정상 체크 전과 첫 실패 체크 후의 API 오류율·오류 로그·CPU·메모리를 같은 길이로 견준다(DESIGN.md §4.7).
 * 원인이라고 말하지 않고 값만 나란히 놓는다. 연결하지 않은 데이터는 칸이 없고, 불러오지 못한 칸만 그렇게 말한다.
 */
export function IncidentCompareRow({ row, incidentId, startedAt, ended = false, reloadKey = 0 }: {
  row: ServerRow; incidentId: number | string; startedAt: string;
  /** 끝난 장애. 값이 더 바뀌지 않으므로 `reloadKey` 없이 한 번만 조회한다. */
  ended?: boolean;
  reloadKey?: number;
}) {
  // 한 시간을 채운 값은 더 바뀌지 않는다. 다시 조회하지 않고, 링크의 기간만 지금에 맞춘다.
  const full = useRef<IncidentCompare>(null);
  const [data, setData] = useState<IncidentCompare | 'failed'>();
  const [at, setAt] = useState(Date.now);
  const { api: requests, logs, infrastructure } = row.capabilities;
  const connected = requests !== null || logs !== null || infrastructure !== null;
  useEffect(() => {
    if (!connected) return;
    let alive = true;
    (full.current ? Promise.resolve(full.current) : api.getIncidentCompare(incidentId)).then((next) => {
      if (next.seconds >= FULL && !next.failed.length) full.current = next;
      if (alive) { setData(next); setAt(Date.now()); }
    }, () => { if (alive) setData('failed'); });
    return () => { alive = false; };
  }, [connected, incidentId, reloadKey]);
  if (!connected) return null;

  const result = data === 'failed' ? undefined : data;
  // 링크는 견준 두 구간이 모두 들어가는 가장 짧은 기간으로 연다. 가장 긴 기간(24시간)에도 들어가지 않으면 그때를 보일 화면이 없어 링크가 아니다.
  const from = result?.normalUntil ? new Date(Date.parse(result.normalUntil) - result.seconds * 1000).toISOString() : startedAt;
  const link = (path: string) => at - Date.parse(from) < 86_400_000 ? withRange(path, incidentRange(from, at)) : undefined;
  const serverId = row.server.id;

  const value = (part: string, ready: (result: IncidentCompare) => ReactNode): ReactNode => {
    if (data === undefined) return <Skeleton className="h-4 w-24" />;
    if (!result || result.failed.includes(part)) return <span className="text-text-muted">불러오지 못함</span>;
    if (!result.normalUntil) return <NoValue reason="비교할 정상 구간이 없습니다" />;
    if (!result.seconds) return ended ? <NoValue reason="장애가 2분 안에 끝나 비교하지 않습니다" /> : <span className="text-text-muted">집계 중</span>;
    return ready(result);
  };
  const traffic = (part: 'requests' | 'logs', label: string, compared: Compared<Source> | null | undefined, serverTab: string) => {
    const to = link(compared?.source?.path(part) ?? serverTab);
    return (
      <Cell key={part} label={compared?.label ?? label} to={to && part === 'logs' ? `${to}&level=error` : to} note={compared ? compared.source?.name ?? '서버 전체' : undefined}>
        {value(part, () => compared ? <Values {...compared} /> : <NoValue reason={compared === null ? '받은 요청이 없습니다' : '보관 기간이 지나 삭제되었습니다'} />)}
      </Cell>
    );
  };
  const usage = (label: string, change?: IncidentUsageChange | null) => (
    <Cell key={label} label={label} to={link(serverPath(serverId, 'infrastructure'))} note={change ? '평균' : undefined}>
      {value('usage', () => change ? <Values before={`${change.before.toFixed(1)}%`} after={`${change.after.toFixed(1)}%`} /> : <NoValue reason="받은 값이 없습니다" />)}
    </Cell>
  );
  const counted = (part: 'requests' | 'logs') => result?.seconds && !result.failed.includes(part) ? result[part] : undefined;
  const requestRows = counted('requests'), logRows = counted('logs');
  return (
    <dl className="flex flex-col gap-heading @2xl:flex-row @2xl:gap-group">
      <div className="@2xl:w-56 @2xl:shrink-0">
        <dt className="type-card-title text-text-muted">장애 전후 비교</dt>
        <dd className="mt-intra type-caption-stack tabular-nums text-text-faint">{result ? comparedSpan(result, ended) : data ? '\u00a0' : <span role="status">불러오는 중…</span>}</dd>
      </div>
      {/* 윗줄의 원인·알림이 두 칸씩, 담당자가 한 칸이다(IncidentCard). 넓은 카드에서는 다섯 칸이라 첫 칸은 원인, 셋째 칸은 알림과 같은 자리에서 시작한다. */}
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-group gap-y-heading @2xl:grid-cols-4 @5xl:grid-cols-5">
        {requests !== null && traffic('requests', 'API 오류율', requestRows && comparedRequests(named(row, requestRows)), serverPath(serverId, 'api'))}
        {logs !== null && traffic('logs', '오류 로그', logRows && comparedLogs(named(row, logRows)), serverPath(serverId, 'logs'))}
        {infrastructure !== null && [usage('CPU', result?.cpu), usage('메모리', result?.memory)]}
      </div>
    </dl>
  );
}
