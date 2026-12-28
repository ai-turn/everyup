import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ButtonLink, EmptyState } from '../../components/common';
import { legacyDestination, type LegacyLookups } from '../../features/servers/legacyDestination';
import {
  legacyAgentPath, legacyAppPath, legacyContainerPath, legacyEnvironmentsPath, legacyServerTabPath, monitorPath, serverPath, SERVERS_PATH,
  withLegacyLocation, type ServerCapability,
} from '../../features/servers/serverPaths';
import { alertRange } from '../../features/incidents/incidentRange';
import { api } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { CircleAlert, LoaderCircle, SearchX } from 'lucide-react';

// 옛 주소가 가리킨 대상의 종류(목적어).
const TARGET: Record<ServerCapability, string> = { uptime: '업타임 모니터를', infrastructure: '인프라를', logs: '앱을', api: '앱을', metrics: '앱을' };

const LOOKUPS: LegacyLookups = {
  target: (kind, id) => kind === 'uptime' ? api.getUptimeMonitor(id)
    : kind === 'infrastructure' ? api.getInfrastructureResource(id)
      : api.getObservedService(id),
  dockerEnvironmentIds: async () => ((await api.getAgents()) ?? []).map((agent) => agent.id),
};

/**
 * 옛 기능별 메뉴의 대상 주소(/uptime/:id, /logs/:id 등). 대상을 조회해 서버를 알아낸 뒤 그 서버 화면으로 바꾼다.
 * 이미 보낸 알림, 북마크, 장애 이력의 targetPath가 여기로 온다. 쿼리와 해시는 그대로 넘긴다(설계 6.2).
 * Docker 환경의 인프라 리소스는 그 서버의 인프라 탭으로 보낸다.
 */
export function LegacyTargetRedirect({ kind }: { kind: ServerCapability }) {
  const { id = '' } = useParams<{ id: string }>();
  const { search: linked, hash } = useLocation();
  const search = alertRange(linked);
  const navigate = useNavigate();
  const [result, setResult] = useState<'missing' | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    legacyDestination(kind, id, search, LOOKUPS).then((path) => {
      if (!alive) return;
      if (!path) { setResult('missing'); return; }
      navigate(withLegacyLocation(path, search, hash), { replace: true });
    }, (cause: unknown) => {
      if (alive) setResult(cause instanceof ApiError && cause.status === 404 ? 'missing' : { error: getErrorMessage(cause) });
    });
    return () => { alive = false; };
  }, [kind, id, search, hash, navigate, attempt]);

  if (result === 'missing') {
    return (
      // 알림 링크로 왔다면 대상은 없어도 장애는 개요에 있을 수 있다.
      <EmptyState icon={SearchX} title={`${TARGET[kind]} 찾을 수 없습니다`} description="삭제되었거나 주소가 잘못되었습니다. 서버 목록에서 찾아보세요." headingLevel="h1">
        <div className="flex flex-wrap justify-center gap-2">
          <ButtonLink to={SERVERS_PATH}>서버 목록 보기</ButtonLink>
          <ButtonLink variant="secondary" to="/#attention">진행 중 장애 보기</ButtonLink>
        </div>
      </EmptyState>
    );
  }
  if (result) {
    return (
      <EmptyState icon={CircleAlert} title={`${TARGET[kind]} 불러오지 못했습니다`} description={result.error} headingLevel="h1"
        action={{ label: '다시 시도', onClick: () => { setResult(null); setAttempt((value) => value + 1); } }} />
    );
  }
  return (
    <div role="status" className="flex h-64 items-center justify-center gap-3 text-text-muted">
      <LoaderCircle size={20} className="animate-spin" />이동하는 중…
    </div>
  );
}

/**
 * 서버 탭 안의 옛 앱 주소(`/servers/:s/{logs,api,metrics}/:app`, 2026-11-21 이전). 앱은 이제 자기 페이지가 있다(DESIGN.md §4.7).
 * 쿼리(traceId, range, 필터)와 해시, 화면 state(목록으로 돌아갈 주소)를 그대로 넘긴다.
 */
export function LegacyServerAppRedirect({ kind }: { kind: 'logs' | 'api' | 'metrics' }) {
  const { serverId = '', appId = '' } = useParams<{ serverId: string; appId: string }>();
  const { search, hash, state } = useLocation();
  return <Navigate to={`${legacyAppPath(serverId, appId, kind, search)}${hash}`} replace state={state} />;
}

