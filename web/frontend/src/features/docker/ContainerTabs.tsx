import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NowBlock, Section, TabRow, Tabs, tabId, tabPanelId, type GlobalTimeRange, type TabItem } from '../../components/common';
import { isPast, rangeName, rangeParams } from '../../components/common/timeRange';
import type { RequestWindow } from '../api-requests/useRequestQuery';
import { api, type AgentServiceFlat, type InfrastructureResource, type TimelineIncident } from '../../services/api';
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
import { ContainerUsageCards } from './ContainerUsageCards';
import { ContainerIncidentCard, RecentContainerLogs, type ContainerIncidents } from './ContainerOverview';
import { agentSummary, useRecentRequests } from '../api-requests/recentRequestStatus';
import { containerTone, outageCause } from './containerValues';
import { BREACHED_LABEL, infrastructureState } from '../servers/serverStatus';
import { ATTENTION_STATUS } from '../api-requests/recentRequestStatus';
import { tabIssue } from '../servers/tabIssue';
import { RecentRequestCells } from '../api-requests/RecentRequests';

export interface ContainerTabsProps {
  service: AgentServiceFlat;
  /** 장애 띠 이름표가 가는 컨테이너 개요의 주소. Collector ID가 서버 ID와 같다고 가정하지 않는다. */
  serverId: string;
  serverName: string;
  agentId: string;
  serviceKey: string;
  host?: InfrastructureResource;
  refreshKey: number;
  /** Shared chart time range picked in the page header. */
  range: GlobalTimeRange;
  traceId?: string;
}

export type DetailTab = 'uptime' | 'logs' | 'requests' | 'traces' | 'metrics' | 'infra';

const TABS: TabItem<DetailTab>[] = [
  // 첫 탭은 컨테이너의 개요다(G안): 장애 카드 → 업타임(수치 + 90일 띠) → CPU·메모리 → API 요청 → 응답 시간(HTTP·TCP 체크만) → 최근 로그 | 이벤트.
  { key: 'uptime',   label: '개요' },
  { key: 'requests', label: 'API 요청' },
  { key: 'traces',   label: '트레이스' },
  { key: 'logs',     label: '로그' },
  { key: 'metrics',  label: '메트릭' },
  { key: 'infra',    label: '인프라' },
];

/**
 * 컨테이너 개요의 `API 요청`(요청 탭 맨 위와 같은 띠: 최근 10분, 지난 시간을 보면 그 시간). 요청을 받는 컨테이너에만 둔다: 지금이나 지난주 같은 10분에 요청이 있었으면
 * 받는 것으로 본다(DB·캐시 컨테이너에 `요청 없음` 구역을 두지 않는다). 조회에 실패하면 실패를 보인다.
 */
function ContainerRequests({ service, recent, period, onOpen }: { service: AgentServiceFlat; recent: ReturnType<typeof useRecentRequests>; period?: string; onOpen: () => void }) {
  // ponytail: 받는지는 최근 10분과 지난주 같은 10분으로만 본다. 드물게 받는 컨테이너는 빠질 수 있다(수집 프로필에 요청 여부가 생기면 그것으로).
  const { result } = recent;
  // 불러오는 동안은 언어 런타임이 있는 컨테이너(앱)에만 자리를 둔다. 자리가 없으면 요청이 온 뒤 아래 차트가 190px 밀렸다.
  if ((result.state === 'loading' && !service.runtime) || (result.state === 'ready' && result.recent.count === 0 && result.baseline.errorRate === null)) return null;
  return (
    <Section label="API 요청" title="API 요청"
      actions={<button type="button" onClick={onOpen} className="inline-flex min-h-11 cursor-pointer items-center type-caption text-text-muted link-underline sm:min-h-0">API 요청 보기</button>}>
      <RecentRequestCells {...recent} period={period} />
    </Section>
  );
}

function UptimeContent({ service, serverId, agentId, serviceKey, refreshKey, range, onOpenTab, recent, incidents }: ContainerTabsProps & {
  onOpenTab: (tab: DetailTab) => void; recent: ReturnType<typeof useRecentRequests>; incidents: ContainerIncidents;
}) {
  const down = service.seen && !service.healthy;
  const outages = (incidents ?? []).map((incident): TimelineIncident => ({ ...incident, source: 'docker', targetName: service.name,
    targetPath: containerPath(serverId, service.key), message: incident.active ? outageCause(service) : undefined }));
  // 제목 없는 '지금 상태' 덩어리(장애 카드 + 업타임 수치·90일 띠 + CPU·메모리, 사이 16px) → 40px(summary) → 제목 있는 구역들
  // (API 요청 → 응답 시간 → 최근 로그 | 이벤트, 사이 32px). 요청(증상)이 체크 응답 시간보다 먼저다(DESIGN.md §3.7·§4.7).
  return (
    <NowBlock now={[
      <ContainerIncidentCard key="incident" service={service} incidents={incidents} />,
      <AgentUptimeOverview key="uptime" agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} />,
      <ContainerUsageCards key="usage" service={service} serverId={serverId} refreshKey={refreshKey} range={range} />,
    ]}>
      <div className="flex flex-col gap-section">
        <ContainerRequests service={service} recent={recent} period={isPast(range) ? rangeName(range) : undefined} onOpen={() => onOpenTab('requests')} />
        {/* 컨테이너 상태만 확인하는 체크는 응답 시간을 재지 않는다. */}
        {service.checkType !== 'docker' && <AgentResponseTimeChart service={service} serverId={serverId} refreshKey={refreshKey} range={range} incidents={outages} />}
        <div className="grid gap-x-10 gap-y-section xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <RecentContainerLogs agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} onOpenLogs={() => onOpenTab('logs')} />
          <AgentFailureHistory agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} incidents={down ? incidents : []} />
        </div>
      </div>
    </NowBlock>
  );
}

