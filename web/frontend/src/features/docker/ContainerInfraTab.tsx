import { useCallback } from 'react';
import type { GlobalTimeRange } from '../../components/common';
import type { ChartIncident } from '../../components/charts/incidentSpans';
import { InfraTrends } from '../infrastructure/components/InfraTrends';
import { useHeldQuery } from '../../hooks/useHeldQuery';
import { useInfraMetrics } from '../../hooks/useInfra';
import { api, type AgentEvent, type AgentServiceFlat } from '../../services/api';
import { rangeMs } from '../../utils/systemTransform';
import { UPDATE_COLLECTOR, usageCharts } from './containerUsage';
import { deployEvent } from './containerValues';

interface Props {
  service: AgentServiceFlat;
  serverName: string;
  refreshKey: number;
  /** Shared chart range from the page-header picker. */
  range: GlobalTimeRange;
  incidents?: ChartIncident[];
}

/** 위는 이 컨테이너가 쓴 양, 아래는 이 컨테이너가 도는 서버 전체의 값이다. */
export function ContainerInfraTab({ service, serverName, refreshKey, range, incidents }: Props) {
  const { agentId, key } = service;
  const host = useInfraMetrics(agentId, range, refreshKey);
  const load = useCallback(async () => {
    const from = new Date(Date.now() - rangeMs(range)).toISOString();
    const [usage, restarts] = await Promise.all([
      api.getAgentServiceUsage(agentId, key, range),
      // 재시작 표시는 부가 정보다. 실패해도 차트는 그린다.
      api.getAgentDeploys(agentId, { from, key, restarts: true }).then((rows) => rows ?? [], (): AgentEvent[] => []),
    ]);
    return { usage, restarts, range, at: Date.now() };
  }, [agentId, key, range]);
  const own = useHeldQuery(load, `${agentId}/${key}`, range, refreshKey);
  const { data } = own;
  const old = data && !data.usage.cores && !data.usage.cpu.length && !data.usage.memory.length;
  const marks = data?.restarts.map((event) => ({ t: Date.parse(event.time), label: deployEvent(event).label })) ?? [];
  return (
    <div className="flex flex-col gap-summary">
      <InfraTrends title="이 컨테이너" range={range} incidents={incidents} skeletons={2}
        charts={data && !old ? usageCharts(data.usage, service, marks, data.range, data.at) : undefined}
        loading={(!data && !own.error) || own.stale || own.retrying} error={own.error} onRetry={own.retry}
        empty={<p className="py-3 type-body text-text-muted">{UPDATE_COLLECTOR}.</p>} />
      <InfraTrends title="서버 전체" meta={serverName} hostId={agentId} charts={host.data?.charts} loading={host.loading} range={range} error={host.error} onRetry={host.retry} incidents={incidents} />
    </div>
  );
}
