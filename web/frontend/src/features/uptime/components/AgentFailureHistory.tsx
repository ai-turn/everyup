import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { ContainerName, Section } from '../../../components/common';
import { api, type AgentEvent, type AgentIncident } from '../../../services/api';
import { formatClock, formatIncidentTime } from '../../../utils/incidentFormat';
import { containerEvent, withoutOngoingStart } from '../../docker/containerValues';
import { UptimeFetchNotice } from './UptimeFetchNotice';
import { Skeleton } from '../../../components/skeleton';

interface AgentFailureHistoryProps {
  agentId: string;
  serviceKey: string;
  refreshKey?: number;
  /** 장애 카드가 보이는 동안의 7일 장애(그 밖에는 빈 목록). 진행 중 장애의 시작은 카드가 말하므로 목록에서 뺀다. 불러오는 중이면 undefined, 실패하면 null이다. */
  incidents: AgentIncident[] | null | undefined;
}

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

/**
 * 컨테이너의 이벤트 타임라인(G안 `장애 타임라인`): 장애 시작, 복구, 배포, 재시작을 새것부터. 한 줄이 시각 · 이름 · 까닭이다(`containerEvent`).
 * 장애가 이어지는 동안 Collector가 되풀이한 기록과 Collector 자신의 기록은 서버가 뺀다. 보낸 알림은 여기 없다: 알림의 발송 이력에 있다.
 */
export function AgentFailureHistory({ agentId, serviceKey, refreshKey, incidents }: AgentFailureHistoryProps) {
  const [events, setEvents] = useState<AgentEvent[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api.getAgentServiceKeyEvents(agentId, serviceKey, 8)
      .then((data) => { if (active) { setEvents(data); setError(false); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [agentId, serviceKey, refreshKey, attempt]);

  // 장애를 다 받기 전에는 뺄 기록을 모른다: 보였다 사라지지 않게 기다린다.
  const ready = events !== null && incidents !== undefined;
  const shown = ready ? withoutOngoingStart(events, incidents ?? []) : [];
  return (
    <Section label="이벤트" title="이벤트" meta={ready ? `최근 ${shown.length}건` : undefined}>
      {error && <UptimeFetchNotice source="이벤트" onRetry={() => setAttempt((value) => value + 1)} />}
      {!ready && !error ? <Skeleton className="h-32 rounded-md" label="이벤트를 불러오는 중…" />
        : shown.length === 0 ? !error && <p className="py-3 type-body text-text-muted">{incidents?.some((incident) => incident.active) ? '이번 장애 말고는 이벤트가 없습니다' : '이벤트 없음'}</p> : (
          <AgentEventRows events={shown} />
        )}
    </Section>
  );
}


export function AgentEventRows({ events, target }: {
  events: AgentEvent[];
  target?: (event: AgentEvent) => { name: string; to?: string } | undefined;
}) {
  return (
    // 시각 열의 폭은 목록이 나눠 갖는다(subgrid): 행마다 따로 재면 날짜가 붙은 행의 본문만 밀렸다.
    <ol className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
      {events.map((event) => {
        const container = target?.(event);
        const { label, detail } = containerEvent(event);
        return (
          <li key={event.id} className="col-span-2 grid grid-cols-subgrid border-border px-4 cell not-first:border-t">
            <span className="tabular-nums type-caption text-text-faint">{isToday(event.time) ? formatClock(event.time, true) : formatIncidentTime(event.time)}</span>
            <span className="min-w-0">
              <span className={`block wrap-anywhere type-label ${event.type === 'alert_sent' ? 'text-crit-text' : 'text-text'}`}>
                {container && <>{container.to ? <Link className="link-underline" to={container.to}><ContainerName name={container.name} wrap /></Link> : <ContainerName name={container.name} wrap />} · </>}
                {label}
              </span>
              {detail && <span className="block wrap-anywhere type-caption-stack text-text-faint">{detail}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
