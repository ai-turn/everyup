import { useEffect, useState } from 'react';
import { LoadErrorBanner, Section } from '../../components/common';
import { api, type AgentIncident, type AgentServiceFlat, type LogEntry } from '../../services/api';
import { hasDatedTimes } from '../../utils/incidentFormat';
import { IncidentCard, IncidentCell } from '../incidents/IncidentCard';
import { LogLine, LOG_LIST, LOG_ROW } from '../logs/components/LogLine';
import { repeatLogs } from '../logs/repeatLogs';
import { Skeleton } from '../../components/skeleton';
import { containerOutage } from './containerValues';

/**
 * 컨테이너의 장애 카드: 응답하지 않는 동안만 개요 맨 위에 둔다(모니터와 같은 `IncidentCard`). 원인은 서버 배너와 같은 이름과 까닭(`containerOutage`)이고,
 * 알림·맡은 사람 대신 재시작과 7일 장애 수가 이어진다.
 */
export function ContainerIncidentCard({ service, refreshKey }: { service: AgentServiceFlat; refreshKey: number }) {
  const [incidents, setIncidents] = useState<AgentIncident[] | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    api.getAgentIncidents(service.agentId, 7, 50)
      .then((rows) => { if (alive) setIncidents((rows ?? []).filter((incident) => incident.key === service.key)); })
      .catch(() => { if (alive) setIncidents(null); });
    return () => { alive = false; };
  }, [service.agentId, service.key, refreshKey]);
  if (service.healthy || !service.seen) return null;
  const active = incidents?.find((incident) => incident.active);
  const resolved = (incidents ?? []).filter((incident) => !incident.active).length;
  const { label, reason } = containerOutage(service);
  return <IncidentCard durationSec={active?.durationSec} startedAt={active?.startedAt} cause={reason ? `${label}: ${reason}` : label}
    cells={<>
      <IncidentCell label="재시작" narrow><span className="tabular-nums">{(service.restartCount ?? 0).toLocaleString()}회</span></IncidentCell>
      <IncidentCell label="7일 장애" narrow><span className="tabular-nums">{incidents === undefined ? '확인 중' : incidents ? `${incidents.length}건 · 복구 ${resolved}건` : '확인 불가'}</span></IncidentCell>
    </>} />;
}

/** 최근 로그(G안): 이 컨테이너의 마지막 로그 여덟 줄. 로그 탭과 같은 한 줄 행(LogLine)이다. */
export function RecentContainerLogs({ agentId, serviceKey, refreshKey, onOpenLogs }: { agentId: string; serviceKey: string; refreshKey: number; onOpenLogs: () => void }) {
  const [logs, setLogs] = useState<LogEntry[] | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    api.getAgentServiceLogs(agentId, serviceKey, { limit: 8 })
      .then((page) => { if (alive) setLogs(page?.data ?? []); })
      .catch(() => { if (alive) setLogs(null); });
    return () => { alive = false; };
  }, [agentId, serviceKey, refreshKey, attempt]);
  const dated = hasDatedTimes((logs ?? []).map((log) => log.createdAt));
  return (
    <Section label="최근 로그" title="최근 로그"
      actions={<button type="button" onClick={onOpenLogs} className="inline-flex min-h-11 cursor-pointer items-center type-caption text-text-muted link-underline sm:min-h-0">전체 로그</button>}>
      {logs === undefined ? <Skeleton className="h-32 rounded-md" label="최근 로그 불러오는 중…" />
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
