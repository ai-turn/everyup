import { StatusLight, type StatusMark, type StatusTone } from '../../../components/common';
import type { AgentServiceFlat } from '../../../services/api';
import { dockerUptimeState } from '../../../utils/operationalStatus';

/**
 * 컨테이너 상태의 말. 상태 단어는 §5.1의 넷(장애·확인 필요·대기·정상) 안에서 고르고, 왜 그런지는 원인(`cause`)으로 붙인다.
 * 이전에는 `수집 지연`이 상태 단어 자리에 있어 개요 탭(`확인 필요`)과 컨테이너 탭이 같은 컨테이너를 다르게 불렀다.
 */
const DOCKER_UPTIME_STATUS: Record<ReturnType<typeof dockerUptimeState>, { tone: StatusTone; mark?: StatusMark; label: string; cause?: string }> = {
  paused: { tone: 'idle', mark: 'paused', label: '일시정지' },
  waiting: { tone: 'idle', label: '확인 대기' },
  stale: { tone: 'warn', label: '확인 필요', cause: '수집 지연' },
  up: { tone: 'healthy', label: '정상' },
  down: { tone: 'error', label: '장애' },
};

/** header: 컨테이너 상세의 머리말이다. 진행 중 장애일 때만 깜빡인다(DESIGN.md §5.1, 목록 칸은 깜빡이지 않는다). */
export function DockerUptimeStatus({ service, header = false }: { service: AgentServiceFlat; header?: boolean }) {
  const state = dockerUptimeState(service);
  const { tone, mark, label, cause } = DOCKER_UPTIME_STATUS[state];
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <StatusLight tone={tone} mark={mark} label={label} pulse={header && state === 'down'} />
      {cause && <span className="type-caption text-text-muted">{cause}</span>}
    </span>
  );
}
