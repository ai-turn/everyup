import { useRef, useState, type ReactNode } from 'react';
import { toast } from 'react-hot-toast';
import { Link, useNavigate } from 'react-router-dom';
import { Button, LoadErrorBanner, OverflowMenu, Select, StatusLight, TimeRangePicker, parseTimeRange, type GlobalTimeRange, type StatusTone } from '../../../components/common';
import type { ObservedService, TelemetrySignal, UptimeMonitor } from '../../../services/api';
import { formatDateTime } from '../../../utils/incidentFormat';
import { useHeldToken } from '../../../hooks/useHeldToken';
import { useLiveSearchParams } from '../../../hooks/useLiveSearchParams';
import { DirectTelemetrySetupDialog } from '../../telemetry/components/DirectTelemetrySetupDialog';
import { useDirectServicePanel } from '../../telemetry/useDirectServicePanel';
import { connectAction, connectDone, connectName } from '../../connections/connectCopy';
import { DockerLogsSection, DockerRequestsSection } from '../../docker/DockerDataSections';
import { LogRangeControl } from '../../logs/logRangeControl';
import { ServerMetrics } from '../../metrics/ServerMetrics';
import { AppTabPanel } from '../app/AppTabPanel';
import { DEFAULT_APP_TAB } from '../app/appTabs';
import { appPath, serverPath } from '../serverPaths';
import { useConnectRequested } from '../useConnectRequested';
import { appPanelStatus, capabilityTargets, dockerCollects, withoutErrorRate, type PanelStatus, type ServerCapabilityTabProps } from '../serverStatus';
import { ConnectPrompt, TabAction } from './ConnectPrompt';
import { Plus } from 'lucide-react';
import { AdminOnly } from '../../../contexts/AuthContext';
import { useBreakpoint } from '../../../hooks/useMediaQuery';

type AppCapability = 'logs' | 'api' | 'metrics';
// 탭이 연결하고 보이는 OpenTelemetry 신호(API 요청은 트레이스에서 만든다).
const SIGNAL = { logs: 'logs', api: 'traces', metrics: 'metrics' } as const satisfies Record<AppCapability, TelemetrySignal>;

// 연결 안내는 무엇을 받는지 한 문장이다. 키·설정 파일 이야기는 대화 상자가 발급 전에 한다(DESIGN.md §9.17).
const COPY: Record<AppCapability, { connectTitle: string; connectDescription: string }> = {
  logs: { connectTitle: '이 서버의 로그를 연결하세요', connectDescription: '앱이 OpenTelemetry로 보내는 로그를 받습니다.' },
  api: { connectTitle: '이 서버의 API 요청을 연결하세요', connectDescription: '앱이 OpenTelemetry로 보내는 트레이스로 요청 상태와 오류를 봅니다.' },
  metrics: { connectTitle: '이 서버의 메트릭을 연결하세요', connectDescription: '앱이 OpenTelemetry로 보내는 메트릭을 차트로 봅니다.' },
};

// 고를 앱의 순서: 장애 → 확인 필요(수신 대기, 오류율 기준 초과) → 수집 중 → 대기(연결 중지됨), 같으면 이름순. 고르지 않았으면 맨 위 앱을 보인다.
// 연결 중지됨은 보일 새 데이터가 없어 맨 아래다(서버 목록의 대상 순서와 이 점만 다르다).
const STATE_ORDER: Record<StatusTone, number> = { error: 0, warn: 1, healthy: 2, idle: 3 };

/** status는 범위 줄이 보이는 수집 상태, order는 앱 선택의 순서(탭의 표시와 같은 판정)다. */
export interface AppScopeItem { app: ObservedService; status: PanelStatus; order: number }

/**
 * 로그·API 요청은 한 앱의 데이터를, 메트릭은 앱·컨테이너 전체의 차트를 보인다(DESIGN.md §4.7). 앱이 없으면 연결 안내, 있으면 범위 줄
 * (`AppScopeBar`, 메트릭은 대상 선택기를 넣은 `ScopeBar`) 아래에 데이터를 바로 보인다. 고른 대상은 주소의 `?app=`(메트릭은 `?container=`도)이다.
 */