/** 이 컨테이너의 7일 장애. 한 번 받아 개요(장애 카드, 응답 시간 차트의 띠, 이벤트)와 다른 탭의 차트가 함께 쓴다. */
function useContainerIncidents({ agentId, key }: AgentServiceFlat, refreshKey: number, enabled: boolean): ContainerIncidents {
  const [incidents, setIncidents] = useState<ContainerIncidents>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api.getAgentIncidents(agentId, 7, 50)
      .then((rows) => { if (alive) setIncidents((rows ?? []).filter((incident) => incident.key === key)); })
      .catch(() => { if (alive) setIncidents(null); });
    return () => { alive = false; };
  }, [agentId, key, refreshKey, enabled]);
  return incidents;
}

function TabContent({ tab, onOpenTab, recent, ...props }: { tab: DetailTab; recent: ReturnType<typeof useRecentRequests>; onOpenTab: (tab: DetailTab) => void } & ContainerTabsProps) {
  const { agentId, serviceKey, refreshKey, range, traceId, service, serverId } = props;
  const down = service.seen && !service.healthy;
  const history = useContainerIncidents(service, refreshKey, down || tab === 'uptime');
  // 다른 탭의 차트에는 진행 중 장애만 띠로 그려 요청 오류와 장애를 한 축에서 잇는다. 띠 이름표는 컨테이너 개요(장애 카드)로 간다.
  const incidents = useMemo<RequestIncident[]>(() => (down && history ? history : []).filter((incident) => incident.active)
    .map(({ startedAt }) => ({ id: `${service.key}-${startedAt}`, name: service.name, startedAt, to: containerPath(serverId, service.key) })),
  [down, history, service.key, service.name, serverId]);
  if (tab === 'logs')     return <AgentServiceLogsTab agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} traceId={traceId} incidents={incidents} />;
  if (tab === 'requests') return <AgentServiceRequestsTab agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} traceId={traceId} runtime={service.runtime} incidents={incidents} />;
  if (tab === 'traces')   return <AgentServiceTracesTab agentId={agentId} serviceKey={serviceKey} refreshKey={refreshKey} range={range} />;
  if (tab === 'metrics')  return <AgentServiceMetricsTab agentId={agentId} serviceKey={serviceKey} serverId={serverId} service={service} refreshKey={refreshKey} range={range} />;
  if (tab === 'infra')    return <ContainerInfraTab service={service} serverId={serverId} serverName={props.serverName} refreshKey={refreshKey} range={range} incidents={incidents} />;
  return <UptimeContent {...props} incidents={history} recent={recent} onOpenTab={onOpenTab} />;
}

// Tab bar + content for a single agent service. Resets to the uptime tab when
// the selected service changes (key={serviceKey} at the call site).
export function ContainerTabs({ initialTab = 'uptime', tab, onTabChange, rangePicker, ...props }: ContainerTabsProps & {
  /** 탭 줄 오른쪽 끝의 기간 고르기. 기간을 쓰지 않는 탭과 좁은 화면에는 없다. */
  rangePicker?: ReactNode;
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
  const { agentId, serviceKey, refreshKey, range } = props;
  const fetches = useMemo(() => [agentSummary(agentId, serviceKey)], [agentId, serviceKey]);
  const past = useMemo(() => isPast(range) ? { ...rangeParams(range) as RequestWindow, name: rangeName(range) } : undefined, [range]);
  const recent = useRecentRequests(fetches, refreshKey, past);
  const tone = containerTone(props.service);
  const host = props.host && infrastructureState(props.host);
  const tabs = TABS.map(tab => ({ ...tab, ...(
    tab.key === 'uptime' ? tabIssue(tone)
      : tab.key === 'infra' ? tabIssue(host?.state, host?.detail)
      : tab.key === 'requests' && recent.result.state === 'ready' && recent.result.judged.attention
        ? tabIssue(ATTENTION_STATUS.tone, BREACHED_LABEL.api) : undefined
  ) }));
  return (
    // 탭 → 패널 24px(group).
    <div className="page-stack">
      <TabRow label={`${TABS.find(({ key }) => key === activeTab)!.label} 탭 조작`}
        tabs={<Tabs items={tabs} active={activeTab} onChange={changeTab} ariaLabel="컨테이너 데이터" idPrefix={idPrefix} />}>{rangePicker}</TabRow>
      <div role="tabpanel" id={tabPanelId(idPrefix, activeTab)} aria-labelledby={tabId(idPrefix, activeTab)}>
        <TabContent tab={activeTab} recent={recent} {...props} onOpenTab={changeTab} />
      </div>
    </div>
  );
}
