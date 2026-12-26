import type { UptimeMonitor, UptimeMonitorType } from '../../services/api';
import { formatDuration, withUnit } from '../../utils/incidentFormat';

// 방식은 규격 이름이 아니라 하는 일로 부른다(DESIGN.md §2.8). 저장하는 값(http·tcp·icmp·push)은 그대로다.
export const MONITOR_TYPE_LABEL: Record<UptimeMonitorType, string> = { http: '웹 주소 (HTTP)', tcp: '포트', icmp: 'Ping', push: '하트비트' };
/** 추가할 때 고르는 목록. 무엇에 쓰는지 예를 덧붙인다. */
export const MONITOR_TYPE_OPTIONS: [UptimeMonitorType, string][] = [
  ['http', MONITOR_TYPE_LABEL.http],
  ['tcp', `${MONITOR_TYPE_LABEL.tcp} (SMB, 원격 데스크톱, SSH, DB)`],
  ['icmp', MONITOR_TYPE_LABEL.icmp],
  ['push', `${MONITOR_TYPE_LABEL.push} (작업이 신호를 보냄)`],
];

/** 이름으로 고를 수 있는 포트. */
export const KNOWN_PORTS: [port: number, name: string][] = [
  [445, 'SMB'], [3389, '원격 데스크톱'], [22, 'SSH'], [5432, 'PostgreSQL'], [3306, 'MySQL'], [1433, 'SQL Server'], [6379, 'Redis'],
];
export const portName = (port: number | string | undefined) => KNOWN_PORTS.find(([known]) => String(known) === String(port).trim())?.[1];

export type TimeUnit = 'sec' | 'min' | 'hour' | 'day';
export const UNIT_SECONDS: Record<TimeUnit, number> = { sec: 1, min: 60, hour: 3600, day: 86_400 };
export const UNIT_LABEL: Record<TimeUnit, string> = { sec: '초', min: '분', hour: '시간', day: '일' };
const UNITS_DESC: TimeUnit[] = ['day', 'hour', 'min', 'sec'];

/** 초를 나누어떨어지는 가장 큰 단위로(5400 → 90분, 86400 → 1일). 입력란이 쓴다. 표시는 formatDuration이다. */
export function splitSeconds(seconds: number): { amount: number; unit: TimeUnit } {
  const unit = UNITS_DESC.find((u) => seconds > 0 && seconds % UNIT_SECONDS[u] === 0) ?? 'sec';
  return { amount: seconds / UNIT_SECONDS[unit], unit };
}

/** 목록과 상세 제목 아래의 확인 대상(`10.0.0.5:445 (SMB)`). 하트비트는 확인할 주소가 없어 신호 주기를 보인다. */
export function monitorAddress(monitor: UptimeMonitor): string {
  if (monitor.type === 'push') return `작업 주기 ${formatDuration(monitor.interval, { exact: true })}`;
  if (monitor.type !== 'tcp') return monitor.url;
  const name = portName(monitor.port);
  return `${monitor.url}:${monitor.port}${name ? ` (${name})` : ''}`;
}

/** 띠(체크 띠·최근 체크 막대)가 그리는 기간. 띠와 숫자가 나란하면 띠의 열 머리가 이 기간을 말한다(DESIGN.md §2.7). */
export const STRIP_PERIOD = '24시간';

/**
 * 업타임과 응답률의 수치(% 없이). 둘째 자리 아래는 반올림하지 않고 버린다: 99.997%가 `100.00%`면 장애가 없었던 것으로 읽힌다.
 * 더하는 작은 값은 부동소수 오차(8.2 * 100 = 819.9999…)를 메울 뿐, 실제 실패를 100으로 올리지는 못한다.
 */
export const uptimeFigure = (percent: number) => (Math.floor(percent * 100 + 1e-7) / 100).toFixed(2);

/**
 * 업타임 기간 쌍: 대표 90일 값과 그 아래 보조 줄(`24시간 99.55%`). 표·카드·수치 묶음이 같은 모양을 쓴다(DESIGN.md §2.7).
 * 값이 없으면 '-'(0%는 데이터 없음이 아니라 실제 값), 24시간 값이 없으면 보조 줄이 없다.
 */
export const formatUptimePair = (uptime90d?: number | null, uptime24h?: number | null) => ({
  value: uptime90d == null ? '-' : `${uptimeFigure(uptime90d)}%`,
  detail: uptime24h == null ? undefined : `${STRIP_PERIOD} ${uptimeFigure(uptime24h)}%`,
});
/** 목록의 업타임(대표 수치, 90일). */
export const uptimeText = (monitor: UptimeMonitor) => formatUptimePair(monitor.uptime90d).value;
/** 목록의 평균 응답(천 단위 구분). */
export const latencyText = (monitor: UptimeMonitor) => monitor.responseTime === undefined ? '-' : withUnit(Math.round(monitor.responseTime).toLocaleString(), 'ms');

/** 목록 검색: 이름이나 보이는 확인 대상(포트는 `호스트:포트 (이름)`)에 검색어가 들어 있는가. 대소문자와 앞뒤 공백은 따지지 않는다. */
export function matchesMonitorSearch(monitor: UptimeMonitor, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || monitor.name.toLowerCase().includes(q) || monitorAddress(monitor).toLowerCase().includes(q);
}

/** 다음 신호 예정 시각과, 신호가 오지 않으면 실패로 기록하는 시각(서버가 판정에 쓰는 값). 재개하거나 EveryUp을 다시 시작하면 그때부터 다시 기다린다. 아직 신호가 없으면 없다. */
export function nextPush(monitor: UptimeMonitor): { expected: number; deadline: number } | undefined {
  if (monitor.type !== 'push' || !monitor.lastPushAt || !monitor.pushDueAt) return undefined;
  return { expected: Date.parse(monitor.lastPushAt) + monitor.interval * 1000, deadline: Date.parse(monitor.pushDueAt) };
}
