import { useCallback } from 'react';
import { MetricCards, type MetricCard } from '../servers/components/MetricCards';
import { splitGaps } from '../../components/charts/chartTheme';
import { useHeldQuery } from '../../hooks/useHeldQuery';
import { api, type AgentServiceFlat } from '../../services/api';
import { isPast, windowOf, withRange, type GlobalTimeRange } from '../../components/common/timeRange';
import { withUnit } from '../../utils/incidentFormat';
import { cpuBasis, cpuFigure, latest, memoryBasis, memoryFigure, nearLimit, NO_PAST_USAGE, NO_RECENT_USAGE, UPDATE_COLLECTOR, type Figure } from './containerUsage';
import { containerPath } from './dockerPaths';

/** 컨테이너 개요의 CPU·메모리 카드. 서버 개요의 지표 카드(`MetricCards`)와 같은 모양이고, 누르면 인프라 탭이다. 지난 시간을 보면 그 시간의 평균과 최대다. */
export function ContainerUsageCards({ service, serverId, refreshKey, range }: { service: AgentServiceFlat; serverId: string; refreshKey: number; range: GlobalTimeRange }) {
  const { agentId, key, memoryLimit } = service;
  const shown = isPast(range) ? range : '6h';
  const load = useCallback(async () => ({ usage: await api.getAgentServiceUsage(agentId, key, shown), at: Date.now(), range: shown }), [agentId, key, shown]);
  const { data, error, retry, retrying } = useHeldQuery(load, `${agentId}/${key}`, shown, refreshKey);
  const past = isPast(data?.range ?? shown);
  const to = withRange(`${containerPath(serverId, key)}?tab=infra`, range);

  const card = (name: 'cpu' | 'memory', label: string, figure: (value: number) => Figure, basis: (value: number) => string | undefined): MetricCard => {
    const base = { key: name, label, to, value: '-' };
    if (!data) return { ...base, detail: error ? '확인 불가' : '불러오는 중' };
    const samples = data.usage[name];
    const total = data.usage.summary?.[name];
    const now = past ? total?.avg ?? null : latest(samples, data.at);
    const limit = name === 'memory' ? memoryLimit : undefined;
    // 긴 기간의 선은 평균이라, 최대는 서버가 준 것을 쓴다.
    const top = Math.max(0, past && total ? total.max : 0, ...samples.map(([, value]) => value));
    const most = figure(top);
    const peak = samples.length ? `최대 ${withUnit(most.value, most.unit)}` : undefined;
    const { value, unit } = now === null ? { value: '-', unit: undefined } : figure(now);
    return {
      ...base, unit, detail: past ? peak ?? NO_PAST_USAGE : now === null ? NO_RECENT_USAGE : basis(now) ?? '\u00a0',
      value: nearLimit(now, limit) ? <span className="text-attn-text">{value}</span> : value,
      // 지난 시간에는 최대가 이미 글자로 보인다.
      peak: past ? undefined : peak,
      trend: samples.length ? {
        points: splitGaps(samples.map(([t, v]) => ({ t, v })), (data.usage.stepSeconds ?? 0) * 1000).rows, window: windowOf(data.range, data.at),
        // 한도선 위에 이름표(20px)가 들어갈 자리를 둔다.
        yMax: limit ? Math.max(top, limit * 1.4) : top || 1, base: limit ? { value: limit, label: '한도' } : undefined,
      } : undefined,
    };
  };
  const { cores = 0, memoryTotal = 0 } = data?.usage ?? {};
  // 옛 Docker Collector면 빈 카드 두 장 대신 안내 한 줄이다(인프라 탭과 같다).
  if (data && !cores && !data.usage.cpu.length && !data.usage.memory.length) return <p className="type-control text-text-muted">{UPDATE_COLLECTOR}.</p>;
  return <MetricCards label="CPU와 메모리" note={past ? '값은 고른 시간의 평균이고, 선은 추이입니다' : undefined} error={error ? { onRetry: retry, retrying } : undefined} cards={[
    card('cpu', 'CPU', (used) => cpuFigure(used, cores), () => cpuBasis(cores)),
    card('memory', '메모리', memoryFigure, (bytes) => memoryBasis(bytes, memoryLimit, memoryTotal)),
  ]} />;
}
