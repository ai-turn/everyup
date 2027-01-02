import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, ContainerName, EmptyState, LoadErrorBanner, OverflowMenu, StatusLight, TabRangePicker, type GlobalTimeRange, type StatusTone } from '../../../components/common';
import type { ObservedService, TelemetrySignal, UptimeMonitor } from '../../../services/api';
import { formatDateTime } from '../../../utils/incidentFormat';
import { useHeldToken } from '../../../hooks/useHeldToken';
import { useLiveSearchParams } from '../../../hooks/useLiveSearchParams';
import { useTimeRange } from '../../../hooks/useTimeRange';
import { LOG_RANGE, readRange, withRange } from '../../../components/common/timeRange';
import { useDirectServicePanel } from '../../telemetry/useDirectServicePanel';
import { CONNECT_APP, connectName, connectSubject } from '../../connections/connectCopy';
import { containerPath } from '../../docker/dockerPaths';
import { AgentServiceLogsTab, ServerLogsTab } from '../../logs/components/ServiceLogsTab';
import { AgentServiceRequestsTab, ServerRequestsTab } from '../../api-requests/ServiceRequestsTab';
import { monitorIncidents } from '../../api-requests/requestInsights';
import { ServerMetrics } from '../../metrics/ServerMetrics';
import { TARGET_NOUN, serverMetricTargets, targetFromParams, targetKey, targetParams } from '../../metrics/metricPresentation';
import { AppTabPanel } from '../app/AppTabPanel';
import { DEFAULT_APP_TAB } from '../app/appTabs';
import { appPath } from '../serverPaths';
import { appPanelStatus, capabilityTargets, dockerCollects, withoutErrorRate, type PanelStatus, type ServerCapabilityTabProps } from '../serverStatus';
import { ConnectPrompt } from './ConnectPrompt';
import { TargetSelect } from './TargetSelect';
import { Globe, Plus, ScrollText } from 'lucide-react';
import { AdminOnly } from '../../../contexts/AuthContext';
import { useBreakpoint } from '../../../hooks/useMediaQuery';

type AppCapability = 'logs' | 'api' | 'metrics';
// 탭이 연결하고 보이는 OpenTelemetry 신호(API 요청은 트레이스에서 만든다).
const SIGNAL = { logs: 'logs', api: 'traces', metrics: 'metrics' } as const satisfies Record<AppCapability, TelemetrySignal>;

// 빈 탭은 앱을 연결하면 이 탭에서 무엇을 보는지 말한다.
const EMPTY_DESCRIPTION: Record<AppCapability, string> = {
  api: '앱을 연결하면 요청 수, 응답 시간, 오류를 볼 수 있습니다.',
  logs: '앱을 연결하면 로그를 검색하고 오류가 늘어난 때를 볼 수 있습니다.',
  metrics: '앱을 연결하면 CPU, 메모리처럼 앱이 보내는 메트릭을 차트로 볼 수 있습니다.',
};

// 선택기의 앱 순서: 장애 → 확인 필요(수신 대기, 오류율 기준 초과) → 수집 중 → 대기(연결 중지됨), 같으면 이름순.
// 연결 중지됨은 보일 새 데이터가 없어 맨 아래다(서버 목록의 대상 순서와 이 점만 다르다).
const STATE_ORDER: Record<StatusTone, number> = { error: 0, warn: 1, healthy: 2, idle: 3 };

/** status는 범위 줄이 보이는 수집 상태, order는 선택기에서의 순서(탭의 표시와 같은 판정)다. */
export interface AppScopeItem { app: ObservedService; status: PanelStatus; order: number }

/**
 * 서버의 로그·API 요청·메트릭 탭(DESIGN.md §4.7). 앱도 컨테이너도 없으면 연결 안내, 있으면 범위 줄(`ScopeBar`) 아래에 데이터를 바로 보인다.
 * 세 탭 모두 처음에는 모든 앱과 컨테이너를 함께 보이고, 범위 줄의 대상 선택기로 하나만 좁힌다.
 * 고른 대상은 주소의 `?app=` 또는 `?container=`이고 세 탭이 함께 쓴다(tabSearch).
 */
