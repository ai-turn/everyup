import { tabIssue } from '../../features/servers/tabIssue';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ButtonLink, EmptyState, LoadErrorBanner, Tabs, tabId, tabPanelId, type TabItem } from '../../components/common';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { DatabasesTab } from '../../features/databases/DatabasesTab';
import { DockerContainersPanel } from '../../features/docker/DockerContainersPanel';
import { useDockerActions } from '../../features/docker/useDockerActions';
import { MonitoringSetupPanel } from '../../features/services/components/MonitoringSetupPanel';
import { ServerAppTab } from '../../features/servers/components/ServerAppTab';
import { MergeServerDialog } from '../../features/servers/components/MergeServerDialog';
import { useMergedServerRedirect } from '../../features/servers/useMergedServerRedirect';
import { AppConnectDialog } from '../../features/telemetry/components/AppConnectDialog';
import { AddServiceModal } from '../../features/services/components/AddServiceModal';
import { ServerHeader } from '../../features/servers/components/ServerHeader';
import { ServerInfrastructureTab } from '../../features/servers/components/ServerInfrastructureTab';
import { ServerOverviewTab } from '../../features/servers/components/ServerOverviewTab';
import { ServerUptimeTab } from '../../features/servers/components/ServerUptimeTab';
import { DeleteServerDialog, ServerSettingsDialog } from '../../features/servers/components/ServerSettingsDialog';
import { SERVER_CAPABILITIES, SERVERS_PATH, appPath, serverPath, serversListPath, type ServerCapability } from '../../features/servers/serverPaths';
import { capabilityLabel, capabilityTargets, capabilityUnverified, dockerCollects, type ServerCapabilityTabProps, type ServerRow } from '../../features/servers/serverStatus';
import { alertRange } from '../../features/incidents/incidentRange';
import { environmentState } from '../../features/services/environmentState';
import { setupGuide } from '../../features/services/setupGuide';
import { useSetupStatus } from '../../features/services/useSetupStatus';
import type { CollectorSetupStatus } from '../../services/api/agents';
import { partialFailureMessage, useServers } from '../../features/servers/useServers';
import { tabSearch, type ServerTab, type TabSearches } from '../../features/servers/tabSearch';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useRangeRefresh } from '../../hooks/useTimeRange';
import { useSpinAction } from '../../hooks/useSpinAction';
import { RefreshCwOff, SearchX } from 'lucide-react';
import { DetailSkeleton } from '../../components/skeleton';

// 컨테이너 탭은 Docker Collector가 있는 서버에만 있다(ADR 0012).
const ID_PREFIX = 'server';

/** 직접 연결(앱, OpenTelemetry Collector)로도 받는 기능. Docker 설정 가이드가 이미 받는 것을 더하라고 하지 않는다. */
const DIRECT_CAPABILITIES = ['logs', 'infrastructure', 'api', 'metrics'] as const;
const TARGET_NOUN: Record<ServerCapability, string> = { uptime: '모니터', infrastructure: '인프라', logs: '앱', api: '앱', metrics: '앱' };

/**
 * 기능 탭의 낭독 개수(`, 앱 2개`). Docker Collector가 그 기능을 모으면 컨테이너도 센다: 수집 중인 로그 탭이 `앱 0개`로 읽히지 않게.
 * 직접 연결한 앱이 없으면 앱 개수는 빼고, 컨테이너 목록을 불러오지 못했으면 컨테이너 개수는 뺀다.
 */
function capabilityCount(row: ServerRow, key: ServerCapability): string {
  const targets = capabilityTargets(row.targets, key).length;
  const docker = key !== 'uptime' && key !== 'infrastructure' && dockerCollects(row.targets, key);
  const parts = [
    ...(targets > 0 || !docker ? [`${TARGET_NOUN[key]} ${targets}개`] : []),
    ...(docker && !row.containersUnknown ? [`컨테이너 ${row.targets.containers.length}개`] : []),
  ];
  return parts.length ? `, ${parts.join(', ')}` : '';
}

/** 목록마다 그 실패를 탭 안에서 말하는 탭. 지금 탭이 실패를 자기 자리에서 다시 시도하게 하면 페이지 배너를 겹쳐 두지 않는다. */
const FAILURE_TABS: Record<string, ServerTab[]> = { 업타임: ['uptime'], 인프라: ['infrastructure'], 앱: ['logs', 'api', 'metrics'], 컨테이너: ['containers'], DB: ['databases'] };

