import { Tooltip } from '../../../components/common';
import type { UptimeMonitor, UptimeMonitorMetric } from '../../../services/api';
import { formatClock, formatDate, formatFullDateTime, formatIncidentTime, withUnit } from '../../../utils/incidentFormat';
import { nextPush } from '../monitorKind';

// 다음 신호는 내일일 때가 많아 날짜만으로는 부족하다. 오늘이면 시각만, 아니면 날짜와 시각.
const formatWhen = (ms: number) => {
  const at = new Date(ms);
  const clock = formatClock(at);
  return at.toDateString() === new Date().toDateString() ? clock : `${formatDate(at)} ${clock}`;
};

function resultText(monitor: UptimeMonitor, latest: UptimeMonitorMetric): string {
  // 하트비트는 응답 시간이 없다. 성공이면 작업이 남긴 메시지를, 실패면 원인을 보인다.
  if (monitor.type === 'push') return [latest.status === 'success' ? '정상' : '실패', latest.errorMessage].filter(Boolean).join(' · ');
  // 방식 이름(TCP, Ping)은 머리말 메타가 말한다. 상태 코드가 있을 때만 앞에 둔다.
  return [
    latest.statusCode ? `HTTP ${latest.statusCode}` : '',
    // 실패한 체크의 대기 시간은 응답 시간이 아니다 — 원인을 보인다.
    latest.status === 'success' ? withUnit(Math.round(latest.responseTime).toLocaleString(), 'ms') : latest.errorMessage || '실패',
  ].filter(Boolean).join(' · ');
}

/**
 * 머리말 상태 줄의 최근 체크(`최근 체크 23:02 · HTTP 200 · 114 ms`)와 하트비트의 다음 신호. 장애 카드가 보이면(`resultHidden`) 결과를 쓰지 않는다:
 * 그 카드가 원인을 말한다(DESIGN.md §4.7). 조회 실패는 페이지의 실패 배너가 말한다.
 */
export function UptimeLatestCheck({ monitor, metrics, resultHidden }: { monitor: UptimeMonitor; metrics: UptimeMonitorMetric[] | null; resultHidden: boolean }) {
  const latest = metrics?.reduce<UptimeMonitorMetric | undefined>((last, item) => !last || item.checkedAt > last.checkedAt ? item : last, undefined);
  const name = monitor.type === 'push' ? '최근 신호' : '최근 체크';
  const next = monitor.isActive ? nextPush(monitor) : undefined;
  return (
    <>
      {latest && !resultHidden && (
        <span role="group" aria-label={name} className="wrap-anywhere">
          {name}{' '}
          <Tooltip content={formatFullDateTime(latest.checkedAt)} focusable><span className="tabular-nums">{formatIncidentTime(latest.checkedAt)}</span></Tooltip>
          {' · '}{resultText(monitor, latest)}
        </span>
      )}
      {next && (
        <Tooltip content={`${formatFullDateTime(next.deadline)}까지 신호가 오지 않으면 ${monitor.status === 'unhealthy' ? '실패를 한 번 더' : '장애로'} 기록합니다`} focusable>
          {/* 늦어지면 지난 시각이 그대로 보인다. 유예 시간이 지나면 상태가 장애로 바뀐다. */}
          <span className="tabular-nums">다음 신호 {formatWhen(next.expected)}</span>
        </Tooltip>
      )}
    </>
  );
}
