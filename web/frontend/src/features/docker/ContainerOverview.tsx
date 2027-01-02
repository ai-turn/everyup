import { useEffect, useState } from 'react';
import { LoadErrorBanner, Section } from '../../components/common';
import { isPast, rangeParams, type GlobalTimeRange } from '../../components/common/timeRange';
import { api, type AgentIncident, type AgentServiceFlat, type LogEntry } from '../../services/api';
import { hasDatedTimes } from '../../utils/incidentFormat';
import { IncidentCard, IncidentCell } from '../incidents/IncidentCard';
import { LogLine, LOG_LIST, LOG_ROW } from '../logs/components/LogLine';
import { repeatLogs } from '../logs/repeatLogs';
import { Skeleton } from '../../components/skeleton';
import { ContainerRestarts } from './ContainerRestarts';
import { outageCause } from './containerValues';

/** 이 컨테이너의 7일 장애. 불러오는 중이면 undefined, 실패하면 null이다. */
export type ContainerIncidents = AgentIncident[] | null | undefined;

/**
 * 컨테이너의 장애 카드: 응답하지 않는 동안만 개요 맨 위에 둔다(모니터와 같은 `IncidentCard`). 원인은 서버 배너와 같은 이름과 까닭(`outageCause`)이고,
 * 알림·담당자 대신 재시작과 7일 장애 수가 이어진다.
 */
export function ContainerIncidentCard({ service, incidents }: { service: AgentServiceFlat; incidents: ContainerIncidents }) {
  if (service.healthy || !service.seen) return null;
  const active = incidents?.find((incident) => incident.active);
  const resolved = (incidents ?? []).filter((incident) => !incident.active).length;
  return <IncidentCard durationSec={active?.durationSec} startedAt={active?.startedAt} cause={outageCause(service)}
    cells={<>
      <IncidentCell label="재시작" narrow><ContainerRestarts service={service} unit="회" /></IncidentCell>
      <IncidentCell label="장애 · 7일" narrow><span className="tabular-nums">{incidents === undefined ? '확인 중' : incidents ? `${incidents.length}건 · 복구 ${resolved}건` : '확인 불가'}</span></IncidentCell>
    </>} />;
}

/** 최근 로그(G안): 이 컨테이너의 마지막 로그 여덟 줄. 지난 시간을 보면 그 시간의 마지막 여덟 줄이다. 로그 탭과 같은 한 줄 행(LogLine)이다. */
export function RecentContainerLogs({ agentId, serviceKey, refreshKey, range, onOpenLogs }: { agentId: string; serviceKey: string; refreshKey: number; range: GlobalTimeRange; onOpenLogs: () => void }) {
  const past = isPast(range) ? range : undefined;
  const title = past ? '고른 시간의 로그' : '최근 로그';
  const [logs, setLogs] = useState<LogEntry[] | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    api.getLogs({ kind: 'agent', agentId, serviceKey }, { limit: 8, ...(past && rangeParams(past)) })
      .then((page) => { if (alive) setLogs(page?.data ?? []); })
      .catch(() => { if (alive) setLogs(null); });
    return () => { alive = false; };
  }, [agentId, serviceKey, refreshKey, attempt, past]);
  const dated = hasDatedTimes((logs ?? []).map((log) => log.createdAt));
  return (
    <Section label={title} title={title}
      actions={<button type="button" onClick={onOpenLogs} className="inline-flex min-h-11 cursor-pointer items-center type-caption text-text-muted link-underline sm:min-h-0">로그 보기</button>}>
      {logs === undefined ? <Skeleton className="h-32 rounded-md" label={`${title} 불러오는 중…`} />
        : logs === null ? <LoadErrorBanner inline title="로그를 불러오지 못했습니다" onRetry={() => { setLogs(undefined); setAttempt((n) => n + 1); }} />
          : logs.length === 0 ? <p className="py-3 type-body text-text-muted">로그 없음</p> : (
            <ol className={LOG_LIST}>
              {repeatLogs(logs).map(([log, ...repeats]) => (
                <li key={log.id} className={LOG_ROW}>
                  <LogLine time={log.createdAt} dated={dated} level={log.level} message={log.message} repeat={repeats.length + 1} />
                </li>
              ))}
            </ol>
          )}
    </Section>
  );
}
