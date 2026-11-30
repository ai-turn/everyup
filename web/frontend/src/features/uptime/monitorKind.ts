import type { UptimeMonitor, UptimeMonitorType } from '../../services/api';

export const MONITOR_TYPE_LABEL: Record<UptimeMonitorType, string> = { http: 'HTTP', tcp: 'TCP', icmp: 'PING', push: '하트비트' };

export type TimeUnit = 'sec' | 'min' | 'hour' | 'day';
export const UNIT_SECONDS: Record<TimeUnit, number> = { sec: 1, min: 60, hour: 3600, day: 86_400 };
export const UNIT_LABEL: Record<TimeUnit, string> = { sec: '초', min: '분', hour: '시간', day: '일' };
const UNITS_DESC: TimeUnit[] = ['day', 'hour', 'min', 'sec'];

/** 초를 나누어떨어지는 가장 큰 단위로(5400 → 90분, 86400 → 1일). 입력란과 표시가 같은 값을 쓴다. */
export function splitSeconds(seconds: number): { amount: number; unit: TimeUnit } {
  const unit = UNITS_DESC.find((u) => seconds > 0 && seconds % UNIT_SECONDS[u] === 0) ?? 'sec';
  return { amount: seconds / UNIT_SECONDS[unit], unit };
}

export function formatSeconds(seconds: number): string {
  const { amount, unit } = splitSeconds(seconds);
  return `${amount}${UNIT_LABEL[unit]}`;
}

/** 목록과 상세 제목 아래의 확인 대상. 하트비트는 확인할 주소가 없어 신호 주기를 보인다. */
export function monitorAddress(monitor: UptimeMonitor): string {
  if (monitor.type === 'push') return `${formatSeconds(monitor.interval)}마다 신호`;
  return monitor.type === 'tcp' ? `${monitor.url}:${monitor.port}` : monitor.url;
}

/** 다음 신호 예정 시각과, 그때까지 오지 않으면 장애로 기록하는 시각. 아직 신호가 없으면 없다. */
export function nextPush(monitor: UptimeMonitor): { expected: number; deadline: number } | undefined {
  if (monitor.type !== 'push' || !monitor.lastPushAt) return undefined;
  const expected = Date.parse(monitor.lastPushAt) + monitor.interval * 1000;
  return { expected, deadline: expected + (monitor.gracePeriod ?? 0) * 1000 };
}