export function ServerAppTab({ row, onChanged, unknown, stale, onRetry, capability, refreshToken, onConnectApp }: ServerCapabilityTabProps & {
  capability: AppCapability;
  /** `앱 연결` 대화 상자를 연다. 창은 서버 화면에 하나다(ServerDetailPage). */
  onConnectApp: () => void;
}) {
  const [searchParams] = useLiveSearchParams();
  const serverId = row.server.id;
  const ids = new Set(capabilityTargets(row.targets, capability).map((target) => target.id));
  const items: AppScopeItem[] = row.targets.apps.filter((app) => ids.has(app.id))
    // 이전 정보이면 확인 불가다. 오류율이 기준을 넘은 앱은 맨 위로 오지만, 그 말은 바로 아래 오류율 칸이 하므로 상태에는 넣지 않는다.
    .map((app) => ({ app, status: appPanelStatus(withoutErrorRate(row), capability, app, Boolean(stale)), order: STATE_ORDER[appPanelStatus(row, capability, app, Boolean(stale)).tone] }))
    .sort((a, b) => a.order - b.order || a.app.name.localeCompare(b.app.name));
  const fallback = capability === 'logs' ? LOG_RANGE : undefined;
  const { range } = useTimeRange(fallback);

  const connectButton = (variant?: 'secondary', collapseLabel = false) => <AdminOnly><Button variant={variant} collapseLabel={collapseLabel} onClick={onConnectApp}><Plus />{CONNECT_APP}</Button></AdminOnly>;
  // 휴대폰의 범위 줄에서는 연결을 더보기에 둔다. 기간 옆의 `+` 아이콘만으로는 무엇을 더하는지 알 수 없었다(2026-12-18 점검).
  const wide = useBreakpoint('sm');
  const scopeAction = wide ? connectButton('secondary', true) : <OverflowMenu items={[{ label: CONNECT_APP, icon: Plus, onSelect: onConnectApp }]} />;
  // Docker Collector가 컨테이너의 로그·요청·메트릭을 모으면 그것도 이 탭의 본문이다(ADR 0012).
  // 탭의 상태·낭독 개수와 같은 판정(dockerCollects)이라, 탭은 수집 중인데 본문은 `연결하세요`인 일이 없다.
  const docker = dockerCollects(row.targets, capability) ? row.targets.docker : undefined;
  const onRetryContainers = row.containersUnknown ? onRetry : undefined;

  const content = () => {
    // 이전 목록에 앱이 없어도 다시 불러오지 못했으면 연결되지 않았다고 단정하지 않는다.
    if (unknown || (stale && !items.length && !docker)) return <LoadErrorBanner inline title={`${connectName(capability)} 연결 정보를 불러오지 못했습니다`} onRetry={onRetry} />;
    if (!items.length && !docker) {
      return <ConnectPrompt target={capability} title={`아직 연결한 ${connectSubject(capability)} 없습니다`} description={EMPTY_DESCRIPTION[capability]}>{connectButton()}</ConnectPrompt>;
    }
    if (capability === 'metrics') {
      return <ServerMetrics onRetryContainers={onRetryContainers} serverId={serverId} apps={items.map(item => item.app)} agentId={docker?.id}
        containers={row.knownContainers} refreshKey={refreshToken} range={range}
        bar={(picker) => <ScopeBar action={scopeAction}>{picker}</ScopeBar>} />;
    }
    return <ServerTraffic row={row} capability={capability} items={items} agentId={docker?.id} range={range} fallback={fallback} action={scopeAction} refreshToken={refreshToken}
      traceId={searchParams.get('traceId') ?? undefined} onChanged={onChanged} onRetryContainers={onRetryContainers} />;
  };

  return content();
}

// Docker Collector만 있고 아직 컨테이너가 없는 서버.
const NO_CONTAINERS = {
  logs: { icon: ScrollText, title: '아직 수집된 컨테이너 로그가 없습니다', description: 'Docker Collector가 컨테이너를 감지하면 로그가 여기에 표시됩니다.' },
  api: { icon: Globe, title: '최근 요청이 없습니다', description: '컨테이너가 요청을 받으면 추이가 여기에 표시됩니다.' },
};

