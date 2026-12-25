import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Section } from '../../../components/common';
import { api, type AgentEvent } from '../../../services/api';
import { formatClock, formatIncidentTime } from '../../../utils/incidentFormat';
import { containerEvent } from '../../docker/containerValues';
import { UptimeFetchNotice } from './UptimeFetchNotice';
import { Skeleton } from '../../../components/skeleton';

interface AgentFailureHistoryProps {
  agentId: string;
  serviceKey: string;
  refreshKey?: number;
}

// agent.go의 auditEvent 가운데 에이전트 자신의 동작(하트비트, Web 등록·동기화, OTel 설정·게이트웨이).
const AGENT_INTERNAL = /^(heartbeat|web|otel|telemetry)_/;

const isToday =(iso: string) => new Date(iso).toDateString() === new Date().toDateString();

/**
 * 컨테이너의 이벤트 타임라인(G안 `장애 타임라인`): 장애 시작, 복구, 배포를 새것부터. 한 줄이 시각 · 이름 · 까닭이다(`containerEvent`).
 * 장애가 이어지는 동안 Collector가 되풀이한 기록은 서버가 뺀다. 보낸 알림은 여기 없다: 알림의 발송 이력에 있다.
 */
export function AgentFailureHistory({ agentId, serviceKey, refreshKey }: AgentFailureHistoryProps) {
  const [events, setEvents] = useState<AgentEvent[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api.getAgentServiceKeyEvents(agentId, serviceKey, 20)
      .then((data) => { if (active) { setEvents(data); setError(false); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [agentId, serviceKey, refreshKey, attempt]);

  // 에이전트 자신의 기록(heartbeat_started, web_enrolled 같은 내부 이벤트)은 이 컨테이너에서 일어난 일이 아니라 보이지 않는다.
  const shown = (events ?? []).filter((event) => !AGENT_INTERNAL.test(event.type)).slice(0, 8);
  return (
    <Section label="이벤트" title="이벤트" meta={events ? `최근 ${shown.length}건` : undefined}>
      {error && <UptimeFetchNotice source="이벤트" onRetry={() => setAttempt((value) => value + 1)} />}
      {events === null && !error ? <Skeleton className="h-32 rounded-md" label="이벤트를 불러오는 중…" />
        : shown.length === 0 ? !error && <p className="py-3 type-body text-text-muted">이벤트 없음</p> : (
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
                {container && <>{container.to ? <Link className="link-underline" to={container.to}>{container.name}</Link> : container.name} · </>}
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
