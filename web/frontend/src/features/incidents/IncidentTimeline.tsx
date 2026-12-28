import { Bell } from 'lucide-react';
import { LoadErrorBanner, Tooltip } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import type { StatusTone } from '../../components/common';
import type { IncidentEvent } from '../../services/api';
import { formatClock, formatFullDateTime } from '../../utils/incidentFormat';
import { hasRepeats, timelineText } from './ackText';
import { useIncidentEvents } from './useIncidentEvents';
import { Skeleton } from '../../components/skeleton';

/** 장애 기록의 줄들. 모니터의 장애 카드(`기록 N건 보기`)와 알림 링크의 장애 화면이 같이 쓴다. 원인은 두 화면 모두 위에서 말하므로 시작 줄에 다시 쓰지 않는다. */
export function IncidentEventList({ events, startTone }: { events: IncidentEvent[]; startTone?: StatusTone }) {
  const repeats = hasRepeats(events);
  return (
    <ol className="space-y-item">
      {events.map((event, index) => {
        const { title, detail, tone } = timelineText(event, startTone, repeats);
        return (
          <li key={`${event.kind}-${event.at}-${index}`} className="grid grid-cols-[4.5rem_1rem_minmax(0,1fr)] items-start gap-x-2">
            <Tooltip content={formatFullDateTime(event.at)} focusable>
              <span className="type-caption tabular-nums text-text-muted">{formatClock(event.at, true)}</span>
            </Tooltip>
            <span className="flex h-5 items-center justify-center">{tone === 'sent' ? <Bell size={12} aria-hidden="true" className="text-text-faint" /> : <StatusShape tone={tone} size={8} />}</span>
            <span className="min-w-0">
              <span className="block type-control text-text">{title}</span>
              {detail && event.kind !== 'start' && <span className="block break-words type-caption-stack text-text-muted">{detail}</span>}
            </span>
          </li>
        );
      })}
      {/* 복구된 장애(알림 링크로 늦게 연 규칙 위반)는 마지막 줄이 복구다. */}
      {!events.some(({ kind }) => kind === 'recovered') && <li className="type-caption text-text-faint">진행 중</li>}
    </ol>
  );
}

/** 알림 링크로 여는 장애 화면(`IncidentAckPage`)의 `이번 장애의 기록`. 이 화면에서는 늘 펼쳐 둔다. 규칙 위반은 규칙이 하나이고 상태 줄이 이름을 말하므로 `hideRule`로 줄마다 되풀이하지 않는다. */
export function IncidentTimeline({ incidentId, reloadKey, startTone, hideRule = false }: { incidentId: number | string; reloadKey: string; startTone?: StatusTone; hideRule?: boolean }) {
  const { events, error, retrying, retry } = useIncidentEvents(incidentId, reloadKey);
  return (
    <section aria-labelledby="incident-timeline-title">
      <h2 id="incident-timeline-title" className="mb-3 type-section-title text-text">이번 장애의 기록</h2>
      {error && !events ? (
        <LoadErrorBanner inline title="이번 장애의 기록을 불러오지 못했습니다" message={error} retrying={retrying} onRetry={retry} />
      ) : !events ? (
        <Skeleton className="h-24 rounded-lg" label="이번 장애의 기록을 불러오는 중…" />
      ) : <IncidentEventList events={hideRule ? events.map((event) => ({ ...event, rule: undefined })) : events} startTone={startTone} />}
    </section>
  );
}