export function ServerDetailPage() {
  const { serverId = '', capability: rawCapability } = useParams<{ serverId: string; capability?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const capability = SERVER_CAPABILITIES.find(({ key }) => key === rawCapability)?.key;
  const containersTab = rawCapability === 'containers';
  const databasesTab = rawCapability === 'databases';
  const invalidCapability = rawCapability !== undefined && capability === undefined && !containersTab && !databasesTab;
  const active: ServerTab = containersTab ? 'containers' : databasesTab ? 'databases' : capability ?? 'overview';

  useEffect(() => {
    if (invalidCapability) navigate(serverPath(serverId), { replace: true });
  }, [invalidCapability, serverId, navigate]);

  // Docker Collector 전체에 건 API 요청 규칙의 알림은 옛 주소를 거치지 않고 이 탭으로 바로 온다.
  const linked = alertRange(location.search);
  useEffect(() => {
    if (linked !== location.search) navigate(`${location.pathname}${linked}${location.hash}`, { replace: true });
  }, [linked, location, navigate]);

  // 키를 빠르게 연달아 누르면 다음 키가 새 주소로 다시 그려지기 전에 온다. 아직 그려지지 않은 키보드 이동을 기억한다.
  const pendingKeyboard = useRef<string | null>(null);
  // 탭마다 떠날 때의 주소 쿼리. 같은 이름(`q`, `page`, `status`)이 탭마다 다른 뜻이라 합치지 않고 따로 둔다.
  const searches = useRef<TabSearches>({});
  useEffect(() => { searches.current = {}; }, [serverId]);
  useEffect(() => { pendingKeyboard.current = null; }, [location]);

  const { rows, error, failed, updatedAt, reload, poll, refresh: joinRefresh, busy, loaded, loading, forgetTarget } = useServers({ includeDocker: true });
  const row = rows.find((candidate) => candidate.server.id === serverId);
  // 설정 가이드가 끝났는지(단계를 접었는지). 끝나기 전에는 개요 맨 위, 끝나면 개요 블록 뒤다(소유자 결정 4).
  // 설정 상태는 여기서 조회해 가이드에 넘긴다: 자리를 정하는 값을 가이드가 효과로 알려 오면 한 번 그린 뒤 자리가 바뀌었다.
  const setupAgent = active === 'overview' ? row?.targets.docker : undefined;
  const setup = useSetupStatus<CollectorSetupStatus>(setupAgent ? `/agents/${setupAgent.id}/setup-status` : null);
  // 아직 모르면 undefined다. 자리를 모르는 채 맨 위에 그리면 끝난 가이드가 개요를 밀어 내렸다가 아래로 내려갔다. 설치 전이면 묻지 않아도 끝나지 않았다.
  // 조회에 실패해도 자리는 옮기지 않는다: 실패는 가이드 안에서 말한다.
  const guideSettled = !setupAgent ? undefined
    : setup.data || environmentState(setupAgent) === 'install' ? setupGuide(setupAgent, setup.data).settled
      : setup.error ? true : undefined;
  // Docker Collector가 없는 서버의 컨테이너 주소는 개요로 보낸다.
  const noContainers = containersTab && Boolean(row) && row?.containers === null;
  useEffect(() => {
    if (noContainers) navigate(serverPath(serverId), { replace: true });
  }, [noContainers, serverId, navigate]);
  const dockerActions = useDockerActions(row?.targets.docker, {
    onChanged: () => void reload(),
    // 다른 대상이 없으면 서버도 사라진다. 남는 서버면 그 화면에 머문다.
    onDeactivated: () => { void reload(); if (row && !row.targets.monitors.length && !row.targets.apps.length) navigate(serversListPath(), { replace: true }); },
  });

  // 자동 갱신은 서버 수준에 하나다. 끄면 열린 패널의 주기적 갱신도 멈춘다(autoRefresh를 탭에 넘긴다).
  // 옛 업타임 목록처럼 화면 상태라 새로고침하면 다시 켜진다.
  // 개요, 컨테이너, 업타임 탭은 지난 시간을 고른 채 옮겨 와도 지금을 보인다. 컨테이너 탭의 CPU와 메모리만 그 시간의 값이고 그 까닭을 스스로 말한다.
  const { past, autoRefresh, statusRefresh, setAutoRefresh } = useRangeRefresh(active !== 'overview' && active !== 'containers' && active !== 'uptime');
  // 자동 갱신마다 개요와 컨테이너 탭의 부가 정보(장애 이력, 이벤트, 90일 기록, 최근 오류 로그)도 다시 불러온다.
  // 기능 탭은 자기 주기로 갱신하므로(autoRefresh) 이 값을 받지 않는다.
  const [pollCount, setPollCount] = useState(0);
  // 지난 시간을 보는 동안에도 머리말과 탭의 상태는 지금의 것이라 계속 갱신한다. 그 시간의 그래프와 목록은 다시 부르지 않는다.
  useAutoRefresh(() => { poll(); if (!past) setPollCount((n) => n + 1); }, 30_000, statusRefresh);
  // 다시 켜면 서버 데이터와 함께 열린 패널의 데이터도 바로 다시 불러온다(옛 패널의 스위치와 같다).
  const changeAutoRefresh = (enabled: boolean) => {
    setAutoRefresh(enabled);
    if (enabled) { poll(); setRefreshToken((token) => token + 1); }
  };
  // 머리말의 새로고침은 하나다. 서버 데이터와 함께 열린 패널의 데이터도 다시 불러온다.
  const [refreshToken, setRefreshToken] = useState(0);
  // 진행 중인 다시 불러오기가 있으면 새로 보내지 않고 합류한다. 직접 누른 것이라 회전은 바로 보인다.
  const { spinning, trigger: handleRefresh } = useSpinAction(() => {
    void joinRefresh(); setRefreshToken((token) => token + 1);
  });

  // 개요의 같은 호스트 제안(`합치기`)은 이 서버로 와서 그 서버를 고른 합치기 창을 연다(state.mergeFrom).
  // 창이 닫힐 때 state를 지운다(새로고침 때 다시 열리지 않게). 창은 서버 행을 불러온 뒤에 열리므로 그 전에 지우면 첫 선택이 사라진다.
  const mergeFrom = (location.state as { mergeFrom?: string } | null)?.mergeFrom;
  const closeMerge = () => {
    setDialog(null);
    if (mergeFrom) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  };
  const [dialog, setDialog] = useState<'settings' | 'merge' | 'delete' | null>(mergeFrom ? 'merge' : null);
  // 앱 연결 창은 서버 화면에 하나다. 탭 안에 두면 앱이 생겨 본문이 바뀔 때 다시 마운트되어 한 번만 보이는 키가 사라진다.
  const [connectingApp, setConnectingApp] = useState(false);
  // Docker Collector 설치(ADR 0012): 개요의 `연결할 수 있는 기능`에서 연다. 새 서버는 서버 추가 패널 안에서 설치한다.
  const [installingDocker, setInstallingDocker] = useState(false);
  const closeInstall = () => setInstallingDocker(false);
  // OpenTelemetry Collector를 인프라 출처로 남기고 합쳤으면, Docker Collector의 수집에서 인프라를 뺀 것을 서버에 적용하는
  // 명령을 연다. 합친 Docker Collector는 다시 불러온 뒤에야 이 행에 붙으므로 그때 연다.
  // 그리기와 무관한 표시라 ref다. dockerActions는 그릴 때마다 새로 만들어지므로 다시 불러온 뒤의 그리기에서 이 효과가 돈다.
  const pendingApply = useRef(false);
  const mergedDocker = Boolean(row?.targets.docker);
  useEffect(() => {
    if (pendingApply.current && mergedDocker) { pendingApply.current = false; dockerActions.openApply(); }
  }, [mergedDocker, dockerActions]);
  // 합쳐서 사라진 Docker 서버의 주소는 합친 서버로 간다.
  useMergedServerRedirect(serverId, loaded && !row && !error);
  // 서버를 만든 뒤에 이 화면으로 오면 포커스를 탭 패널로 옮긴다.
  const panelRef = useRef<HTMLDivElement>(null);
  const found = Boolean(row);
  const focusPanel = (location.state as { focusPanel?: boolean } | null)?.focusPanel === true;
  useEffect(() => {
    if (focusPanel && found) panelRef.current?.focus();
  }, [location.key, focusPanel, found]);
  // 대화 상자가 닫힌 뒤 포커스가 body로 떨어지지 않게 탭 패널로 옮긴다.
  // 같은 커밋에서 대화 상자의 정리(트리거로 포커스 복귀)가 먼저 돌고 이 효과가 뒤에 돈다.
  const [focusRequest, setFocusRequest] = useState(0);
  // 탭 줄 오른쪽의 "현재 탭의 조작 자리". 탭이 자기 추가 버튼을 이 요소로 포털한다.
  // 콜백 ref의 setState는 커밋 중에 동기로 다시 그려지므로 첫 화면에서 버튼이 깜빡이지 않는다.
  const [actionSlot, setActionSlot] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (focusRequest > 0) panelRef.current?.focus();
  }, [focusRequest]);

  // 대상(앱, 모니터)은 자기 페이지가 있다(DESIGN.md §4.7 대상 상세). 서버 화면의 크럼은 서버까지다.
  useBreadcrumb(row ? [{ label: row.server.name, to: serverPath(row.server.id) }] : []);

  if (!row) {
    if (!loaded && !error) {
      return <DetailSkeleton label="서버 정보를 불러오는 중…" />;
    }
    // 서버 목록을 불러오지 못한 동안에는 이전 행에 없다고 해서 없는 서버라고 단정하지 않는다.
    if (error) {
      // 화면 전체가 이 안내라 제목이 h1이다.
      return <EmptyState icon={RefreshCwOff} title="서버를 불러오지 못했습니다" description={error} action={{ label: '다시 시도', onClick: reload }} headingLevel="h1" />;
    }
    return (
      // 화면 전체가 이 안내라 제목이 h1이다.
      <EmptyState icon={SearchX} title="서버를 찾을 수 없습니다" description="삭제되었거나 주소가 잘못되었습니다." headingLevel="h1">
        <ButtonLink to={SERVERS_PATH}>서버 목록 보기</ButtonLink>
      </EmptyState>
    );
  }

  const containersTone = row.containers;
  // Docker Collector 설치 전에는 그것이 모을 탭(컨테이너, 로그 등)도 `설치 대기`다. 인프라·API 요청에만 `연결 전`이 붙고 나머지는 아무 표시가 없었다.
  const dockerInstalling = Boolean(row.targets.docker && environmentState(row.targets.docker) === 'install');
  const awaitsDocker = (key: ServerCapability) => dockerInstalling && key !== 'uptime' && dockerCollects(row.targets, key) && capabilityTargets(row.targets, key).length === 0;
  const databaseTab: TabItem<ServerTab> = row.databases !== null
    ? { key: 'databases', label: 'DB', srDetail: `, ${row.targets.databases.length}개`, ...tabIssue(row.databases) }
    : row.databasesUnknown ? { key: 'databases', label: 'DB', caption: '확인 불가' } : { key: 'databases', label: 'DB', muted: true, caption: '연결 전' };
  const tabs: TabItem<ServerTab>[] = [
    { key: 'overview', label: '개요' },
    ...(containersTone === null ? [] : dockerInstalling ? [{ key: 'containers' as const, label: '컨테이너', muted: true, caption: '설치 대기' }] : row.containersUnknown ? [{ key: 'containers' as const, label: '컨테이너', caption: '확인 불가' }] : [{
      key: 'containers' as const, label: '컨테이너', srDetail: `, ${row.targets.containers.length}개`,
      ...tabIssue(containersTone),
    }]),
    ...SERVER_CAPABILITIES.flatMap(({ key, label }): TabItem<ServerTab>[] => {
      const state = row.capabilities[key];
      // DB는 API 요청 바로 다음이다: 느린 요청의 이유를 먼저 찾는 곳이다.
      const after = key === 'api' ? [databaseTab] : [];
      // 모르는 기능은 연결 전이 아니다: 흐리게 두지 않고 상태 점도 붙이지 않는다.
      if (capabilityUnverified(row, key)) return [{ key, label, caption: '확인 불가' }, ...after];
      if (state === null) return [{ key, label, muted: true, caption: '연결 전' }, ...after];
      if (awaitsDocker(key)) return [{ key, label, muted: true, caption: '설치 대기' }, ...after];
      return [{
        key, label,
        srDetail: capabilityCount(row, key),
        ...tabIssue(state, capabilityLabel(row, key, state)),
      }, ...after];
    }),
  ];

  // 이전 목록으로 그린 기능은 stale이다. unknown은 이전 목록도 없을 때뿐이다.
  const tabProps = (key: ServerCapability): ServerCapabilityTabProps => ({
    row, onChanged: reload, onRetry: () => void reload(), refreshToken, actionSlot, autoRefresh, forgetTarget,
    unknown: capabilityUnverified(row, key) && !row.staleCapabilities.includes(key), stale: Boolean(error) || row.staleCapabilities.includes(key),
  });

  // 앱·컨테이너 데이터 탭은 컨테이너 목록만 실패하면 마지막으로 불러온 목록으로 그린다. 이전 목록도 없으면 탭 안에서 말한다.
  const dataTab = active === 'logs' || active === 'api' || active === 'metrics';
  const failures = failed.map((item) => item.label === '컨테이너' && dataTab && row.knownContainers.length > 0 ? { ...item, stale: true } : item);
  const toldInTab = ({ label, stale }: (typeof failed)[number]) => !stale && (FAILURE_TABS[label]?.includes(active)
    || (label === 'Docker Collector' && (active === 'containers' || (dataTab && capabilityUnverified(row, active))))
    || (label === '컨테이너' && row.targets.docker && dataTab && dockerCollects(row.targets, active)
      && (active === 'logs' || (active === 'metrics' && capabilityTargets(row.targets, active).length === 0))));

  // 탭을 바꾸면 주소가 바뀌어 뒤로 가기로 돌아올 수 있다. 선택된 탭을 다시 누르면 그 탭의 첫 화면이다.
  // 화살표 키로 연달아 옮기면 기록 하나를 덮어써서, 뒤로 가기 한 번이면 키보드 탐색을 시작한 탭으로 돌아간다.
  const open = (tab: ServerTab, source?: 'keyboard') => {
    const path = tab === 'overview' ? serverPath(row.server.id) : serverPath(row.server.id, tab);
    // 다른 탭으로 가면 그 탭에서 보던 조건(앱, 검색, 레벨, 쪽)을 되살린다. 선택된 탭을 다시 누르면 조건 없는 첫 화면이다.
    if (tab !== active) searches.current[active] = location.search;
    const search = tab === active ? '' : tabSearch(tab, active, location.search, searches.current);
    const next = search ? `${path}?${search}` : path;
    // 쿼리가 있거나 대상 화면이면 같은 탭을 눌러도 쿼리 없는 첫 화면으로 간다(설계 6.4절).
    if (next === (pendingKeyboard.current ?? `${location.pathname}${location.search}`)) return;
    const keyboard = source === 'keyboard';
    const previousKeyboard = pendingKeyboard.current !== null || (location.state as { tabKeys?: boolean } | null)?.tabKeys === true;
    pendingKeyboard.current = keyboard ? next : null;
    navigate(next, { replace: keyboard && previousKeyboard, state: keyboard ? { tabKeys: true } : null });
  };

  return (
    // 머리말 → 탭 → 패널은 페이지 블록 24px(page-stack), 알림 배너 → 탭은 16px이다.
    <div className="page-stack">
      <ServerHeader row={row} onRefresh={handleRefresh} refreshing={spinning || busy} onSettings={() => setDialog('settings')}
        updatedAt={updatedAt} refreshFailed={Boolean(error) || failed.length > 0} past={past} autoRefresh={autoRefresh} onAutoRefreshChange={changeAutoRefresh}
        docker={row.targets.docker ? { primary: dockerActions.primary, menuItems: dockerActions.menuItems } : undefined} />
      <div className="space-y-heading">
      {error && <LoadErrorBanner title="서버 정보를 새로 불러오지 못했습니다" message={`이전에 불러온 정보입니다. ${error}`} onRetry={reload} retrying={loading} />}
      {!error && failed.length > 0 && !failures.every(toldInTab) && (
        <LoadErrorBanner role="status" title="일부 정보를 불러오지 못했습니다" message={partialFailureMessage(failures)} onRetry={reload} retrying={loading} />
      )}
      {/* 탭 줄이 넘쳐 가로로 스크롤하는 좁은 화면에서는 조작 자리가 탭 줄 아래 한 줄로 내려간다(모바일은 폭 전체, 목록 복귀
          링크가 왼쪽 끝, 조작이 오른쪽 끝). 비어 있으면 높이가 없다. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 max-w-full">
          <Tabs items={tabs} active={active} onChange={open} ariaLabel="서버 기능" idPrefix={ID_PREFIX} />
        </div>
        <div ref={setActionSlot} role="group" aria-label={`${tabs.find((tab) => tab.key === active)?.label ?? ''} 탭 조작`} className="ml-auto flex flex-wrap items-center justify-end gap-2 empty:hidden max-sm:w-full" />
      </div>
      </div>
      <div ref={panelRef} tabIndex={-1} role="tabpanel" id={tabPanelId(ID_PREFIX, active)} aria-labelledby={tabId(ID_PREFIX, active)}>
        {active === 'overview'
          // Docker 설정 가이드는 서버 전체의 일이다. 끝나기 전에는 개요 맨 위, 끝나면 개요 블록 뒤로 내려가 한 줄로 접힌다(소유자 결정 4).
          ? <ServerOverviewTab row={row} onConnectApp={() => setConnectingApp(true)} refreshToken={refreshToken + pollCount} onRetry={() => void reload()} onInstallDocker={row.targets.docker || row.dockerUnknown ? undefined : () => setInstallingDocker(true)}
              setupSettled={guideSettled}
              setupGuide={(actions) => row.targets.docker && <MonitoringSetupPanel overviewActions={actions} agent={row.targets.docker} services={row.targets.containers} setupStatus={setup.data} setupStatusError={setup.error}
                onInstall={dockerActions.openInstall} onInstrument={dockerActions.openInstrumentation} onAddCapability={dockerActions.addCapability}
                collectedElsewhere={DIRECT_CAPABILITIES.filter((key) => capabilityTargets(row.targets, key).length > 0)} />} />
          : active === 'containers' ? (row.targets.docker ? <DockerContainersPanel serverId={row.server.id} agentId={row.targets.docker.id} containers={row.targets.containers}
              issues={row.issues.filter((issue) => issue.kind === 'container' && issue.state === 'error')} failed={row.containersUnknown}
              installing={environmentState(row.targets.docker) === 'install'} onRetry={() => void reload()} refreshToken={refreshToken + pollCount} /> : <LoadErrorBanner inline title="컨테이너를 불러오지 못했습니다" onRetry={() => void reload()} retrying={loading} />)
          : active === 'databases' ? <DatabasesTab row={row} refreshKey={refreshToken + pollCount} onRetry={() => void reload()} onChanged={reload} onDeleted={(id) => { forgetTarget('databases', id); void reload(); }} />
          : active === 'uptime' ? <ServerUptimeTab {...tabProps(active)} />
            : active === 'infrastructure' ? <ServerInfrastructureTab {...tabProps(active)} onUseDockerHost={() => dockerActions.addCapability('infrastructure')} />
              // 로그·API 요청·메트릭 탭이 같은 컴포넌트라, 탭을 바꿀 때 이전 탭의 상태(대화 상자 등)가 남지 않게 새로 그린다.
              : <ServerAppTab key={active} capability={active} onConnectApp={() => setConnectingApp(true)} {...tabProps(active)} />}
      </div>
      {/* 대화 상자를 겹쳐 열지 않는다. 설정에서 합치기나 삭제를 고르면 설정을 닫고 그 대화 상자를 연다. */}
      {dockerActions.dialogs}
      {connectingApp && <AppConnectDialog serverId={serverId} serverName={row.server.name} apps={row.targets.apps}
        onOpenInstrumentation={row.targets.docker && (() => { setConnectingApp(false); dockerActions.openInstrumentation(); })}
        onReload={() => void reload()} onClose={() => setConnectingApp(false)}
        // 앱 페이지는 새로 열리면서 앱과 데이터를 다시 불러온다.
        onOpenApp={(id) => navigate(appPath(serverId, id))} />}
      {/* 설치 중에 Docker Collector가 생겨도 창은 설치 확인까지 남는다. */}
      {installingDocker && <AddServiceModal server={{ id: row.server.id, name: row.server.name }} onClose={closeInstall} onCreated={() => void reload()} />}
      {dialog === 'settings' && (
        <ServerSettingsDialog row={row} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }}
          onMerge={() => setDialog('merge')} onDelete={() => setDialog('delete')} />
      )}
      {dialog === 'merge' && (
        <MergeServerDialog row={row} rows={rows} initialSelected={mergeFrom ? [mergeFrom] : []} onClose={closeMerge} onReload={() => void reload()}
          onMerged={(infrastructure) => { closeMerge(); setFocusRequest((n) => n + 1); if (infrastructure === 'otel') pendingApply.current = true; void reload(); }} />
      )}
      {dialog === 'delete' && (
        <DeleteServerDialog row={row} onClose={() => setDialog(null)} onFailed={reload}
          onDeleted={() => { setDialog(null); navigate(serversListPath(), { replace: true }); }} />
      )}
    </div>
  );
}
