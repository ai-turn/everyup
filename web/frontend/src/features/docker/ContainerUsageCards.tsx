import { useCallback } from 'react';
import { MetricCards, type MetricCard } from '../servers/components/MetricCards';
import { splitGaps } from '../../components/charts/chartTheme';
import { useHeldQuery } from '../../hooks/useHeldQuery';
import { api, type AgentServiceFlat } from '../../services/api';
import { withUnit } from '../../utils/incidentFormat';
import { cpuBasis, cpuFigure, latest, memoryBasis, memoryFigure, nearLimit, NO_RECENT_USAGE, UPDATE_COLLECTOR, type Figure } from './containerUsage';
import { containerPath } from './dockerPaths';

const HOURS_6 = 21_600_000;

/** 컨테이너 개요의 CPU·메모리 카드. 서버 개요의 지표 카드(`MetricCards`)와 같은 모양이고, 누르면 인프라 탭이다. */
export function ContainerUsageCards({ service, serverId, refreshKey }: { service: AgentServiceFlat; serverId: string; refreshKey: number }) {
  const { agentId, key, memoryLimit } = service;
  const load = useCallback(async () => ({ usage: await api.getAgentServiceUsage(agentId, key, '6h'), at: Date.now() }), [agentId, key]);
  const { data, error, retry, retrying } = useHeldQuery(load, `${agentId}/${key}`, '6h', refreshKey);
  const to = `${containerPath(serverId, key)}?tab=infra`;

  const card = (name: 'cpu' | 'memory', label: string, figure: (value: number) => Figure, basis: (value: number) => string | undefined): MetricCard => {
    const base = { key: name, label, to, value: '-' };
    if (!data) return { ...base, detail: error ? '확인 불가' : '불러오는 중' };
    const samples = data.usage[name];
    const now = latest(samples, data.at);
    const limit = name === 'memory' ? memoryLimit : undefined;
    const top = Math.max(0, ...samples.map(([, value]) => value));
    const most = figure(top);
    const { value, unit } = now === null ? { value: '-', unit: undefined } : figure(now);
    return {
      ...base, unit, detail: now === null ? NO_RECENT_USAGE : basis(now) ?? '\u00a0',
      value: nearLimit(now, limit) ? <span className="text-attn-text">{value}</span> : value,
      peak: samples.length ? `최대 ${withUnit(most.value, most.unit)}` : undefined,
      trend: samples.length ? {
        points: splitGaps(samples.map(([t, v]) => ({ t, v })), (data.usage.stepSeconds ?? 0) * 1000).rows, window: [data.at - HOURS_6, data.at],
        // 한도선 위에 이름표(20px)가 들어갈 자리를 둔다.
        yMax: limit ? Math.max(top, limit * 1.4) : top || 1, base: limit ? { value: limit, label: '한도' } : undefined,
      } : undefined,
    };
  };
  const { cores = 0, memoryTotal = 0 } = data?.usage ?? {};
  // 옛 Docker Collector면 빈 카드 두 장 대신 안내 한 줄이다(인프라 탭과 같다).
  if (data && !cores && !data.usage.cpu.length && !data.usage.memory.length) return <p className="type-control text-text-muted">{UPDATE_COLLECTOR}.</p>;
  return <MetricCards label="CPU와 메모리" error={error ? { onRetry: retry, retrying } : undefined} cards={[
    card('cpu', 'CPU', (used) => cpuFigure(used, cores), () => cpuBasis(cores)),
    card('memory', '메모리', memoryFigure, (bytes) => memoryBasis(bytes, memoryLimit, memoryTotal)),
  ]} />;
}