export function ServerAppTab({ row, onChanged, unknown, stale, onRetry, actionSlot, capability, refreshToken }: ServerCapabilityTabProps & { capability: AppCapability }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useLiveSearchParams();
  const copy = COPY[capability];
  // 개요의 `{기능} 연결`로 왔으면 연결 대화 상자를 연 채로 시작한다.
  const [adding, setAdding] = useState(useConnectRequested());
  // 설정 안내의 "보기"를 눌렀다. 닫기(X)와 구분해 한 번만 처리한다.
  const created = useRef(false);
  const serverId = row.server.id;
  const ids = new Set(capabilityTargets(row.targets, capability).map((target) => target.id));
  const items: AppScopeItem[] = row.targets.apps.filter((app) => ids.has(app.id))
    // 이전 정보이면 확인 불가다. 오류율이 기준을 넘은 앱은 맨 위로 오지만, 그 말은 바로 아래 오류율 칸이 하므로 상태에는 넣지 않는다.
    .map((app) => ({ app, status: appPanelStatus(withoutErrorRate(row), capability, app, Boolean(stale)), order: STATE_ORDER[appPanelStatus(row, capability, app, Boolean(stale)).tone] }))
    .sort((a, b) => a.order - b.order || a.app.name.localeCompare(b.app.name));
  // 고르지 않았으면 탭을 연 때의 맨 위 앱을 계속 보인다. 갱신으로 순서가 바뀌어도(새 앱, 상태 변화) 보던 앱이 바뀌지 않는다.
  // 주소의 앱이 이 탭에 없으면(옮겼거나 이 데이터를 보내지 않는 앱) 맨 위 앱이다.
  const [firstId] = useState(() => items[0]?.app.id);
  const selected = items.find(({ app }) => app.id === searchParams.get('app')) ?? items.find(({ app }) => app.id === firstId) ?? items[0];
  const range: GlobalTimeRange = parseTimeRange(searchParams.get('range')) ?? '6h';

  // 앱을 바꾸면 앞 앱의 필터와 쪽 번호는 버리고 기간만 남긴다.
  const selectApp = (id: string) => setSearchParams((current) => {
    const next = new URLSearchParams({ app: id });
    if (current.has('range')) next.set('range', parseTimeRange(current.get('range')) ?? '6h');
    return next;
  });
  const setRange = (value: GlobalTimeRange) => setSearchParams((current) => {
    current.set('range', value);
    current.delete('page');
    return current;
  });

  // 대화 상자가 앱을 만들었거나 신호를 더했다. 만들지 않고 닫으면 다시 불러올 것이 없다.
  const issued = useRef(false);
  const openSetup = () => { created.current = false; issued.current = false; setAdding(true); };

  // 서버 데이터를 다시 불러온 뒤에 대화 상자를 닫고 새 앱을 고른다. 먼저 고르면 새 앱이 아직 이 서버의 것으로 보이지 않는다.
  const finishCreate = async (id: string) => {
    if (created.current) return;
    created.current = true;
    await onChanged();
    setAdding(false);
    toast.success(connectDone(capability));
    navigate(`${serverPath(serverId, capability)}?app=${encodeURIComponent(id)}${searchParams.has('range') ? `&range=${range}` : ''}`, { state: { focusPanel: true } });
  };
  const closeSetup = () => {
    if (created.current) return;
    setAdding(false);
    // 만든 뒤 닫기(X)로 닫았으면 새 앱을 불러온다.
    if (issued.current) void onChanged();
  };

  const label = connectAction(capability);
  const connectButton = (variant?: 'secondary', collapseLabel = false) => <AdminOnly><Button variant={variant} collapseLabel={collapseLabel} onClick={openSetup}><Plus />{label}</Button></AdminOnly>;
  // 휴대폰의 앱 범위 줄에서는 연결을 더보기에 둔다. 기간 옆의 `+` 아이콘만으로는 무엇을 더하는지 알 수 없었다(2026-12-18 점검).
  const wide = useBreakpoint('sm');
  const logsRangeInFilters = wide && capability === 'logs';
  const scopeAction = wide ? (logsRangeInFilters ? null : connectButton('secondary', true)) : <OverflowMenu items={[{ label, icon: Plus, onSelect: openSetup }]} />;
  // Docker Collector가 컨테이너의 로그·요청·메트릭을 모으면 그것도 이 탭의 본문이다(ADR 0012). 앱 데이터 아래에 둔다.
  // 탭의 상태·낭독 개수와 같은 판정(dockerCollects)이라, 탭은 수집 중인데 본문은 `연결하세요`인 일이 없다.
  const docker = dockerCollects(row.targets, capability) ? row.targets.docker : undefined;
  const dockerSection = docker && (capability === 'logs'
    ? <DockerLogsSection serverId={serverId} agentId={docker.id} containers={row.targets.containers} refreshKey={refreshToken} />
    : capability === 'api'
      ? <DockerRequestsSection agentId={docker.id} serverId={serverId} containers={row.targets.containers} refreshKey={refreshToken} range={range} />
      : null);

  const content = () => {
    // 이전 목록에 앱이 없어도 다시 불러오지 못했으면 연결되지 않았다고 단정하지 않는다.
    if (unknown || (stale && !selected)) return <LoadErrorBanner inline title={`${connectName(capability)} 연결 정보를 불러오지 못했습니다`} onRetry={onRetry} />;
    if (capability === 'metrics' && (items.length || docker)) {
      return <ServerMetrics serverId={serverId} apps={items.map(item => item.app)} agentId={docker?.id}
        containers={row.targets.containers} refreshKey={refreshToken} range={range}
        bar={(picker) => <ScopeBar compact range={range} onRangeChange={setRange} action={scopeAction}>{picker}</ScopeBar>} />;
    }
    if (!selected) {
      // Docker 요청만 있으면 앱이 있을 때와 같은 범위 줄(대상 · 기간 · 연결)을 차트 위에 둔다. 카드 안에 기간을 두면 탭을 오갈 때 기간·합계·연결 버튼이 자리를 옮겼다.
      if (dockerSection && capability === 'api') {
        return (
          <div className="space-y-heading">
            <ScopeBar range={range} onRangeChange={setRange} action={scopeAction}><span className="text-text">모든 컨테이너</span></ScopeBar>
            {dockerSection}
          </div>
        );
      }
      if (dockerSection) return dockerSection;
      return <ConnectPrompt target={capability} title={copy.connectTitle} description={copy.connectDescription}>{connectButton()}</ConnectPrompt>;
    }
    return (
      <div className="space-y-section">
        <div className={capability === 'logs' ? 'space-y-group' : 'space-y-heading'}>
          <AppScopeBar serverId={serverId} capability={capability} items={items} selected={selected} onSelect={selectApp}
            range={range} onRangeChange={logsRangeInFilters ? undefined : setRange} action={scopeAction} />
          <LogRangeControl.Provider value={logsRangeInFilters ? setRange : null}>
            <AppScopeData key={selected.app.id} app={selected.app} capability={capability} range={range} refreshToken={refreshToken}
              traceId={searchParams.get('traceId') ?? undefined} onChanged={onChanged} monitors={row.targets.monitors} />
          </LogRangeControl.Provider>
        </div>
        {dockerSection}
      </div>
    );
  };

  // 대화 상자는 본문이 바뀌어도 같은 자리에 둔다. 자리가 바뀌면 다시 마운트되어 한 번만 보이는 키가 사라진다.
  return (
    <>
      {content()}
      {!unknown && !(stale && !selected) && capability === 'logs' && (selected ? wide : docker) && <TabAction slot={actionSlot}>{connectButton('secondary')}</TabAction>}
      {adding && <DirectTelemetrySetupDialog signal={SIGNAL[capability]} serverName={row.server.name}
        serverId={serverId} onClose={closeSetup} onIssued={() => { issued.current = true; }}
        onCreated={(service) => void finishCreate(service.id)} />}
    </>
  );
}

