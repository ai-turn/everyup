import type { StatusMark, StatusTone } from '../../components/common';
import type { UptimeMonitor, UptimeMonitorMetric } from '../../services/api';

export type UptimeState = 'up' | 'down' | 'maintenance' | 'waiting' | 'paused';

/** 목록 요약·필터·배지가 같은 판정을 쓴다. */
export function uptimeState(monitor: UptimeMonitor): UptimeState {
  if (!monitor.isActive) return 'paused';
  // 점검 중에는 응답이 없어도 장애가 아니다. 서버 상태를 합칠 때도 대기로 친다(목업 §2.4).
  if (monitor.maintenance) return 'maintenance';
  if (monitor.status === 'healthy') return 'up';
  if (monitor.status === 'unhealthy') return 'down';
  return 'waiting';
}

export const UPTIME_STATE_LIGHT: Record<UptimeState, [StatusTone, string]> = {
  up: ['healthy', '정상'],
  down: ['error', '장애'],
  maintenance: ['idle', '점검 중'],
  waiting: ['idle', '확인 대기'],
  paused: ['idle', '일시정지'],
};

/** 대기 칸 안의 다른 모양. 점선 동그라미는 확인 대기 하나만 뜻한다(DESIGN.md §5.1). */
export const UPTIME_STATE_MARK: Partial<Record<UptimeState, StatusMark>> = { paused: 'paused', maintenance: 'maintenance' };

/** 목록의 인라인 이력이 체크 대신 보이는 문구. 체크가 있으면 null. 기록을 받지 못한 것과 아직 체크가 없는 것을 구분한다. */
export function checkHistoryNote(monitor: UptimeMonitor): string | null {
  if (!monitor.recentChecks) return '체크 기록 확인 불가';
  if (monitor.recentChecks.length > 0) return null;
  if (!monitor.isActive) return '체크 기록 없음';
  return monitor.type === 'push' ? '첫 신호 대기' : '첫 체크 대기';
}

/** 목록에 `N분 지속`으로 보일 진행 중 장애. 일시정지, 확인 대기, 확인 불가(error)인 모니터는 장애를 지어내지 않는다. */
export function ongoingOutage(monitor: UptimeMonitor, error = false) {
  return !error && monitor.isActive && monitor.status === 'unhealthy' && monitor.activeIncident?.active ? monitor.activeIncident : undefined;
}

/** 실패한 체크를 한 줄로. 새 기록은 문구가 `HTTP 503: …`로 시작하므로 상태 코드를 다시 붙이지 않는다. */
export function checkFailureText(check: Pick<UptimeMonitorMetric, 'statusCode' | 'errorMessage'>): string {
  const code = check.statusCode ? `HTTP ${check.statusCode}` : '';
  const message = check.errorMessage ?? '';
  if (code && message.startsWith(code)) return message;
  return [code, message].filter(Boolean).join(', ');
}

/** 툴팁에 보일 원문. 문구와 같거나 없으면 붙이지 않는다. */
export function withRawError(text: string, detail?: string): string {
  return detail && detail !== text ? `${text} · 원문: ${detail}` : text;
}
