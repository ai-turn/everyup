import { StatusLight } from '../../../components/common';
import type { UptimeMonitor } from '../../../services/api';
import { UPTIME_STATE_LIGHT, UPTIME_STATE_MARK, uptimeState } from '../uptimeState';

/** header: 모니터 상세의 머리말이다. 진행 중 장애일 때만 깜빡인다(DESIGN.md §5.1, 목록 칸은 깜빡이지 않는다). */
export function UptimeMonitorStatusBadge({ monitor, header = false }: { monitor: UptimeMonitor; header?: boolean }) {
  const state = uptimeState(monitor);
  const [tone, label] = UPTIME_STATE_LIGHT[state];
  // 점검 중은 깜빡이지 않는다(2026-12-07 소유자 결정 3). 라벨이 말한다.
  return <StatusLight tone={tone} mark={UPTIME_STATE_MARK[state]} label={label} pulse={header && state === 'down'} />;
}