/** 서버 탭 안의 옛 모니터 주소(`/servers/:s/uptime/:id`, 2026-11-21 이전). 모니터는 이제 자기 페이지가 있다. 쿼리·해시·state를 넘긴다. */
export function LegacyServerMonitorRedirect() {
  const { serverId = '', monitorId = '' } = useParams<{ serverId: string; monitorId: string }>();
  const { search, hash, state } = useLocation();
  return <Navigate to={`${monitorPath(serverId, monitorId)}${search}${hash}`} replace state={state} />;
}

/** 서버 탭 아래의 다른 대상 주소(옛 `/servers/:s/infrastructure/:id`). 대상 페이지가 없는 기능이라 그 탭으로 보낸다. 쿼리·해시를 넘긴다. */
export function LegacyServerTabRedirect() {
  const { serverId = '', capability = '' } = useParams<{ serverId: string; capability: string }>();
  const { search, hash } = useLocation();
  return <Navigate to={`${legacyServerTabPath(serverId, capability)}${search}${hash}`} replace />;
}

/**
 * 옛 Docker 환경 주소(`/agents/:agentId`, `/agents/:agentId/:tab`). Docker 환경은 같은 ID의 서버다(ADR 0012, migrateV59).
 * 탭 키(인프라, 로그, API 요청)는 서버 탭과 같고, 그 밖의 탭은 서버 개요로 간다. 쿼리·해시·state를 넘긴다.
 */
export function LegacyEnvironmentRedirect() {
  const { agentId = '', tab } = useParams<{ agentId: string; tab?: string }>();
  const { search, hash, state } = useLocation();
  return <Navigate to={`${legacyAgentPath(agentId, tab)}${search}${hash}`} replace state={state} />;
}

/**
 * 옛 Docker 환경 목록(`/environments`, `/agents`). Docker 환경은 서버 목록에 있고, Docker Collector가 있는 서버만 걸러 보인다
 * (`?connection=docker`). 쿼리(검색어, 상태)와 해시를 넘긴다.
 */
export function LegacyEnvironmentsRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`${legacyEnvironmentsPath(search)}${hash}`} replace />;
}

/**
 * 옛 Docker 서비스 상세(`/services/:agentId/:key`). 컨테이너 페이지는 서버 아래다(ADR 0012). Docker 서버의 ID는 Docker Collector의
 * ID와 같다(migrateV59). 키는 주소의 원래 조각을 그대로 옮긴다: 라우터 파라미터는 인코딩된 `/`(`%2F`)를 풀어 키를 바꾼다.
 * 쿼리(`?tab=`, `?range=` 등)·해시·state를 넘긴다.
 */
export function LegacyContainerRedirect() {
  const { agentId = '' } = useParams<{ agentId: string }>();
  const { pathname, search, hash, state } = useLocation();
  return <Navigate to={`${legacyContainerPath(agentId, pathname)}${alertRange(search)}${hash}`} replace state={state} />;
}

/**
 * 옛 그룹 화면(`/projects`, `/projects/:id`, 그 아래 주소). 그룹은 없어졌다(ADR 0013). 모두 서버 목록으로 가고, 쿼리(검색어, 상태)와 해시는 넘긴다.
 * 더 옛날의 `/projects/:agentId`는 Docker 환경 상세였고 Docker 환경은 같은 ID의 서버다(ADR 0012). 그런 서버가 있으면 그 서버로 간다.
 */
export function LegacyGroupRedirect() {
  const { '*': rest = '' } = useParams();
  const { search, hash } = useLocation();
  const navigate = useNavigate();
  const id = rest.split('/')[0];

  useEffect(() => {
    let alive = true;
    const lookup = id ? api.getServer(id).then(() => true, () => false) : Promise.resolve(false);
    void lookup.then((isServer) => {
      if (alive) navigate(`${isServer ? serverPath(id) : SERVERS_PATH}${search}${hash}`, { replace: true });
    });
    return () => { alive = false; };
  }, [id, search, hash, navigate]);

  return (
    <div role="status" className="flex h-64 items-center justify-center gap-3 text-text-muted">
      <LoaderCircle size={20} className="animate-spin" />이동하는 중…
    </div>
  );
}
