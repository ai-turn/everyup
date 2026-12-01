import { StatusLight } from '../../../components/common';
import type { UptimeMonitor } from '../../../services/api';
import { UPTIME_STATE_LIGHT, uptimeState } from '../uptimeState';

export function UptimeMonitorStatusBadge({ monitor }: { monitor: UptimeMonitor }) {
  const state = uptimeState(monitor);
  const [tone, label] = UPTIME_STATE_LIGHT[state];
  // 진행 중인 점검은 진행 중인 장애처럼 깜빡인다(목업 §2.1).
  return <StatusLight tone={tone} label={label} pulse={state === 'maintenance'} />;
}
