import type { AgentServiceFlat } from '../../services/api';

export const RESTART_LABEL = '재시작';
/** 이만큼 다시 시작했으면 크래시 반복일 수 있어 주의 색이다. 표·카드·상세가 같은 기준을 쓴다. */
export const RESTART_ATTENTION = 3;

export function ContainerRestarts({ service, unit = '' }: { service: AgentServiceFlat; unit?: string }) {
  const count = service.restartCount ?? 0;
  return <span className={`tabular-nums ${count >= RESTART_ATTENTION ? 'text-attn-text' : 'text-text-muted'}`}>{count.toLocaleString()}{unit}</span>;
}
