import { Tooltip } from '../../../components/common';
import type { TimelineIncident, UptimeMonitor, UptimeMonitorMetric } from '../../../services/api';
import { formatClock, formatDate, formatDuration, formatFullDateTime, formatIncidentTime, withUnit } from '../../../utils/incidentFormat';
import { nextPush } from '../monitorKind';

// 다음 신호는 내일일 때가 많아 날짜만으로는 부족하다. 오늘이면 시각만, 아니면 날짜와 시각.
const formatWhen = (ms: number) => {
  const at = new Date(ms);
  const clock = formatClock(at);
  return at.toDateString() === new Date().toDateString() ? clock : `${formatDate(at)} ${clock}`;
};

function resultText(monitor: UptimeMonitor, latest: UptimeMonitorMetric): string {
  // 하트비트는 응답 시간이 없다. 성공이면 작업이 남긴 메시지를, 실패면 원인을 보인다.
  if (monitor.type === 'push') return [latest.status === 'success' ? '정상' : '실패', latest.errorMessage].filter(Boolean).join(', ');
  // 방식 이름(TCP, Ping)은 머리말 메타가 말한다. 상태 코드가 있을 때만 앞에 둔다.
  return [
    latest.statusCode ? `HTTP ${latest.statusCode}` : '',
    // 실패한 체크의 대기 시간은 응답 시간이 아니다 — 원인을 보인다.
    latest.status === 'success' ? withUnit(Math.round(latest.responseTime).toLocaleString(), 'ms') : latest.errorMessage || '실패',
  ].filter(Boolean).join(', ');
}

interface Props {
  monitor: UptimeMonitor;
  metrics: UptimeMonitorMetric[] | null;
  incidents: TimelineIncident[] | null;
  incidentsError?: string;
}

/**
 * 상세 헤더 상태 줄(DetailMeta status)에 놓는 진행 중 장애와 최근 체크 결과. 장애 중에는 체크 결과(원인)를 쓰지 않는다: 본문 맨 위의
 * 장애 요약(`IncidentFigures`)이 원인을 한 번, 더 진하게 말한다(DESIGN.md §4.7 장애 우선 배치).
 * 예전에는 "현재 상태" 카드가 따로 있었는데, 제목 둘(현재 상태·최근 체크 결과)에 헤더의 상태와
 * "마지막 확인"을 다시 말하고 있었다(2026-11-14). 조회 실패는 페이지의 실패 배너가 말한다.
 */
export function UptimeLatestCheck({ monitor, metrics, incidents, incidentsError }: Props) {
  const latest = metrics?.reduce<UptimeMonitorMetric | undefined>((last, item) => !last || item.checkedAt > last.checkedAt ? item : last, undefined);
  const active = monitor.isActive && monitor.status === 'unhealthy' && !incidentsError
    ? incidents?.find((incident) => incident.active) : undefined;
  const push = monitor.type === 'push';
  const result = latest && resultText(monitor, latest);
  const next = monitor.isActive ? nextPush(monitor) : undefined;
  return (
    <>
      {active && (
        <Tooltip content={`${formatIncidentTime(active.startedAt)} 시작`} focusable>
          {/* 바로 앞의 상태가 이미 "장애"라고 말한다 */}
          <span className="tabular-nums text-crit-text">{formatDuration(active.durationSec)}째</span>
        </Tooltip>
      )}
      {latest && !active && (
        <span role="group" aria-label={push ? '최근 신호' : '최근 체크'} className="wrap-anywhere">
          {push ? '최근 신호' : '최근 체크'} {result}{' '}
          <Tooltip content={formatFullDateTime(latest.checkedAt)} focusable>
            <span className="tabular-nums text-text-muted">({formatIncidentTime(latest.checkedAt)})</span>
          </Tooltip>
        </span>
      )}
      {next && (
        <Tooltip content={`${formatFullDateTime(next.deadline)}까지 오지 않으면 장애로 기록합니다`} focusable>
          {/* 늦어지면 지난 시각이 그대로 보인다. 유예 시간이 지나면 상태가 장애로 바뀐다. */}
          <span className="tabular-nums">다음 신호 {formatWhen(next.expected)}</span>
        </Tooltip>
      )}
    </>
  );
}
