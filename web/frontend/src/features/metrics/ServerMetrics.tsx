import type { ReactNode } from 'react';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { Select, type GlobalTimeRange } from '../../components/common';
import type { AgentServiceFlat, ObservedService } from '../../services/api';
import { MetricsOverview } from './MetricsOverview';
import { MetricsBoard } from './ServiceMetricsTab';
import { TARGET_NOUN, serverMetricTargets, targetFromParams, targetParams } from './metricPresentation';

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
  const picker = <Select aria-label="메트릭 대상" value={selected?.id ?? ''} onChange={event => setParams(current => targetParams(current, event.target.value || null))}
    wrapperClassName="min-w-0 w-full sm:w-64">
    <option value="">전체</option>
    {targets.map(t => <option key={t.id} value={t.id} data-container={t.kind === 'container' ? t.name : undefined}>{t.name} · {TARGET_NOUN[t.kind]}</option>)}
  </Select>;
  return <div className="space-y-heading">
    {bar(picker)}
    {selected ? <MetricsBoard key={selected.id} target={selected} range={range} refreshKey={refreshKey} />
      : <MetricsOverview serverId={serverId} targets={targets} agentId={agentId} containers={containers} range={range} refreshKey={refreshKey} onRetryContainers={onRetryContainers} />}
  </div>;
}
