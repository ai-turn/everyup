import { useId, useState, type ReactNode } from 'react';
import { LoadErrorBanner, NoValue, Stat } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { Skeleton } from '../../components/skeleton';
import type { Acknowledgement, TimelineIncident } from '../../services/api';
import { formatDateTime, formatDuration } from '../../utils/incidentFormat';
import { AckControl } from './AckControl';
import { alertSummary } from './ackText';
import { IncidentEventList } from './IncidentTimeline';
import { useIncidentEvents } from './useIncidentEvents';

/** 장애 카드의 한 칸: 라벨 아래 값. `narrow`는 짧은 값(담당자, 재시작)이라 자리를 적게 쓴다. 자리가 모자라면 다음 줄로 간다. */
export function IncidentCell({ label, narrow = false, children }: { label: string; narrow?: boolean; children: ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col items-start gap-label ${narrow ? 'flex-[1_1_7rem]' : 'flex-[2_1_12rem] @5xl:col-span-2'}`}>
      <dt className="type-card-title text-text-muted">{label}</dt>
      <dd className="max-w-full min-w-0 wrap-anywhere type-label text-text">{children}</dd>
    </div>
  );
}

/**
 * 지금 이어지는 장애의 카드(DESIGN.md §4.7 장애 우선 배치): 장애 지속 | 원인 | 화면마다 다른 칸. 대상이 장애인 동안 본문 맨 위에 둔다.
 * 이 장애의 지속 시간·시작 시각·원인은 화면에서 여기 한 번이다. 모니터와 컨테이너가 같이 쓴다. 붉은 바탕·좌측 보더는 쓰지 않는다.
 * 시작 시각은 장애로 판정한 때다(연속 실패가 기준을 채운 때). 마지막 정상 응답의 시각이 아니다.
 */
export function IncidentCard({ durationSec, startedAt, cause, cells, action, compare, children }: {
  /** 진행 중 장애를 모르면(기록 조회 실패) 없다. 값이 `-`다. */
  durationSec?: number;
  startedAt?: string;
  cause?: string;
  cells?: ReactNode;
  action?: ReactNode;
  /** 선 아래의 줄(`IncidentCompareRow`). 있으면 윗줄이 다섯 칸 격자가 되어 두 줄의 칸이 같은 자리에서 시작한다. */
  compare?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section aria-label="장애 현황" data-layout-card className="@container surface-card p-4 sm:p-5">
      {/* 오른쪽 열은 `기록 N건 보기`의 자리다. 버튼이 늦게 와도 폭이 바뀌지 않게 비워 둔다. */}
      <div className={`flex flex-col gap-heading ${compare ? '@2xl:grid @2xl:grid-cols-[minmax(0,1fr)_minmax(5rem,auto)] @2xl:gap-x-group' : '@2xl:flex-row @2xl:gap-group'}`}>
        <dl className="flex min-w-0 flex-1 flex-col gap-heading @2xl:flex-row @2xl:gap-group">
          <Stat list className="@2xl:w-56 @2xl:shrink-0" label="장애 지속" detail={startedAt && `${formatDateTime(startedAt)}부터`}
            value={durationSec === undefined ? '-' : <span className="tabular-nums text-crit-text">{formatDuration(durationSec)}</span>} />
          <div className={`flex min-w-0 flex-1 flex-wrap items-start gap-x-group gap-y-heading ${compare ? '@5xl:grid @5xl:grid-cols-5' : ''}`}>
            <IncidentCell label="원인">{cause || <NoValue reason="기록된 원인이 없습니다" />}</IncidentCell>
            {cells}
          </div>
        </dl>
        {action}
        {compare && <div className="border-t border-border pt-heading empty:hidden @2xl:col-span-2 @2xl:grid @2xl:grid-cols-subgrid">{compare}</div>}
      </div>
      {children}
    </section>
  );
}

/** 업타임 모니터의 장애 카드: 알림(언제, 어느 채널로, 반복), 담당자, 그리고 펼치는 기록. */
export function MonitorIncidentCard({ incident, cause, ack, ackActionHost, onAckChange, reloadKey, compare }: {
  incident: TimelineIncident & { id: number };
  cause?: string;
  ack?: Acknowledgement;
  /** `확인 처리` 버튼이 놓이는 머리말의 자리 */
  ackActionHost: HTMLElement | null;
  onAckChange: (ack?: Acknowledgement) => void;
  reloadKey: string;
  compare?: ReactNode;
}) {
  const { events, error, retrying, retry } = useIncidentEvents(incident.id, reloadKey);
  const [open, setOpen] = useState(false);
  const recordId = useId();
  const alerts = events && alertSummary(events, incident.repeat);
  return (
    <IncidentCard durationSec={incident.durationSec} startedAt={incident.startedAt} cause={cause} compare={compare}
      cells={<>
        <IncidentCell label="알림">
          {alerts ? <>
            {(alerts.sent || alerts.failed.length === 0) && <span className="block tabular-nums">{alerts.sent ?? '보낸 알림 없음'}</span>}
            {alerts.failed.length > 0 && (
              <span className="flex items-start gap-1.5 text-attn-text">
                <span className="flex h-5 shrink-0 items-center"><StatusShape tone="warn" size={8} /></span>발송 실패: {alerts.failed.join(', ')}
              </span>
            )}
            {alerts.detail && <span className="mt-intra block type-caption-stack text-text-muted">{alerts.detail}</span>}
          </> : error ? <LoadErrorBanner inline title="알림 기록을 불러오지 못했습니다" retrying={retrying} onRetry={retry} />
            : <Skeleton className="h-10 w-40 rounded" label="알림 기록을 불러오는 중…" />}
        </IncidentCell>
        <IncidentCell label="담당자" narrow>
          <AckControl cell incidentId={incident.id} ack={ack} actionHost={ackActionHost} actionSize="sm" onChange={onAckChange} />
        </IncidentCell>
      </>}
      action={events && (
        <button type="button" aria-expanded={open} aria-controls={recordId} onClick={() => setOpen((value) => !value)}
          className="relative inline-flex min-h-11 shrink-0 cursor-pointer items-center self-start @2xl:justify-self-end type-caption text-text-muted sm:min-h-5 sm:after:absolute sm:after:inset-x-0 sm:after:-inset-y-1 sm:after:content-['']">
          {/* 두 글자를 한 칸에 겹쳐 긴 쪽의 폭을 늘 차지한다: 펼칠 때 폭이 바뀌어 옆 칸이 밀렸다. 밑줄은 보이는 글자에만 있다. */}
          <span className="grid justify-items-end">
            <span className={`col-start-1 row-start-1 link-underline ${open ? 'invisible' : ''}`}>{`기록 ${events.length}건 보기`}</span>
            <span className={`col-start-1 row-start-1 link-underline ${open ? '' : 'invisible'}`}>기록 접기</span>
          </span>
        </button>
      )}>
      <div id={recordId} hidden={!open} className="mt-heading border-t border-border pt-heading">
        {open && events && <IncidentEventList events={events} />}
      </div>
    </IncidentCard>
  );
}
