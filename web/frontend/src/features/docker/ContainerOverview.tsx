import { useEffect, useState } from 'react';
import { LoadErrorBanner, Section, Stat } from '../../components/common';
import { api, type AgentIncident, type AgentServiceFlat, type LogEntry } from '../../services/api';
import { formatClock, formatDuration, formatIncidentTime } from '../../utils/incidentFormat';
import { LEVEL_TEXT } from '../logs/logLevelStyle';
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
    <section aria-label="장애 현황" className="flex flex-col gap-label rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap gap-x-6 gap-y-label">
        <Stat label="응답 없음 지속" value={<span className="tabular-nums text-crit-text">{active ? formatDuration(active.durationSec) : '-'}</span>} />
        <Stat label="마지막 정상 응답" value={<span className="tabular-nums">{active ? formatClock(active.startedAt, true) : '-'}</span>} />
      </div>
      <p className="type-label tabular-nums text-text-muted">{meta.join(' · ')}</p>
    </section>
  );
}

/** 최근 로그(G안): 이 컨테이너의 마지막 로그 여덟 줄, mono 한 줄(시각 · 레벨 · 메시지). */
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
  return (
    <Section label="최근 로그" title="최근 로그"
      actions={<button type="button" onClick={onOpenLogs} className="inline-flex min-h-11 cursor-pointer items-center type-caption text-text-muted link-underline sm:min-h-0">전체 로그</button>}>
      {logs === undefined ? <Skeleton className="h-32 rounded-md" label="최근 로그 불러오는 중…" />
        : logs === null ? <LoadErrorBanner inline title="로그를 불러오지 못했습니다" onRetry={() => { setLogs(undefined); setAttempt((n) => n + 1); }} />
          : logs.length === 0 ? <p className="py-3 type-body text-text-muted">로그 없음</p> : (
            <ol className="border-t border-border font-mono type-caption">
              {logs.map((log) => (
                <li key={log.id} className="grid grid-cols-[4rem_3rem_minmax(0,1fr)] gap-x-3 gap-y-1 border-b border-border px-3 cell max-sm:grid-cols-[auto_minmax(0,1fr)]">
                  <span className="tabular-nums text-text-faint">{new Date(log.createdAt).toDateString() === new Date().toDateString() ? formatClock(log.createdAt, true) : formatIncidentTime(log.createdAt)}</span>
                  <span className={LEVEL_TEXT[log.level] ?? 'text-text-muted'}>{log.level}</span>
                  <span className="text-text max-sm:col-span-2 max-sm:line-clamp-2 max-sm:wrap-anywhere sm:truncate">{log.message}</span>
                </li>
              ))}
            </ol>
          )}
    </Section>
  );
}
