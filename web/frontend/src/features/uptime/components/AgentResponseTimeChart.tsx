import { useCallback } from 'react';
import type { GlobalTimeRange } from '../../../components/common';
import { useAlertThresholds } from '../../alerts/useAlertThresholds';
import { BucketedResponseTimeChart } from './BucketedResponseTimeChart';
import { useContainerMoment } from '../../targets/momentTarget';
import { api, type AgentServiceFlat, type TimelineIncident } from '../../../services/api';

interface AgentResponseTimeChartProps {
  service: AgentServiceFlat;
  serverId: string;
  refreshKey?: number;
  /** Shared chart range from the page-header picker. */
  range: GlobalTimeRange;
  /** 이 컨테이너의 장애. 기간에 든 것을 모니터 페이지와 같은 띠로 그린다. */
  incidents: TimelineIncident[];
}

export function AgentResponseTimeChart({ service, serverId, refreshKey, range, incidents }: AgentResponseTimeChartProps) {
  const { agentId, key: serviceKey } = service;
  const target = useContainerMoment(serverId, service);
  const load = useCallback((next: GlobalTimeRange) => api.getAgentServiceResponseHistory(agentId, serviceKey, next), [agentId, serviceKey]);
  const thresholds = useAlertThresholds({ kind: 'agent', agentId, serviceKey }, 'response_time');
  return <BucketedResponseTimeChart key={`${agentId}/${serviceKey}`} load={load} range={range} thresholds={thresholds} incidents={incidents} refreshKey={refreshKey} target={target} />;
}
