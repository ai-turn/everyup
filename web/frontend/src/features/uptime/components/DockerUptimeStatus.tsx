import { StatusLight } from '../../../components/common';
import type { AgentServiceFlat } from '../../../services/api';
import { dockerUptimeState } from '../../../utils/operationalStatus';

const statuses = {
  paused: { tone: 'idle', label: '일시정지' },
  waiting: { tone: 'idle', label: '확인 대기' },
  stale: { tone: 'warn', label: '수집 지연' },
  up: { tone: 'healthy', label: '정상' },
  down: { tone: 'error', label: '장애' },
} as const;

/** header: 컨테이너 상세의 머리말이다. 진행 중 장애일 때만 깜빡인다(DESIGN.md §5.1, 목록 칸은 깜빡이지 않는다). */
export function DockerUptimeStatus({ service, header = false }: { service: AgentServiceFlat; header?: boolean }) {
  const state = dockerUptimeState(service);
  return <StatusLight {...statuses[state]} pulse={header && state === 'down'} />;
}
