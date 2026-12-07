import { StatusLight } from '../../../components/common';
import type { UptimeMonitor } from '../../../services/api';
import { UPTIME_STATE_LIGHT, uptimeState } from '../uptimeState';

export function UptimeMonitorStatusBadge({ monitor }: { monitor: UptimeMonitor }) {
  const state = uptimeState(monitor);
  const [tone, label] = UPTIME_STATE_LIGHT[state];
  // 깜빡이지 않는다: 펄스는 서버 머리말의 진행 중인 장애 하나다(2026-12-07 소유자 결정 3). 점검 중은 라벨이 말한다.
  return <StatusLight tone={tone} label={label} />;
}
