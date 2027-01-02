import type { ReactNode } from 'react';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import type { GlobalTimeRange } from '../../components/common';
import type { AgentServiceFlat, ObservedService } from '../../services/api';
import { MetricsOverview } from './MetricsOverview';
import { MetricsBoard } from './ServiceMetricsTab';
import { TargetSelect } from '../servers/components/TargetSelect';
import { serverMetricTargets, targetFromParams, targetParams } from './metricPresentation';

/**
 * 서버의 메트릭 탭(DESIGN.md §4.2 메트릭 탐색, §4.7). 기본은 전체다: 문제가 있는 대상을 위에 크게, 나머지를 한 줄씩 그린다.
 * 대상 선택기로 하나만 좁히면 카드 격자이고 주소의 `?app=` 또는 `?container=`에 남는다. 기간(`?range=`)은 대상을 바꿔도 남는다.
 * 선택기가 들어갈 줄(기간·연결 버튼)은 부르는 쪽의 범위 줄이다(`bar`).
 */
export function ServerMetrics({ serverId, apps, agentId, containers, refreshKey, range, bar, onRetryContainers }: {
  serverId: string; apps: ObservedService[]; agentId?: string; containers: AgentServiceFlat[];
  refreshKey: number; range: GlobalTimeRange; bar: (picker: ReactNode) => ReactNode;
  /** 컨테이너 목록을 불러오지 못했을 때만 준다. 그릴 대상이 없으면 메트릭이 없다고 하지 않고 다시 시도를 보인다. */
  onRetryContainers?: () => void;
}) {
  const [params, setParams] = useLiveSearchParams();
  const selectedKey = targetFromParams(params);
  const targets = serverMetricTargets({ serverId, apps, agentId, containers, range });
  const selected = targets.find(t => t.id === selectedKey);
  const picker = <TargetSelect label="메트릭 대상" targets={targets} value={selected?.id} onChange={id => setParams(current => targetParams(current, id))} />;
  return <div className="space-y-heading">
    {bar(picker)}
    {selected ? <MetricsBoard key={selected.id} target={selected} range={range} refreshKey={refreshKey} />
      : <MetricsOverview serverId={serverId} targets={targets} agentId={agentId} range={range} refreshKey={refreshKey} onRetryContainers={onRetryContainers} />}
  </div>;
}
