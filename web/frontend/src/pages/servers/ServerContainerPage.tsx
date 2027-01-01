import { useState, useCallback, useEffect, useRef } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { ButtonLink, EmptyState, LoadErrorBanner } from '../../components/common';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useRangeRefresh } from '../../hooks/useTimeRange';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { api, type AgentServiceFlat, type ConnectedAgent, type InfrastructureResource } from '../../services/api';
import { ContainerDetailView } from '../../features/docker/ContainerDetailView';
import { containerUsesRange } from '../../features/docker/dockerPaths';
import type { DetailTab } from '../../features/docker/ContainerTabs';
import { listBack } from '../../features/targets/listBack';
import { ALL_LOGS_PATH, serverPath } from '../../features/servers/serverPaths';
import { useMergedServerRedirect } from '../../features/servers/useMergedServerRedirect';
import { getErrorMessage } from '../../utils/errors';
import { RefreshCwOff, SearchX } from 'lucide-react';
import { DetailSkeleton } from '../../components/skeleton';

function serviceKeyFromPath(pathname: string): string | null {
  // Read the raw segment once: router params normalize encoded slashes, which
  // would change an opaque key containing the literal text "%2F".
  const rawKey = pathname.replace(/\/$/, '').split('/').pop() ?? '';
  try { return decodeURIComponent(rawKey); } catch { return null; }
}

interface Found {
  host?: InfrastructureResource;
  service: AgentServiceFlat;
  agent: ConnectedAgent;
  /** 서버 이름. 서버를 불러오지 못하면 Docker Collector 이름이다(만들 때 같은 이름이다). */
  serverName: string;
}

/**
 * 컨테이너(Docker Collector가 발견한 Docker 서비스) 하나의 페이지(`/servers/:serverId/containers/:key`, DESIGN.md §4.7 대상 상세).
 * Docker 환경은 서버다(ADR 0012). 서버의 Docker Collector를 찾고, 그 Collector의 컨테이너를 키로 찾는다.
 */
export function ServerContainerPage() {
  const { serverId = '' } = useParams<{ serverId: string }>();
  const { pathname } = useLocation();
  const serviceKey = serviceKeyFromPath(pathname);
  return <ContainerDetail key={`${serverId}/${serviceKey}`} serverId={serverId} serviceKey={serviceKey} />;
}