/**
 * 로그와 API 요청 탭. 처음에는 서버의 모든 앱과 컨테이너이고, 대상을 고르면 그 대상의 페이지와 같은 본문이다.
 * 대상이 하나뿐이면 선택기 없이 그 대상을 연다. 주소의 대상이 이 탭에 없으면 전체다.
 */
function ServerTraffic({ row, capability, items, agentId, range, fallback, action, refreshToken, traceId, onChanged, onRetryContainers }: {
  row: ServerCapabilityTabProps['row'];
  capability: 'logs' | 'api';
  items: AppScopeItem[];
  agentId?: string;
  range: GlobalTimeRange;
  fallback?: GlobalTimeRange;
  action: ReactNode;
  refreshToken: number;
  traceId?: string;
  onChanged: () => Promise<void>;
  /** 컨테이너 목록을 불러오지 못했을 때만 준다. */
  onRetryContainers?: () => void;
}) {
  const [params, setParams] = useLiveSearchParams();
  const serverId = row.server.id;
  const targets = serverMetricTargets({ serverId, apps: items.map((item) => item.app), agentId, containers: row.knownContainers, range });
  const incidents = useMemo(() => monitorIncidents(serverId, row.targets.monitors), [serverId, row.targets.monitors]);
  const missing = agentId && row.knownContainers.length === 0 && onRetryContainers
    ? <LoadErrorBanner inline title="컨테이너 목록을 불러오지 못했습니다" onRetry={onRetryContainers} /> : null;
  // 컨테이너 목록을 모르는 동안에는 앱이 하나여도 그것뿐이라고 보지 않는다.
  const only = targets.length === 1 && !missing ? targets[0] : undefined;
  const selected = targets.find((target) => target.id === targetFromParams(params)) ?? only;
  // 보던 조건(레벨, 오류만, 검색어, 고른 구간)은 대상을 바꿔도 남는다. 쪽, 패턴, Endpoint, 트레이스는 앞 대상의 것이라 버린다.
  const pick = (id: string | null) => setParams((current) => {
    for (const name of ['app', 'container', 'traceId', 'logPage', 'pattern', 'page', 'method', 'pathTemplate', 'status', 'errorMessage']) current.delete(name);
    for (const [name, value] of targetParams(new URLSearchParams(), id)) current.set(name, value);
    return current;
  });
  // 누른 줄은 상자와 함께 사라지므로 포커스를 선택기로 옮긴다.
  const pickFromBox = (id: string) => { pick(id); document.querySelector<HTMLElement>('[data-app-scope] [role="combobox"]')?.focus(); };
  const app = items.find((item) => selected?.id === targetKey('app', item.app.id));
  const picked = readRange(params);
  const page = (path: string) => picked ? withRange(path, picked) : path;
  const to = app ? page(appPath(serverId, app.app.id, DEFAULT_APP_TAB[capability]))
    : selected?.source.kind === 'agent' ? page(`${containerPath(serverId, selected.source.serviceKey)}?tab=${DEFAULT_APP_TAB[capability]}`) : undefined;
  const link = (children: ReactNode, name = '') => <Link to={to!} className={`${name} text-text link-underline max-sm:min-h-11 max-sm:content-center`}>{children}</Link>;
  const shown = { refreshKey: refreshToken, range, traceId, incidents };
  const [All, Container] = capability === 'logs' ? [ServerLogsTab, AgentServiceLogsTab] : [ServerRequestsTab, AgentServiceRequestsTab];
  return (
    <div className="space-y-heading">
      <ScopeBar fallback={fallback} action={action} meta={selected && <>
        {app && <AppScopeState item={app} />}
        {!only && link(`${TARGET_NOUN[selected.kind]} 정보`)}
      </>}>
        {only ? link(only.kind === 'container' ? <ContainerName name={only.name} wrap /> : only.name, 'min-w-0 wrap-anywhere font-medium')
          : targets.length > 0 ? <TargetSelect label={capability === 'logs' ? '로그 대상' : 'API 요청 대상'} targets={targets} value={selected?.id} onChange={pick} /> : null}
      </ScopeBar>
      {missing}
      {app ? <AppScopeData key={app.app.id} app={app.app} capability={capability} range={range} refreshToken={refreshToken} traceId={traceId} onChanged={onChanged} monitors={row.targets.monitors} />
        : selected?.source.kind === 'agent' ? <Container key={selected.id} agentId={selected.source.agentId} serviceKey={selected.source.serviceKey} {...shown} />
          : targets.length > 0 ? <All serverId={serverId} targets={targets} onPickTarget={pickFromBox} {...shown} />
            // 컨테이너가 없으면(설치 전) 빈 목록 대신 기다리는 것을 말한다.
            : !missing && <EmptyState {...NO_CONTAINERS[capability]} headingLevel="h2" />}
    </div>
  );
}

