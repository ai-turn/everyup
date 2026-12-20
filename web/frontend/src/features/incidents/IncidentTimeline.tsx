import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { LoadErrorBanner, Tooltip } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import type { StatusTone } from '../../components/common';
import { api, type IncidentEvent } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatClock, formatFullDateTime } from '../../utils/incidentFormat';
import { timelineText } from './ackText';
import { Skeleton } from '../../components/skeleton';

/**
 * 장애 하나의 기록(목업 "이번 장애의 기록"): 장애 시작, 보낸 알림과 채널, 반복 n회째, 누가·어디서 확인, 복구.
 * 발송 이력(notification_history)과 장애(incidents)에서 서버가 만든다. reloadKey가 바뀌면(새로 고침, 확인·해제) 다시 불러온다.
 * causeShown: 같은 화면의 장애 요약이 원인을 이미 말한다. `장애 시작` 아래 원인 줄을 비운다(원인 문장은 화면에 한 번).
 */
export function IncidentTimeline({ incidentId, reloadKey, causeShown = false, startTone }: { incidentId: number | string; reloadKey: string; causeShown?: boolean; startTone?: StatusTone }) {
  const [events, setEvents] = useState<IncidentEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    let alive = true;
    api.getIncidentEvents(String(incidentId))
      .then((rows) => { if (alive) { setEvents(rows); setError(null); } })
      .catch((cause) => { if (alive) setError(getErrorMessage(cause)); })
      .finally(() => { if (alive) setRetrying(false); });
    return () => { alive = false; };
  }, [incidentId, reloadKey, attempt]);

  return (
    <section aria-labelledby="incident-timeline-title">
      <div className="mb-3 flex items-baseline gap-2">
        <h2 id="incident-timeline-title" className="type-section-title text-text">이번 장애의 기록</h2>
        {events?.[0] && <span className="type-caption text-text-muted tabular-nums">{formatClock(events[0].at)}부터</span>}
      </div>
      {error && !events ? (
        <LoadErrorBanner inline title="이번 장애의 기록을 불러오지 못했습니다" message={error} retrying={retrying}
          onRetry={() => { setRetrying(true); setAttempt((value) => value + 1); }} />
      ) : !events ? (
        <Skeleton className="h-24 rounded-lg" label="이번 장애의 기록을 불러오는 중…" />
      ) : (
        <ol className="space-y-item">
          {events.map((event, index) => {
            const { title, detail: text, tone } = timelineText(event, startTone);
            const detail = causeShown && event.kind === 'start' ? '' : text;
            return (
              <li key={`${event.kind}-${event.at}-${index}`} className="grid grid-cols-[4.5rem_1rem_minmax(0,1fr)] items-start gap-x-2">
                <Tooltip content={formatFullDateTime(event.at)} focusable>
                  <span className="type-caption tabular-nums text-text-muted">{formatClock(event.at, true)}</span>
                </Tooltip>
                <span className="flex h-5 items-center justify-center">{tone === 'sent' ? <Bell size={12} aria-hidden="true" className="text-text-faint" /> : <StatusShape tone={tone} size={8} />}</span>
                <span className="min-w-0">
                  <span className="block type-control text-text">{title}</span>
                  {detail && <span className="block break-words type-caption-stack text-text-muted">{detail}</span>}
                </span>
              </li>
            );
          })}
          {/* 복구된 장애(알림 링크로 늦게 연 규칙 위반)는 마지막 줄이 복구다. */}
          {events[events.length - 1]?.kind !== 'recovered' && (
            <li className="grid grid-cols-[4.5rem_1rem_minmax(0,1fr)] gap-x-2 type-caption text-text-faint">
              <span>진행 중</span><span /><span>복구되면 복구 알림을 보냅니다</span>
            </li>
          )}
        </ol>
      )}
    </section>
  );
}
