import { useEffect, useState } from 'react';
import { Tabs, tabId, tabPanelId, type GlobalTimeRange, type TabItem } from '../../components/common';
import { api, type AgentServiceFlat } from '../../services/api';
import type { RequestIncident } from '../api-requests/requestInsights';
import { containerPath } from './dockerPaths';
import { AgentUptimeOverview } from '../uptime/components/AgentUptimeOverview';
import { AgentResponseTimeChart } from '../uptime/components/AgentResponseTimeChart';
import { AgentFailureHistory } from '../uptime/components/AgentFailureHistory';
import { AgentServiceLogsTab } from '../logs/components/ServiceLogsTab';
import { AgentServiceRequestsTab } from '../api-requests/ServiceRequestsTab';
import { AgentServiceTracesTab } from '../traces/components/ServiceTracesTab';
import { AgentServiceMetricsTab } from '../metrics/ServiceMetricsTab';
import { ContainerInfraTab } from './ContainerInfraTab';
import { IncidentFigures, RecentContainerLogs } from './ContainerOverview';

export interface ContainerTabsProps {
  service: AgentServiceFlat;
  /** 장애 띠 이름표가 가는 컨테이너 개요의 주소. Collector ID가 서버 ID와 같다고 가정하지 않는다. */
  serverId: string;
  agentId: string;
  serviceKey: string;
  refreshKey: number;
  /** Shared chart time range picked in the page header. */
  range: GlobalTimeRange;
  traceId?: string;
}

export type DetailTab = 'uptime' | 'logs' | 'requests' | 'traces' | 'metrics' | 'infra';

const TABS: TabItem<DetailTab>[] = [
  // 첫 탭은 컨테이너의 개요다(G안): 장애 수치 → 업타임(수치 + 90일 띠) → 응답 시간 → 최근 로그 | 이벤트.
  { key: 'uptime',   label: '개요' },
  { key: 'logs',     label: '로그' },
  { key: 'requests', label: 'API 요청' },
  { key: 'traces',   label: '트레이스' },
  { key: 'metrics',  label: '메트릭' },
  { key: 'infra',    label: '호스트 인프라' },
];

function UptimeContent({ service, agentId, serviceKey, refreshKey, range, onOpenLogs }: ContainerTabsProps & { onOpenLogs: () => void }) {
  // 제목 없는 '지금 상태' 덩어리(장애 수치 + 업타임 수치·90일 띠, 사이 16px) → 40px(summary) → 제목 있는 구역들(응답 시간 → 최근 로그 | 이벤트, 사이 32px).
  // 덩어리 뒤를 구역 사이보다 넓게 두어 제목 없는 수치가 다음 구역의 머리로 읽히지 않는다(DESIGN.md §3.7).
  return (
    <div className="flex flex-col gap-summary">
      <div className="flex flex-col gap-tile">
        <IncidentFigures service={service} refreshKey={refreshKey} />
        <AgentUptimeOverview agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} />
      </div>
      <div className="flex flex-col gap-section">
        <AgentResponseTimeChart key={range} agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} />
        <div className="grid gap-x-10 gap-y-section xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <RecentContainerLogs agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} onOpenLogs={onOpenLogs} />
          <AgentFailureHistory agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} />
        </div>
      </div>
    </div>
  );
}

/**
 * 이 컨테이너의 진행 중 장애(업타임 체크가 응답 없음). API 요청 차트가 앱 상세와 같이 장애 띠로 그려 요청 오류와 장애를 한 축에서 잇는다.
 * 띠 이름표는 컨테이너 개요(장애 요약)로 간다.
 */
function useContainerIncidents({ service, serverId, refreshKey }: Pick<ContainerTabsProps, 'service' | 'serverId' | 'refreshKey'>): RequestIncident[] {
  const [incidents, setIncidents] = useState<RequestIncident[]>([]);
  const down = service.seen && !service.healthy;
  useEffect(() => {
    if (!down) return;
    let alive = true;
    api.getAgentIncidents(service.agentId, 7, 50).then((rows) => {
      if (!alive) return;
      const active = (rows ?? []).find((incident) => incident.key === service.key && incident.active);
      setIncidents(active ? [{ id: `${service.key}-${active.startedAt}`, name: service.name, startedAt: active.startedAt, to: containerPath(serverId, service.key) }] : []);
    }, () => { if (alive) setIncidents([]); });
    return () => { alive = false; };
  }, [down, service.agentId, service.key, service.name, serverId, refreshKey]);
  return down ? incidents : [];
}

function RequestsContent({ service, serverId, agentId, serviceKey, refreshKey, range, traceId }: ContainerTabsProps) {
  const incidents = useContainerIncidents({ service, serverId, refreshKey });
  return <AgentServiceRequestsTab agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} traceId={traceId} runtime={service.runtime} incidents={incidents} />;
}

function TabContent({ tab, onOpenLogs, ...props }: { tab: DetailTab; onOpenLogs: () => void } & ContainerTabsProps) {
  const { agentId, serviceKey, refreshKey, range, traceId } = props;
  if (tab === 'logs')     return <AgentServiceLogsTab agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} traceId={traceId} />;
  if (tab === 'requests') return <RequestsContent {...props} />;
  if (tab === 'traces')   return <AgentServiceTracesTab agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} />;
  if (tab === 'metrics')  return <AgentServiceMetricsTab agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} />;
  if (tab === 'infra')    return <ContainerInfraTab agentId={agentId} refreshKey={refreshKey} range={range} />;
  return <UptimeContent {...props} onOpenLogs={onOpenLogs} />;
}

// Tab bar + content for a single agent service. Resets to the uptime tab when
// the selected service changes (key={serviceKey} at the call site).
export function ContainerTabs({ initialTab = 'uptime', tab, onTabChange, ...props }: ContainerTabsProps & {
  initialTab?: DetailTab;
  tab?: DetailTab;
  /** source는 키보드(화살표, Home, End)로 바꾼 경우에만 'keyboard'다. */
  onTabChange?: (tab: DetailTab, source?: 'keyboard') => void;
}) {
  const [uncontrolledTab, setUncontrolledTab] = useState<DetailTab>(initialTab);
  const activeTab = tab ?? uncontrolledTab;
  const changeTab = (nextTab: DetailTab, source?: 'keyboard') => {
    onTabChange?.(nextTab, source);
    if (tab === undefined) setUncontrolledTab(nextTab);
  };
  const idPrefix = `service-${props.serviceKey}`;
  return (
    // 탭 → 패널 24px(group).
    <div className="page-stack">
      {/* Tabs는 포커스 링 자리로 -m-1을 가져 부모의 간격이 닿지 않는다. 한 겹 감싸 page-stack이 간격을 준다. */}
      <div className="min-w-0"><Tabs items={TABS} active={activeTab} onChange={changeTab} ariaLabel="컨테이너 데이터" idPrefix={idPrefix} /></div>
      <div role="tabpanel" id={tabPanelId(idPrefix, activeTab)} aria-labelledby={tabId(idPrefix, activeTab)}>
        <TabContent tab={activeTab} {...props} onOpenLogs={() => changeTab('logs')} />
      </div>
    </div>
  );
}