function ContainerDetail({ serverId, serviceKey }: { serverId: string; serviceKey: string | null }) {
  const [searchParams, setSearchParams] = useLiveSearchParams();
  const location = useLocation();
  // 서버 상세와 같다: 화살표 키로 연달아 옮기면 기록 하나를 덮어써서, 뒤로 가기 한 번이면 키보드 탐색을 시작한 탭으로 돌아간다.
  // 키를 빠르게 연달아 누르면 다음 키가 새 주소로 다시 그려지기 전에 오므로 아직 그려지지 않은 키보드 이동을 기억한다.
  const pendingKeyboard = useRef(false);
  useEffect(() => { pendingKeyboard.current = false; }, [location]);
  // 컨테이너 탭, 로그 탭, 전체 로그의 목록에서 열었으면 복귀 링크가 그 목록이다. 탭을 바꾸면 state가 사라지므로 처음 것을 기억한다.
  const [back] = useState(() => listBack(location.state, [
    { path: serverPath(serverId, 'containers'), label: '컨테이너 목록' },
    { path: serverPath(serverId, 'logs'), label: '컨테이너 목록' },
    { path: ALL_LOGS_PATH, label: '전체 로그' },
  ]));

  const [found, setFound] = useState<Found | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const pending = useRef<Promise<void> | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const selectedTab = searchParams.get('tab');
  const tab: DetailTab = selectedTab === 'logs' || selectedTab === 'requests' || selectedTab === 'traces' || selectedTab === 'metrics' || selectedTab === 'infra'
    ? selectedTab
    : 'uptime';
  const { past, autoRefresh, setAutoRefresh } = useRangeRefresh(containerUsesRange(tab, found?.service));

  const fetchService = useCallback(() => {
    if (pending.current) return pending.current;
    setRefreshing(true);
    const request = (async () => {
    try {
      if (serviceKey === null) { setFound(null); return; }
      // 서버 이름은 크럼에만 쓴다. 서버를 불러오지 못해도 컨테이너는 보인다.
      const [all, agents, server, hosts] = await Promise.all([api.getAllAgentServicesFlat(), api.getAgents(), api.getServer(serverId).catch(() => null), api.getInfrastructureResources().catch(() => [])]);
      // 이 서버의 Docker Collector. 합쳐서 사라진 Docker 서버의 주소는 아래 useMergedServerRedirect가 합친 서버로 옮긴다.
      const agent = agents.find((candidate) => candidate.serverId === serverId);
      const service = agent && all.find((s) => s.agentId === agent.id && s.key === serviceKey);
      setFound(agent && service ? { agent, service, host: hosts?.find(host => host.id === agent.id && host.adapter === 'everyup-agent'), serverName: server?.name ?? agent.name } : null);
      setLoadError(null);
      setUpdatedAt(new Date());
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    })().finally(() => { pending.current = null; });
    pending.current = request;
    return request;
  }, [serverId, serviceKey]);

  useEffect(() => { fetchService(); }, [fetchService]);

  const handleRefresh = useCallback(() => {
    fetchService();
    setRefreshKey((prev) => prev + 1);
  }, [fetchService]);

  const { refresh } = useAutoRefresh(handleRefresh, 30_000, autoRefresh);
  useMergedServerRedirect(serverId, !loading && !found && !loadError);

  // 불러오는 중·실패·없음은 서버 화면(ServerDetailPage)과 같은 모양이다: 자리 표시, 다시 시도, 목록으로 가는 안내. 화면 전체가 안내라 제목은 h1이다.
  if (loading) {
    return <DetailSkeleton label="컨테이너 정보를 불러오는 중…" connection="inline" />;
  }

  if (loadError && !found) {
    return <EmptyState icon={RefreshCwOff} title="컨테이너를 불러오지 못했습니다" description={loadError} action={{ label: '다시 시도', onClick: () => void fetchService() }} headingLevel="h1" />;
  }

  if (!found) {
    return (
      <EmptyState icon={SearchX} title="컨테이너를 찾을 수 없습니다" description="삭제되었거나 주소가 잘못되었습니다." headingLevel="h1">
        <ButtonLink to={serverPath(serverId)}>서버 보기</ButtonLink>
      </EmptyState>
    );
  }

  return (
    <>
    {/* 간격은 본문의 page-stack이 준다. */}
    {loadError && <LoadErrorBanner role="status" title="컨테이너 정보를 새로 불러오지 못했습니다" message={`이전에 불러온 정보입니다. ${loadError}`} onRetry={handleRefresh} retrying={refreshing} />}
    <ContainerDetailView
      host={found.host}
      service={found.service}
      agent={found.agent}
      serverId={serverId}
      serverName={found.serverName}
      back={back}
      serviceKey={serviceKey!}
      refreshKey={refreshKey}
      onRefresh={refresh}
      refreshing={refreshing}
      updatedAt={updatedAt}
      refreshFailed={Boolean(loadError)}
      past={past}
      autoRefresh={autoRefresh}
      onAutoRefreshChange={setAutoRefresh}
      tab={tab}
      traceId={searchParams.get('traceId') ?? undefined}
      onTabChange={(nextTab, source) => {
        const keyboard = source === 'keyboard';
        const previousKeyboard = pendingKeyboard.current || (location.state as { tabKeys?: boolean } | null)?.tabKeys === true;
        pendingKeyboard.current = keyboard;
        setSearchParams((next) => {
          if (nextTab === 'uptime') next.delete('tab');
          else next.set('tab', nextTab);
          return next;
        }, { replace: keyboard && previousKeyboard, state: keyboard ? { tabKeys: true } : null });
      }}
    />
    </>
  );
}
