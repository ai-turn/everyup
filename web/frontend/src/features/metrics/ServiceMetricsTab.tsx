import type { ReactNode } from 'react';
import type { GlobalTimeRange } from '../../components/common';
import type { AgentServiceFlat, ObservedService } from '../../services/api';
import { MetricsOverview } from './MetricsOverview';
import type { MetricSource } from './useMetricRead';

// 앱·컨테이너 페이지의 메트릭 탭. 서버의 메트릭 탭에서 대상을 하나로 좁힌 것과 같은 화면이고, 페이지 제목이 이름이라 이름과 링크(`to`)를 주지 않는다.

interface CommonProps { refreshKey?: number; range: GlobalTimeRange }

export function AgentServiceMetricsTab({ agentId, serviceKey, serverId, service, refreshKey = 0, range }: CommonProps & { agentId: string; serviceKey: string; serverId: string; service: AgentServiceFlat }) {
  const source: MetricSource = { kind: 'agent', agentId, serviceKey };
  return <MetricsOverview serverId={serverId} agentId={agentId} range={range} refreshKey={refreshKey} targets={[{ id: JSON.stringify(source), kind: 'container', source, name: '', serverId, service }]} />;
}
export function DirectServiceMetricsTab({ app, empty, refreshKey = 0, range }: CommonProps & { app: ObservedService; empty?: ReactNode }) {
  return <MetricsOverview serverId={app.serverId} range={range} refreshKey={refreshKey} empty={empty}
    targets={[{ id: app.id, kind: 'app', source: { kind: 'direct', observedServiceId: app.id }, name: '', active: app.isActive, serverId: app.serverId, signals: app.signals }]} />;
}
