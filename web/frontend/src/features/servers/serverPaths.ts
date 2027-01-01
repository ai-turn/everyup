// 서버 화면의 주소는 여기서만 만든다. 컴포넌트마다 문자열을 이어 붙이면 인코딩과 순서가 어긋난다.

export const SERVERS_PATH = '/servers';
/** Docker Collector가 있는 서버만 걸러 본 서버 목록(옛 Docker 환경 목록, ADR 0012). */
export const DOCKER_SERVERS_PATH = `${SERVERS_PATH}?connection=docker`;
/** 서버 추가 패널이 열린 서버 목록(밀기 패널, DESIGN.md §7). */
export const NEW_SERVER_PATH = '/servers/new';
/** 여러 서버를 가로지르는 로그 요약. 사이드바에서는 서버 섹션에 속한다(설계 6.6). */
export const ALL_LOGS_PATH = '/logs';

import { connectName, DATA_ORDER, type ConnectTarget } from '../connections/connectCopy';

/** 서버의 기능 탭. 연결 문구의 대상과 같은 키다(`connectAction`). */
export type ServerCapability = ConnectTarget;

export const SERVER_CAPABILITIES: readonly { key: ServerCapability; label: string }[] =
  DATA_ORDER.map((key) => ({ key, label: key === 'uptime' ? '업타임' : connectName(key) }));

/** 개요의 연결 버튼이 기능 탭으로 옮기면서 넘기는 router state의 키. 탭이 연결(업타임은 추가) 대화 상자를 한 번 연다(`useConnectRequested`). */
export const CONNECT_STATE = 'connect';

// 삭제 뒤 목록으로 돌아갈 때 사용자가 마지막으로 보던 검색어와 필터를 되살린다. 새로고침하면 사라진다.
let serversSearch = '';
export function rememberServersSearch(search: string) { serversSearch = search; }
export function serversListPath(): string { return `${SERVERS_PATH}${serversSearch}`; }

/** 서버 화면(개요, 기능 탭, DB 탭, Docker Collector가 있으면 컨테이너 탭). 앱과 모니터는 자기 페이지가 있다: `appPath`, `monitorPath`. */
export function serverPath(serverId: string, capability?: ServerCapability | 'containers' | 'databases'): string {
  return `${SERVERS_PATH}/${encodeURIComponent(serverId)}${capability ? `/${capability}` : ''}`;
}

/** DB 탭에서 고른 DB 하나. */
export const databasePath = (serverId: string, databaseId: string) => `${serverPath(serverId, 'databases')}?db=${encodeURIComponent(databaseId)}`;

/** 그 서버만 거른 버전 목록. */
export const versionsPath = (serverId: string) => `/versions?server=${encodeURIComponent(serverId)}`;

/** 직접 연결한 앱 페이지의 탭(DESIGN.md §4.7 대상 상세). 키는 Docker 서비스 상세(`?tab=`)와 같다. */
export type AppTab = 'logs' | 'requests' | 'traces' | 'metrics';

/** 앱 하나의 페이지. 탭을 주지 않으면 앱이 받는 데이터로 고른다(로그 > 메트릭 > API 요청). */
export function appPath(serverId: string, appId: string, tab?: AppTab): string {
  return `${SERVERS_PATH}/${encodeURIComponent(serverId)}/apps/${encodeURIComponent(appId)}${tab ? `?tab=${tab}` : ''}`;
}

/**
 * 옛 앱 주소(`/servers/:s/{logs,api,metrics}/:app`, `/logs/:id` 등)를 앱 페이지 주소로 바꾼다. 쿼리(traceId, range, 필터)는 그대로
 * 넘긴다. 옛 API 요청 탭의 `tab=traces`(요청/트레이스 보기)는 트레이스 탭이 된다.
 */
export function legacyAppPath(serverId: string, appId: string, kind: 'logs' | 'api' | 'metrics', search: string): string {
  const params = new URLSearchParams(search);
  const tab: AppTab = kind === 'api' ? (params.get('tab') === 'traces' ? 'traces' : 'requests') : kind;
  const next = new URLSearchParams({ tab });
  params.forEach((value, key) => { if (key !== 'tab') next.append(key, value); });
  return `${appPath(serverId, appId)}?${next}`;
}

/** 옛 Docker 환경 주소(`/agents/:id/:tab`)의 서버 주소. 서버 탭과 같은 키(인프라, 로그, API 요청, 메트릭)는 그 탭, 그 밖은 개요다(ADR 0012). */
export function legacyAgentPath(agentId: string, tab?: string): string {
  return serverPath(agentId, tab === 'infrastructure' || tab === 'logs' || tab === 'api' || tab === 'metrics' ? tab : undefined);
}

/** 업타임 모니터 하나의 페이지(대상 상세, 2026-11-21). 옛 주소 `/servers/:s/uptime/:id`는 여기로 넘어간다. */
export function monitorPath(serverId: string, monitorId: string): string {
  return `${SERVERS_PATH}/${encodeURIComponent(serverId)}/monitors/${encodeURIComponent(monitorId)}`;
}

/** 옛 주소에서 바꾼 주소에 원래 쿼리와 해시를 붙인다. 쿼리를 이미 옮겨 담은 주소(`legacyAppPath`)에는 쿼리를 다시 붙이지 않는다. */
export function withLegacyLocation(path: string, search: string, hash: string): string {
  return `${path}${path.includes('?') ? '' : search}${hash}`;
}

/** 서버 탭 아래의 옛 대상 주소(`/servers/:s/infrastructure/:id`). 대상 페이지가 없는 기능이라 그 탭으로 간다. */
export function legacyServerTabPath(serverId: string, capability: string): string {
  return `${SERVERS_PATH}/${encodeURIComponent(serverId)}/${encodeURIComponent(capability)}`;
}

/** 옛 Docker 환경 목록(`/environments`, `/agents`). Docker Collector가 있는 서버만 거른 서버 목록이고, 검색어 같은 쿼리는 남긴다. */
export function legacyEnvironmentsPath(search: string): string {
  const params = new URLSearchParams(search);
  params.set('connection', 'docker');
  return `${SERVERS_PATH}?${params}`;
}

/**
 * 옛 Docker 서비스 상세(`/services/:agentId/:key`)의 컨테이너 페이지. 키는 주소의 원래 조각을 그대로 옮긴다: 라우터 파라미터는
 * 인코딩된 `/`(`%2F`)를 풀어 키를 바꾸므로 pathname의 마지막 조각을 쓴다.
 */
export function legacyContainerPath(agentId: string, pathname: string): string {
  const rawKey = pathname.replace(/\/$/, '').split('/').pop() ?? '';
  return `${SERVERS_PATH}/${encodeURIComponent(agentId)}/containers/${rawKey}`;
}

/** 옛 기능별 메뉴의 대상 주소(`/uptime/:id` 등)를 조회한 대상의 서버로 옮긴 주소. 인프라 리소스는 서버마다 하나라 탭 주소가 곧 그 리소스다. */
export function legacyTargetPath(kind: ServerCapability, id: string, serverId: string, search: string): string {
  if (kind === 'infrastructure') return serverPath(serverId, kind);
  return kind === 'uptime' ? monitorPath(serverId, id) : legacyAppPath(serverId, id, kind, search);
}
