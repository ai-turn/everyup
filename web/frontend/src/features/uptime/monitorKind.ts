import type { UptimeMonitor, UptimeMonitorType } from '../../services/api';
import { withUnit } from '../../utils/incidentFormat';

export const MONITOR_TYPE_LABEL: Record<UptimeMonitorType, string> = { http: 'HTTP', tcp: 'TCP', icmp: 'Ping', push: '하트비트' };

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

/** 띠(체크 띠·최근 체크 막대)가 그리는 기간. 띠와 숫자가 나란하면 띠의 열 머리가 이 기간을 말한다(DESIGN.md §2.7). */
export const STRIP_PERIOD = '24시간';

/**
 * 업타임 기간 쌍: 대표 90일 값과 그 아래 보조 줄(`24시간 99.55%`). 표·카드·수치 묶음이 같은 모양을 쓴다(DESIGN.md §2.7).
 * 값이 없으면 '-'(0%는 데이터 없음이 아니라 실제 값), 24시간 값이 없으면 보조 줄이 없다.
 */
export const formatUptimePair = (uptime90d?: number | null, uptime24h?: number | null) => ({
  value: uptime90d == null ? '-' : `${uptime90d.toFixed(2)}%`,
  detail: uptime24h == null ? undefined : `${STRIP_PERIOD} ${uptime24h.toFixed(2)}%`,
});
/** 목록의 업타임(대표 수치, 90일). */
export const uptimeText = (monitor: UptimeMonitor) => formatUptimePair(monitor.uptime90d).value;
/** 목록의 평균 응답(천 단위 구분). */
export const latencyText = (monitor: UptimeMonitor) => monitor.responseTime === undefined ? '-' : withUnit(Math.round(monitor.responseTime).toLocaleString(), 'ms');

/** 목록 검색: 이름이나 보이는 확인 대상(TCP는 `호스트:포트`)에 검색어가 들어 있는가. 대소문자와 앞뒤 공백은 따지지 않는다. */
export function matchesMonitorSearch(monitor: UptimeMonitor, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || monitor.name.toLowerCase().includes(q) || monitorAddress(monitor).toLowerCase().includes(q);
}

/** 다음 신호 예정 시각과, 그때까지 오지 않으면 장애로 기록하는 시각. 아직 신호가 없으면 없다. */
export function nextPush(monitor: UptimeMonitor): { expected: number; deadline: number } | undefined {
  if (monitor.type !== 'push' || !monitor.lastPushAt) return undefined;
  const expected = Date.parse(monitor.lastPushAt) + monitor.interval * 1000;
  return { expected, deadline: expected + (monitor.gracePeriod ?? 0) * 1000 };
}