/**
 * 범위 줄의 틀: 왼쪽에 대상(선택기·이름)과 그 상태(meta), 오른쪽에 연결 조작. 로그·API 요청·메트릭·DB 탭이 같이 쓴다.
 * 기간은 넓은 화면에서 탭 줄의 오른쪽 끝이고, 좁은 화면에서만 연결 조작 앞이다(TabRangePicker).
 * 휴대폰에서는 대상과 기간·조작이 44px 한 줄이고, 상태는 그 아래 줄이다. 대상·상태·기간이 한 줄씩이면 첫 로그가 첫 화면 밖으로 밀렸다(2026-12-18 점검).
 */
export function ScopeBar({ children, meta, fallback, action }: {
  children: ReactNode;
  meta?: ReactNode;
  /** 주소에 시간이 없을 때의 기간. */
  fallback?: GlobalTimeRange;
  action: ReactNode;
}) {
  return (
    <div data-app-scope className="flex flex-wrap items-center gap-x-3 gap-y-2 max-sm:gap-x-2">
      {/* 320px처럼 좁아 선택기가 7rem보다 작아지면 기간이 다음 줄로 간다. */}
      <div className="flex min-w-0 max-w-full items-center type-body max-sm:min-w-28 max-sm:flex-1">{children}</div>
      {meta && <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 type-body max-sm:order-last max-sm:w-full">{meta}</div>}
      <div className="ml-auto flex min-w-0 max-w-full items-center justify-end gap-2">
        <TabRangePicker value={fallback} />
        {action}
      </div>
    </div>
  );
}

/** 고른 앱의 수집 상태와 마지막 수신. */
function AppScopeState({ item: { app, status } }: { item: AppScopeItem }) {
  return <>
    {/* 수신만 확인한 `수집 중`은 모양 없는 글자다(PanelStatus.receiving). */}
    {status.receiving ? <span className="type-caption text-text">{status.label}</span> : <StatusLight tone={status.tone} label={status.label} />}
    {!status.stale && app.lastSeenAt && <span className="tabular-nums text-text-muted">마지막 수신 {formatDateTime(app.lastSeenAt)}</span>}
  </>;
}

/** 고른 앱의 데이터. 앱 페이지의 그 탭과 같은 본문이다(AppTabPanel). 키 재발급 대화 상자도 앱 페이지와 같다. */
function AppScopeData({ app, capability, range, refreshToken, traceId, onChanged, monitors }: {
  app: ObservedService;
  capability: AppCapability;
  range: GlobalTimeRange;
  refreshToken: number;
  traceId?: string;
  onChanged: () => Promise<void>;
  monitors: UptimeMonitor[];
}) {
  // 연결 해제·삭제는 앱 페이지의 일이라 여기서는 쓰지 않는다(removalItem을 그리지 않는다).
  const { processing, connection, dialogs } = useDirectServicePanel(app, SIGNAL[capability], () => void onChanged(), onChanged);
  const token = useHeldToken(refreshToken, processing);
  return (
    <>
      <AppTabPanel tab={DEFAULT_APP_TAB[capability]} app={app} range={range} token={token} traceId={traceId} onRotateKey={connection.onRotateKey} onChanged={onChanged} monitors={monitors} />
      {dialogs}
    </>
  );
}
