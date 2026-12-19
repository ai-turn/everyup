import { useEffect, useState } from 'react';
import { LoadErrorBanner, Section, Stat } from '../../components/common';
import { api, type AgentIncident, type AgentServiceFlat, type LogEntry } from '../../services/api';
import { formatClock, formatDuration, hasDatedTimes } from '../../utils/incidentFormat';
import { LogLine, LOG_LIST, LOG_ROW } from '../logs/components/LogLine';
import { Skeleton } from '../../components/skeleton';

/**
 * 장애 요약 띠: 컨테이너가 응답하지 않는 동안만 개요 맨 위에 둔다. 테두리 하나에 이번 장애의 두 값(응답 없음 지속 · 마지막 정상 응답)이 있고,
 * 재시작과 7일 장애 수는 그 아래 한 줄의 중립 메타다. 넷을 같은 무게의 상자로 두면 장애 지속과 재시작 횟수가 같은 급으로 읽혔다(DESIGN.md §4.8).
 */
export function IncidentFigures({ service, refreshKey }: { service: AgentServiceFlat; refreshKey: number }) {
  const [incidents, setIncidents] = useState<AgentIncident[] | null>(null);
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
  const meta = [`재시작 ${service.restartCount ?? 0}회`, incidents ? `7일 장애 ${incidents.length}건 · 복구 ${resolved}건` : '7일 장애 확인 불가'];
  return (
    // 테두리 카드가 아니다: 카드 안쪽 16px 때문에 수치가 바로 아래 업타임 수치와 다른 세로선에 섰다(2026-12-19).
    <section aria-label="장애 현황" className="flex flex-col gap-label">
      <div className="flex flex-wrap gap-x-6 gap-y-label">
        <Stat label="응답 없음 지속" value={<span className="tabular-nums text-crit-text">{active ? formatDuration(active.durationSec) : '-'}</span>} />
        <Stat label="마지막 정상 응답" value={<span className="tabular-nums">{active ? formatClock(active.startedAt, true) : '-'}</span>} />
      </div>
      <p className="type-label tabular-nums text-text-muted">{meta.join(' · ')}</p>
    </section>
  );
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
              {logs.map((log) => (
                <li key={log.id} className={LOG_ROW}>
                  <LogLine time={log.createdAt} dated={dated} level={log.level} message={log.message} />
                </li>
              ))}
            </ol>
          )}
    </Section>
  );
}
