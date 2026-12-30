import { useEffect, useState, type ReactNode } from 'react';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { EmptyState, LoadErrorBanner, Select, type GlobalTimeRange } from '../../components/common';
import { api, type AgentServiceFlat, type ObservedService } from '../../services/api';
import { MetricsBoard } from './ServiceMetricsTab';
import { TARGET_NOUN, serverMetricTargets, targetFromParams, targetParams } from './metricPresentation';
import { ChartLine } from 'lucide-react';

/**
 * 서버의 메트릭 탭(DESIGN.md §4.2 메트릭 탐색, §4.7). 기본은 전체: 메트릭을 연결한 앱과 메트릭을 보낸 컨테이너의 차트를 대상별로 묶어
 * 한 화면에 그린다. 대상 선택기로 하나만 좁히면 주소의 `?app=` 또는 `?container=`에 남고, 기간(`?range=`)은 대상을 바꿔도 남는다.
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
  // 메트릭을 보낸 컨테이너 이름. 모르는 동안은 빈 목록(주소가 고른 대상만), 조회에 실패하면 undefined(전부, 빈 묶음은 보드가 숨긴다).
  const [sending, setSending] = useState<ReadonlySet<string> | undefined>(() => new Set());
  const [loaded, setLoaded] = useState(!agentId);
  useEffect(() => {
    if (!agentId) return;
    let alive = true;
    api.getAgentServiceMetrics(agentId).then(
      rows => { if (alive) { setSending(new Set((rows ?? []).map(row => row.serviceName))); setLoaded(true); } },
      () => { if (alive) { setSending(undefined); setLoaded(true); } });
    return () => { alive = false; };
  }, [agentId, refreshKey]);

  const targets = serverMetricTargets({ serverId, apps, agentId, containers, sending, keep: selectedKey, range });
  const selected = targets.find(t => t.id === selectedKey);
  const picker = <Select aria-label="메트릭 대상" value={selected?.id ?? ''} onChange={event => setParams(current => targetParams(current, event.target.value || null))}
    wrapperClassName="min-w-0 w-full sm:w-64">
    <option value="">전체</option>
    {targets.map(t => <option key={t.id} value={t.id} data-container={t.kind === 'container' ? t.name : undefined}>{t.name} · {TARGET_NOUN[t.kind]}</option>)}
  </Select>;
  return <div className="space-y-heading">
    {bar(picker)}
    {targets.length ? <MetricsBoard targets={selected ? [selected] : targets} range={range} refreshKey={refreshKey} />
      : onRetryContainers ? <LoadErrorBanner inline title="컨테이너 목록을 불러오지 못했습니다" onRetry={onRetryContainers} />
      : loaded && <EmptyState icon={ChartLine} headingLevel="h2" title="아직 받은 메트릭이 없습니다" description="앱이나 컨테이너가 OpenTelemetry로 메트릭을 보내면 여기에 나타납니다." />}
  </div>;
}
