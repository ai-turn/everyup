import type { AgentServiceFlat } from '../../services/api';

export const RESTART_LABEL = '재시작';

export function ContainerRestarts({ service }: { service: AgentServiceFlat }) {
  const count = service.restartCount ?? 0;
  return <span className={`tabular-nums ${count > 0 ? 'text-attn-text' : 'text-text-muted'}`}>{count.toLocaleString()}</span>;
}