/**
 * 범위 줄의 틀: 왼쪽에 대상(선택기·이름)과 그 상태(meta), 오른쪽에 기간과 연결 조작. 로그·API 요청·메트릭 탭이 같이 쓴다.
 * 휴대폰에서는 대상과 기간·조작이 44px 한 줄이고, 상태는 그 아래 줄이다. 대상·상태·기간이 한 줄씩이면 첫 로그가 첫 화면 밖으로 밀렸다(2026-12-18 점검).
 * compact: 상태가 없는 선택기 하나(메트릭)다. 320px에서도 한 줄을 지킨다.
 */
export function ScopeBar({ children, meta, range, onRangeChange, action, compact = false }: {
  children: ReactNode;
  meta?: ReactNode;
  range: GlobalTimeRange;
  /** 없으면 기간을 그리지 않는다(넓은 화면의 로그 탭은 필터 줄에 둔다). */
  onRangeChange?: (range: GlobalTimeRange) => void;
  action: ReactNode;
  compact?: boolean;
}) {
  return (
    <div data-app-scope className={`flex items-center gap-x-3 gap-y-2 ${compact ? 'max-sm:gap-x-2' : 'flex-wrap'}`}>
      {/* 320px처럼 좁아 선택기가 7rem보다 작아지면 기간이 다음 줄로 간다. */}
      <div className={`flex min-w-0 max-w-full items-center type-body max-sm:flex-1 ${compact ? '' : 'max-sm:min-w-28'}`}>{children}</div>
      {meta && <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 type-body max-sm:order-last max-sm:w-full">{meta}</div>}
      {/* 휴대폰의 기간은 칸의 좌우 여백을 줄여 대상 선택기와 한 줄에 들어간다. */}
      <div className="ml-auto flex shrink-0 items-center justify-end gap-2">
        {onRangeChange && <div className="max-sm:[&_button]:px-2.5"><TimeRangePicker value={range} onChange={onRangeChange} /></div>}
        {action}
      </div>
    </div>
  );
}

/**
 * 앱 범위 줄: 앱이 둘 이상이면 앱 선택(하나면 앱 이름), 고른 앱의 수집 상태와 마지막 수신, 오른쪽에 기간과 연결 버튼.
 * 로그·API 요청 탭이 쓴다. 앱 이름(둘 이상이면 `앱 정보`)은 그 앱의 페이지(연결 정보, 알림 규칙, 옮기기)로 간다.
 */
export function AppScopeBar({ serverId, capability, items, selected, onSelect, range, onRangeChange, action }: {
  serverId: string;
  capability: AppCapability;
  items: AppScopeItem[];
  selected: AppScopeItem;
  onSelect: (id: string) => void;
  range: GlobalTimeRange;
  onRangeChange?: (range: GlobalTimeRange) => void;
  action: ReactNode;
}) {
  const { app, status } = selected;
  const page = appPath(serverId, app.id, DEFAULT_APP_TAB[capability]);
  return (
    <ScopeBar range={range} onRangeChange={onRangeChange} action={action} meta={<>
      {/* 수신만 확인한 `수집 중`은 모양 없는 글자다(PanelStatus.receiving). */}
      {status.receiving ? <span className="type-caption text-text">{status.label}</span> : <StatusLight tone={status.tone} label={status.label} />}
      {!status.stale && app.lastSeenAt && <span className="tabular-nums text-text-muted">마지막 수신 {formatDateTime(app.lastSeenAt)}</span>}
      {items.length > 1 && <Link to={page} className="text-text link-underline max-sm:min-h-11 max-sm:content-center">앱 정보</Link>}
    </>}>
      {items.length > 1
        ? (
          <Select aria-label="앱" value={app.id} onChange={(event) => onSelect(event.target.value)} wrapperClassName="w-full sm:w-56" className="font-medium">
            {/* 선택지는 이름만이다. 상태를 붙이면 닫힌 상자가 옆의 상태를 한 번 더 말했다. 문제가 있는 앱은 맨 위라 처음에 보인다. */}
            {items.map((item) => <option key={item.app.id} value={item.app.id}>{item.app.name}</option>)}
          </Select>
        )
        // 긴 이름은 자르지 않고 줄을 바꾼다(앱 표의 이름 열과 같다).
        : <Link to={page} className="min-w-0 wrap-anywhere font-medium text-text link-underline max-sm:min-h-11 max-sm:content-center">{app.name}</Link>}
    </ScopeBar>
  );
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
