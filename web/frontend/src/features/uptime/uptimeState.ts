import type { StatusTone } from '../../components/common';
import type { UptimeMonitor } from '../../services/api';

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
