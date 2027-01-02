import { COLLECTION_STATUS_LABEL } from '../../components/common/collectionStatus';
import type { StatusTone } from '../../components/common/statusTone';
import type { AgentServiceFlat, ApiRequestCount, ConnectedAgent, DatabaseStatus, InfrastructureResource, LogServiceSummary, ObservedService, ObservedServiceMetricName, Server, UptimeMonitor } from '../../services/api';
import { formatDateTime, formatDuration } from '../../utils/incidentFormat';
import { isCollectorFresh } from '../../utils/operationalStatus';
import { ATTENTION_ERROR_RATE, errorRateText, judgeRecent } from '../api-requests/requestInsights';
import { infraCollection, peakSeries, peakUsage, WARNING_PCT } from '../infrastructure/usage';
import { metricTitle } from '../metrics/metricPresentation';
import { environmentState } from '../services/environmentState';
import { containerPath } from '../docker/dockerPaths';
import { containerOutage } from '../docker/containerValues';
import { databaseState } from '../databases/databaseValues';
import { uptimeState, UPTIME_STATE_LIGHT } from '../uptime/uptimeState';
import { SERVERS_PATH, SERVER_CAPABILITIES, appPath, databasePath, monitorPath, serverPath, type ServerCapability } from './serverPaths';
import type { ForgetTarget } from './useServers';

// 서버 목록, 서버 개요, 개요 화면이 같은 판정을 쓴다. 따로 계산하면 목록은 "정상"인데 개요는 "장애"인 대상이 생긴다.

/** 문제가 먼저: 장애, 확인 필요, 대기, 정상. */
export const STATE_ORDER: Record<StatusTone, number> = { error: 0, warn: 1, idle: 2, healthy: 3 };
export const STATE_LABEL: Record<StatusTone, string> = { error: '장애', warn: '확인 필요', idle: '대기', healthy: '정상' };

/** 상태 칩의 순서(볼 것이 먼저). 목록 화면이 같은 칩을 쓴다(DESIGN.md §4.1 FilterChips). */
export const STATE_FILTERS: StatusTone[] = ['error', 'warn', 'idle', 'healthy'];
export const parseStateFilter = (value: string | null) => STATE_FILTERS.find((state) => state === value) ?? null;
/** 보이는 항목들의 상태로 칩을 만든다. 0건이면 FilterChips가 같은 모양을 흐리게 그린다(§5.4). */
export const stateChipOptions = (states: StatusTone[]) => STATE_FILTERS.map((state) => ({
  value: state, label: STATE_LABEL[state], count: states.filter((candidate) => candidate === state).length, tone: state,
}));

/** 상태를 합칠 때의 심각도. 정렬 순서와 달리 정상이 대기보다 앞선다: 정상 9개와 일시정지 1개는 정상이다. */
const SEVERITY: Record<StatusTone, number> = { error: 0, warn: 1, healthy: 2, idle: 3 };

const APP_CAPABILITY_LABEL: Record<StatusTone, string> = { error: '장애', warn: '수신 대기', idle: '연결 중지됨', healthy: '수집 중' };

/** 기능별 상태 문구. 로그, API 요청, 메트릭의 건강한 상태는 수신 여부일 뿐이라 "정상"이라고 쓰지 않는다. */
export function capabilityStateLabel(capability: ServerCapability, state: StatusTone): string {
  return capability === 'uptime' || capability === 'infrastructure' ? STATE_LABEL[state] : APP_CAPABILITY_LABEL[state];
}

export interface TargetState {
  state: StatusTone;
  detail: string;
  /** 사용률 때문에 확인 필요일 때 그 기준(%). 화면이 "기준 70%"처럼 함께 적는다(`withThreshold`). */
  threshold?: number;
}

/** 원인과 기준을 한 형식으로 잇는다: `메모리 72.8%(기준 70%)`(DESIGN.md §4.2). 서버 머리말·개요·인프라 탭이 같은 문장을 쓴다. */
export const withThreshold = (detail: string, threshold?: number) => (threshold === undefined ? detail : `${detail}(기준 ${threshold}%)`);

// 업타임 화면과 같은 판정과 문구를 쓴다. 일시정지한 모니터는 마지막 상태와 관계없이 대기다.
export function monitorState(monitor: UptimeMonitor): TargetState {
  const [state, detail] = UPTIME_STATE_LIGHT[uptimeState(monitor)];
  return { state, detail };
}

// 앱은 lastSeenAt이 오래돼도 정상으로 둔다. 로그·트레이스는 사건이 있을 때만 오므로 조용한 것이 장애가 아니다.
export function appState(service: ObservedService): TargetState {
  if (!service.isActive) return { state: 'idle', detail: '연결 중지됨' };
  if (!service.lastSeenAt) return { state: 'warn', detail: '수신 대기' };
  return { state: 'healthy', detail: `마지막 수신 ${formatDateTime(service.lastSeenAt)}` };
}

const USAGE = [['cpuUsage', 'CPU'], ['memoryUsage', '메모리'], ['diskUsage', '디스크']] as const;

// 사용률만으로는 장애가 되지 않는다. 인프라 화면이 주의로 칠하는 선(WARNING_PCT)부터 확인 필요다.
export function infrastructureState(resource: InfrastructureResource): TargetState {
  if (!resource.isActive) return { state: 'idle', detail: '연결 중지됨' };
  // 설치 전인 Docker Collector의 호스트. 이상이 아니라 아직 시작하지 않은 것이라 Collector와 같이 대기다(environmentState).
  if (resource.adapter === 'everyup-agent' && !resource.lastSeenAt) return { state: 'idle', detail: '설치 대기' };
  if (!isCollectorFresh(resource.lastSeenAt)) return { state: 'warn', detail: resource.lastSeenAt ? '인프라 수신 끊김' : '인프라 수신 대기' };
  const peak = peakUsage(resource);
  if (peak >= WARNING_PCT) {
    const label = USAGE.find(([key]) => resource[key] === peak)?.[1] ?? '사용률';
    return { state: 'warn', detail: `${label} ${peak.toFixed(1)}%`, threshold: WARNING_PCT };
  }
  return { state: 'healthy', detail: '데이터 유입 중' };
}

/** 기준을 넘은 사용률이 상태의 원인이면 그 차트의 시리즈. 인프라 탭의 원인 글자가 그 차트로 가는 링크가 된다. */
export const causeSeries = (resource: InfrastructureResource, status: PanelStatus): string | undefined =>
  !status.stale && status.detail && infrastructureState(resource).threshold !== undefined ? peakSeries(resource) : undefined;

export interface ServerTargets {
  monitors: UptimeMonitor[]; apps: ObservedService[]; infrastructure?: InfrastructureResource;
  /** 이 서버의 Docker Collector(ADR 0012: Docker 환경은 서버다). 서버 목록이 Docker 서버를 함께 불러올 때만 있다(`useServers({ includeDocker })`). */
  docker?: ConnectedAgent;
  /** Docker Collector가 발견한 컨테이너(Docker 서비스). Docker Collector가 없으면 비어 있다. */
  containers: AgentServiceFlat[];
  /** 이 서버에 등록한 DB. 주소가 다른 서버인 DB도 값을 보내는 서버에 속한다. */
  databases: DatabaseStatus[];
}

/** 문제가 있는 대상 하나. 서버 목록의 원인 문구와 같은 판정과 문구다. */
export interface TargetIssue {
  kind: 'monitor' | 'infrastructure' | 'app' | 'container' | 'docker' | 'database';
  id: string;
  name: string;
  state: 'error' | 'warn';
  /** 대상 이름을 뺀 원인("응답 없음", "CPU 88.0%", "수신 대기"). 지속 시간은 `elapsed`에 따로 둔다. */
  detail: string;
  /** 진행 중 장애의 지속 시간("3분"). 개요 표는 경과 열이 따로 말하므로 원인에 붙이지 않는다. */
  elapsed?: string;
  /** 서버 목록의 원인 문구. 모니터와 앱은 이름을 앞에 붙인다. */
  text: string;
  to: string;
  /** 모니터는 마지막 체크, 인프라는 마지막 수신, 앱은 마지막 수신이나 연결한 때 */
  observedAt?: string;
  /** 사용률이나 API 오류율 때문에 확인 필요일 때 그 기준(%) */
  threshold?: number;
}

/**
 * 개요의 `진행 중 장애`가 가는 곳. 하나면 그 장애 화면(장애 기록이 없는 컨테이너는 그 페이지), 한 서버에 모여 있으면 그 서버의 개요,
 * 여러 서버면 장애만 거른 서버 목록이다. 없으면 undefined.
 */
export function outagesPath(rows: ServerRow[], episodes: { targetPath: string; id?: number }[]): string | undefined {
  const down = rows.flatMap((row) => row.issues.filter((issue) => issue.state === 'error').map((issue) => ({ issue, serverId: row.server.id })));
  if (down.length === 0) return undefined;
  if (down.length === 1) {
    const id = episodes.find((episode) => episode.targetPath === down[0].issue.to)?.id;
    return id === undefined ? down[0].issue.to : `/incidents/${id}`;
  }
  return down.every(({ serverId }) => serverId === down[0].serverId) ? serverPath(down[0].serverId) : `${SERVERS_PATH}?status=error`;
}

/** 대상의 장애가 보이는 서버 탭. */
const ISSUE_TAB: Partial<Record<TargetIssue['kind'], 'uptime' | 'infrastructure' | 'containers'>> = { monitor: 'uptime', infrastructure: 'infrastructure', container: 'containers' };
/**
 * 서버 머리말의 `원인 보기`가 가는 곳. 장애가 하나면 그 대상의 페이지, 여럿이면 서버 개요의 장애 안내다.
 * 장애가 아니거나 지금 화면이 원인을 이미 보이면(개요, 원인이 모두 있는 탭) undefined.
 */
export function causePath(row: ServerRow, pathname: string): string | undefined {
  const overview = serverPath(row.server.id);
  const down = row.issues.filter((issue) => issue.state === 'error');
  if (row.state !== 'error' || pathname === overview) return undefined;
  const here = down.length > 0 && down.every((issue) => {
    const tab = ISSUE_TAB[issue.kind];
    return tab !== undefined && pathname === serverPath(row.server.id, tab);
  });
  return here ? undefined : down.length === 1 ? down[0].to : overview;
}

export interface ServerRow {
  server: Server;
  targets: ServerTargets;
  state: StatusTone;
  /** 지금 불러온 대상 가운데 장애·확인 필요인 것(같은 상태 안에서 원인 우선순위 순). 개요의 "현재 확인 필요"가 쓴다. */
  issues: TargetIssue[];
  /** 서버 상태의 원인과 그 대상의 주소. 정상이면 없고, 대상이 없으면 주소가 없다. */
  cause?: { text: string; to?: string; /** 원인이 컨테이너면 그 이름. 문장 안의 이름을 그리는 데 쓴다. */ container?: string };
  /** 기능별 상태. 연결된 대상이 없으면 null. Docker Collector가 수집하는 로그·API 요청·인프라도 그 기능에 연결된 것이다. */
  capabilities: Record<ServerCapability, StatusTone | null>;
  /** 컨테이너 탭의 상태. Docker Collector가 없으면 null(탭이 없다). */
  containers: StatusTone | null;
  /** DB 탭의 상태. 등록한 DB가 없으면 null이다. */
  databases: StatusTone | null;
  /** DB 목록을 한 번도 불러오지 못해 있는지 모른다. */
  databasesUnknown: boolean;
  /** 컨테이너 목록을 불러오지 못했다. 컨테이너 0개나 `발견한 컨테이너 없음`이 아니라 확인 불가다(§2.8). */
  containersUnknown: boolean;
  /** 마지막으로 불러온 컨테이너 목록. 지금 목록을 불러오지 못했을 때 로그·요청·메트릭이 어느 컨테이너의 것인지 말하는 데만 쓰고, 상태 판정에는 쓰지 않는다. */
  knownContainers: AgentServiceFlat[];
  /** Docker Collector 목록을 불러오지 못해 이 서버에 있는지 모른다. `연결 전`이나 설치 안내를 보이지 않는다. */
  dockerUnknown: boolean;
  /** 확인하지 못한 대상이 있다. 사이드바의 서버 수가 마지막으로 확인한 상태를 쓴다(countServerStates). */
  unverified: boolean;
  cpu?: number; memory?: number; disk?: number;
  /** 소속 모니터들의 90일 업타임 가운데 가장 낮은 값. 대표 업타임이다(2026-12-19 오너 결정, DESIGN.md §4.7). */
  uptime?: number;
  /** 소속 모니터들의 24시간 업타임 가운데 가장 낮은 값(보조, 24시간 띠와 같은 기준이다, `worstBuckets`) */
  uptime24h?: number;
  /** 앱과 Docker Collector 컨테이너의 24시간 오류 로그 합계. 모든 서버의 합이 개요의 `오류 로그`, `전체 로그`의 합과 같다. */
  errorLogs?: number;
  /** 값이 없는 까닭이 수집하지 않아서가 아니라 조회에 실패해서인 수치 */
  unavailable: ServerMetric[];
  /** 대상 목록을 불러오지 못해 연결 여부를 모르는 기능. "연결 전"이 아니라 확인 불가다. */
  unknownCapabilities: ServerCapability[];
  /**
   * 다시 불러오지 못해 대상 목록이 이전에 불러온 것인 기능. 목록과 개수는 남지만 상태 판정에서는 unknownCapabilities와 같다
   * (서버 상태, 원인, 기능별 상태, 수치에 쓰지 않는다). 서버 목록 자체를 불러오지 못한 경우는 여기에 들어가지 않는다.
   */
  staleCapabilities: ServerCapability[];
  /** 임계값을 넘은 메트릭이 있는 앱의 ID(지금 불러온 앱 가운데 연결이 켜진 것). 메트릭 기능에서 확인 필요다. */
  breachedApps: string[];
  /** 최근 10분의 API 오류율이 기준을 넘은 앱의 ID(연결이 켜진 것). API 요청 기능에서 확인 필요다. */
  apiErrorApps: string[];
  /** 최근 10분에 요청을 받은 컨테이너의 키, 나쁜 것부터(기준 초과, 그다음 오류율). 개요의 API 카드가 앱과 견준다. */
  apiContainers: string[];
  /** 앱이나 컨테이너가 기준을 넘은 기능. 그 탭의 확인 필요가 `수신 대기`가 아니라 넘은 까닭을 말한다. */
  breachedCapabilities: ('api' | 'metrics')[];
}

/** API 요청과 메트릭의 확인 필요는 두 가지 까닭이 있다. 기준을 넘은 것이 데이터 대기보다 먼저 보인다. */
export const BREACHED_LABEL = { api: '오류율 기준 초과', metrics: '기준 초과' } as const;

/** API 오류율을 뺀 판정에 쓰는 행. 오류율을 바로 옆에서 따로 말하는 자리(앱 머리말, 앱 범위 줄, 트레이스 탭)가 쓴다. */
export const withoutErrorRate = (row: ServerRow): ServerRow => ({ ...row, apiErrorApps: [] });

/** 최근 10분의 API 오류율이 기준을 넘었으면 원인 문구. 기준은 개요의 API 카드와 같은 `judgeRecent` 하나다. */
function errorRateDetail(requests: ApiRequestCount | undefined): string | undefined {
  if (!requests || !judgeRecent({ ...requests, p95: null }, { errorRate: null, p95: null }).attention) return undefined;
  return `API 오류율 ${errorRateText(requests.errorCount, requests.count)}`;
}

/**
 * 앱의 기능별 상태와 문구. API 요청은 최근 10분의 오류율이, 메트릭은 메트릭이 기준을 넘으면 확인 필요다.
 * 로그는 수신 여부만 본다.
 */
export function appCapabilityState(row: ServerRow, capability: 'logs' | 'api' | 'metrics', app: ObservedService): { state: StatusTone; label: string } {
  if (capability === 'api' && row.apiErrorApps.includes(app.id)) return { state: 'warn', label: BREACHED_LABEL.api };
  if (capability === 'metrics' && row.breachedApps.includes(app.id)) return { state: 'warn', label: BREACHED_LABEL.metrics };
  const { state } = appState(app);
  return { state, label: capabilityStateLabel(capability, state) };
}

/** 패널의 상태 줄. 탭이 탭의 점과 같은 판정으로 정해서 넘긴다. */
export interface PanelStatus {
  tone: StatusTone;
  label: string;
  /** 상태 뒤의 원인(인프라의 사용률과 기준, 수집 상태) */
  detail?: string;
  /** 대상이 이전에 불러온 정보다. 상태는 확인 불가이고 마지막 수집 시각도 지금의 값처럼 보이지 않는다. */
  stale: boolean;
  /**
   * 앱이 데이터를 받고 있다는 것(`수집 중`)뿐이다. 수신 여부는 건강이 아니라 정상 모양(초록 동그라미)을 싣지 않는다: 오류율 41%인 앱이
   * `● 수집 중`으로 정상처럼 읽혔다(2026-12-20). 앱의 건강은 최근 10분 요청(`RecentRequestLine`)이 말한다.
   */
  receiving?: true;
}

const UNVERIFIED: PanelStatus = { tone: 'idle', label: '확인 불가', stale: true };

export function appPanelStatus(row: ServerRow, capability: 'logs' | 'api' | 'metrics', app: ObservedService, stale: boolean): PanelStatus {
  if (stale) return UNVERIFIED;
  const { state, label } = appCapabilityState(row, capability, app);
  return { tone: state, label, stale: false, ...(state === 'healthy' ? { receiving: true as const } : {}) };
}

export function infrastructurePanelStatus(resource: InfrastructureResource, stale: boolean): PanelStatus {
  if (stale) return UNVERIFIED;
  const { state, detail, threshold } = infrastructureState(resource);
  // 사용률이면 그 값과 기준, 수집 문제면 목록과 같은 수집 상태 문구(수신 대기, 수신 끊김). "확인 필요 수신 끊김"처럼 되풀이하지 않는다.
  const reason = state === 'healthy' ? undefined
    : threshold !== undefined ? withThreshold(detail, threshold)
      : state === 'warn' ? COLLECTION_STATUS_LABEL[infraCollection(resource)] : detail;
  return { tone: state, label: STATE_LABEL[state], detail: reason, stale: false };
}

const DOCKER_SILENT = 'Docker Collector 수신 끊김';

/**
 * 기능 전체의 상태 문구(탭의 상태 점, 개요의 기능 행). 기준을 넘은 앱이나 컨테이너가 있으면 그 까닭을 쓴다.
 * Docker Collector가 모으는 기능이 그 보고가 끊겨 확인 필요이면 `수신 대기`가 아니라 끊긴 까닭을 쓴다.
 */
export function capabilityLabel(row: ServerRow, capability: ServerCapability, state: StatusTone): string {
  if (state !== 'warn' || capability === 'uptime' || capability === 'infrastructure') return capabilityStateLabel(capability, state);
  if (capability !== 'logs' && row.breachedCapabilities.includes(capability)) return BREACHED_LABEL[capability];
  const { docker } = row.targets;
  if (docker && dockerCollects(row.targets, capability) && environmentState(docker) === 'delayed') return DOCKER_SILENT;
  return capabilityStateLabel(capability, state);
}

export type ServerMetric = 'cpu' | 'memory' | 'disk' | 'uptime' | 'errorLogs';

/** 여러 대상의 상태를 하나로 합친다(장애 > 확인 필요 > 정상 > 대기). 대상이 없으면 null. */
export const worst = (states: StatusTone[]): StatusTone | null =>
  states.reduce<StatusTone | null>((current, state) => current === null || SEVERITY[state] < SEVERITY[current] ? state : current, null);

export const hasTargets = (targets: ServerTargets) =>
  targets.monitors.length > 0 || targets.apps.length > 0 || targets.databases.length > 0 || Boolean(targets.infrastructure) || Boolean(targets.docker);

/**
 * Docker Collector가 이 기능을 모은다(프로필이 비어 있으면 모든 기능을 모은다, 설정 가이드와 같은 판정). 탭의 상태와 낭독 개수,
 * 개요의 `연결할 수 있는 기능`, 기능 탭의 본문이 모두 이 판정 하나를 쓴다.
 */
export const dockerCollects = (targets: Pick<ServerTargets, 'docker'>, capability: 'logs' | 'api' | 'infrastructure' | 'metrics') =>
  Boolean(targets.docker && (!targets.docker.profile?.capabilities.length || targets.docker.profile.capabilities.includes(capability)));

// 이름으로 본 호스트: 대소문자와 앞뒤 공백, 이름 충돌로 붙은 ` (2)` 같은 접미사(migrateV59)를 무시한다.
const hostKey = (name: string) => name.trim().toLowerCase().replace(/\s*\(\d+\)$/, '');
/** 두 이름이 같은 호스트의 이름으로 보이는가(` (2)` 같은 접미사를 무시한다). */
export const sameHostName = (a: string, b: string) => hostKey(a) === hostKey(b);

/**
 * 같은 호스트로 보이는 서버 쌍: Docker Collector가 있는 서버와, 이름이 같은 직접 연결 서버(ADR 0012의 같은 호스트 합치기).
 * 이름은 같은 호스트일 수 있다는 단서일 뿐이라 합치지 않고 제안만 한다. 대상(직접 연결 서버)이 남고 Docker 서버가 합쳐진다.
 */
export function sameHostPairs(rows: ServerRow[]): { docker: ServerRow; direct: ServerRow }[] {
  const direct = rows.filter((row) => !row.targets.docker);
  return rows.filter((row) => row.targets.docker).flatMap((docker) => direct
    .filter((other) => hostKey(other.server.name) === hostKey(docker.server.name))
    .map((other) => ({ docker, direct: other })));
}

export interface TargetCounts { monitors: number; apps: number; infrastructure: number; databases: number }

export const countTargets = (targets: ServerTargets): TargetCounts =>
  ({ monitors: targets.monitors.length, apps: targets.apps.length, infrastructure: targets.infrastructure ? 1 : 0, databases: targets.databases.length });

/** 종류별 개수를 문구로. 0개인 종류는 뺀다. */
export const targetCountLabels = (counts: TargetCounts): string[] =>
  ([['업타임 모니터', counts.monitors], ['앱', counts.apps], ['인프라', counts.infrastructure], ['DB', counts.databases]] as const)
    .filter(([, count]) => count > 0).map(([label, count]) => `${label} ${count}개`);

// 앱 페이지의 첫 탭은 API 요청 > 로그 > 메트릭 순서로 고른다(증상 먼저, DESIGN.md §4.7).
export const appCapability = (app: ObservedService): 'logs' | 'api' | 'metrics' =>
  app.signals.includes('traces') ? 'api' : app.signals.includes('logs') ? 'logs' : app.signals.includes('metrics') ? 'metrics' : 'api';

const SIGNAL_OF: Record<'logs' | 'api' | 'metrics', ObservedService['signals'][number]> = { logs: 'logs', api: 'traces', metrics: 'metrics' };

/** 기능에 연결된 대상. 앱은 그 기능의 신호를 가진 것만. */
export function capabilityTargets(targets: ServerTargets, capability: ServerCapability): { id: string; name: string }[] {
  if (capability === 'uptime') return targets.monitors;
  if (capability === 'infrastructure') return targets.infrastructure ? [targets.infrastructure] : [];
  return targets.apps.filter((app) => app.signals.includes(SIGNAL_OF[capability]));
}

/** 서버 상세의 기능 탭이 받는 props. */
export interface ServerCapabilityTabProps {
  row: ServerRow;
  /** 대상이 추가·삭제·이동된 뒤 서버 데이터를 다시 불러온다. 다시 불러온 결과가 반영되면 끝난다. */
  onChanged: () => Promise<void>;
  /** 이 기능의 대상 목록을 불러오지 못했고 이전 목록도 없다. 연결 안내 대신 불러오지 못했다는 안내를 보여 준다. */
  unknown?: boolean;
  /** 서버 목록이나 이 기능의 대상 목록을 다시 불러오지 못해 row의 대상이 이전 정보다. 대상이 없다고 단정하지 않는다. */
  stale?: boolean;
  onRetry?: () => void;
  /** 머리말의 새로고침을 누를 때마다 1 오른다(자동 갱신은 올리지 않는다). 패널이 자기 데이터도 다시 불러온다. */
  refreshToken: number;
  /** 머리말의 `자동 갱신(30초마다)` 스위치. 패널이 자기 데이터를 주기적으로 갱신하면 이 값을 따른다. */
  autoRefresh: boolean;
  /** 삭제·연결 해제한 대상을 서버 데이터의 이전 목록에 반영한다(useServers.forgetTarget). */
  forgetTarget?: ForgetTarget;
}

export function buildServerRows(input: {
  servers: Server[];
  monitors: UptimeMonitor[] | null;        // null은 조회 실패
  apps: ObservedService[] | null;
  infrastructure: InfrastructureResource[] | null;
  /** null은 조회 실패, 없으면 이 화면이 쓰지 않는 값이다. */
  databases?: DatabaseStatus[] | null;
  /** Docker 환경 목록. 서버에는 serverId가 같은 것이 붙는다. 없으면 이 화면이 Docker 서버를 쓰지 않는다. */
  agents?: ConnectedAgent[] | null;
  /** Docker 서비스(컨테이너) 목록. null은 조회 실패: 컨테이너 상태를 판정하지 않는다. */
  services?: AgentServiceFlat[] | null;
  /** 마지막으로 불러온 컨테이너 목록(ServerRow.knownContainers). */
  lastServices?: AgentServiceFlat[] | null;
  /** null은 조회 실패, 없으면 이 화면이 쓰지 않는 값이다(errorLogs를 만들지 않고 불러오지 못한 것으로도 보지 않는다). */
  logSummaries?: LogServiceSummary[] | null;
  /** 모든 앱의 메트릭 목록(기준 초과 판정용). null은 조회 실패: 수신 여부만으로 판정한다. */
  metricCatalog?: ObservedServiceMetricName[] | null;
  /** 앱과 컨테이너의 최근 10분 요청 수와 오류 수(API 오류율 판정용). null은 조회 실패: 오류율을 빼고 판정한다. */
  requestCounts?: ApiRequestCount[] | null;
  /** 다시 불러오다 실패해서 이전에 성공한 목록을 준 종류 */
  stale?: { monitors?: boolean; apps?: boolean; infrastructure?: boolean; databases?: boolean };
}): ServerRow[] {
  // 지금 불러온 목록이 있는 종류. 이전 목록은 대상을 보여 주는 데만 쓰고 상태를 정하는 데는 쓰지 않는다.
  const known = {
    monitors: Boolean(input.monitors) && !input.stale?.monitors,
    apps: Boolean(input.apps) && !input.stale?.apps,
    infrastructure: Boolean(input.infrastructure) && !input.stale?.infrastructure,
  };
  // 앱마다 임계값을 넘은 메트릭. 옛 메트릭 목록과 같이 연결을 끈 앱은 판정하지 않는다.
  const breaches = new Map<string, ObservedServiceMetricName[]>();
  // Docker 컨테이너의 메트릭은 `Collector/컨테이너 키`로 모은다. 앱과 같이 그 컨테이너를 확인 필요로, 서버의 메트릭 탭을 ▲로 만든다.
  const containerBreaches = new Map<string, ObservedServiceMetricName[]>();
  for (const metric of input.metricCatalog ?? []) {
    if (!metric.breached) continue;
    const target = metric.agentId ? containerBreaches : breaches;
    const key = metric.agentId ? `${metric.agentId}/${metric.serviceKey}` : metric.serviceId;
    target.set(key, [...(target.get(key) ?? []), metric]);
  }
  const breachedDetail = (breached: ObservedServiceMetricName[]) =>
    // 첫 메트릭 이름과 까닭(기준 초과), 나머지 개수: `CPU 사용률 기준 초과 외 2개`.
    `${metricTitle(breached[0])} ${BREACHED_LABEL.metrics}${breached.length > 1 ? ` 외 ${breached.length - 1}개` : ''}`;
  const breachedOf = (app: ObservedService) => (app.isActive && app.signals.includes('metrics') ? breaches.get(app.id) ?? [] : []);
  const requestCounts = new Map((input.requestCounts ?? []).map((one) => [one.serviceId ?? `${one.agentId}/${one.serviceKey ?? ''}`, one]));
  return input.servers.map((server): ServerRow => {
    const monitors = input.monitors?.filter((monitor) => monitor.serverId === server.id) ?? [];
    const apps = input.apps?.filter((app) => app.serverId === server.id) ?? [];
    // Docker Collector의 호스트도 서버 ID를 가진다(ADR 0012). Docker 서버를 불러오지 않는 화면에서는 그 서버가 없어 붙지 않는다.
    const infrastructure = input.infrastructure?.find((resource) => resource.serverId === server.id);
    const docker = input.agents?.find((agent) => agent.serverId === server.id);
    // 이 서버에 Docker Collector가 있는지는 Collector 목록만 안다.
    const dockerUnknown = input.agents === null;
    const databases = input.databases?.filter((db) => db.serverId === server.id) ?? [];
    const containers = docker ? input.services?.filter((service) => service.agentId === docker.id) ?? [] : [];
    // Docker Collector 자체의 상태: 설치 전은 대기, 보고가 끊기면 확인 필요(environmentState, 목록·머리말과 같은 판정).
    const dockerState = docker ? environmentState(docker) : undefined;
    const dockerTone: StatusTone | null = dockerState === undefined ? null : dockerState === 'install' ? 'idle' : dockerState === 'delayed' ? 'warn' : 'healthy';
    const dockerCollectsHere = (capability: 'logs' | 'api' | 'metrics') => dockerCollects({ docker }, capability);
    // 개요와 탭 제목의 장애 수(useFailureCount)와 같은 기준이다: 알림을 꺼도 응답하지 않는 컨테이너는 장애다.
    const containerTone = (service: AgentServiceFlat): StatusTone => service.healthy ? 'healthy' : 'error';
    // 상태, 원인, 수치는 지금 불러온 대상으로만 정한다.
    const current = {
      monitors: known.monitors ? monitors : [],
      apps: known.apps ? apps : [],
      infrastructure: known.infrastructure ? infrastructure : undefined,
    };

    // API 오류율이 기준을 넘은 대상, 오류율이 높은 순(개요의 API 카드가 보이는 앱이 원인이 된다). 카드에 확인 필요가 뜨면 서버도 확인 필요다.
    // 요청 수는 방금 받은 측정값이라 앱 목록이 이전 것이어도 판정한다(카드도 그 앱들을 조회한다).
    const apiIssue = (kind: 'app' | 'container' | 'docker', id: string, name: string, requests: ApiRequestCount | undefined, to: string, observedAt?: string) => {
      const detail = errorRateDetail(requests);
      if (!requests || !detail) return [];
      const text = withThreshold(kind === 'docker' ? detail : `${name} ${detail}`, ATTENTION_ERROR_RATE);
      return [{ rate: requests.errorCount / requests.count, issue: { kind, id, name, state: 'warn' as const, detail, threshold: ATTENTION_ERROR_RATE, text, to, observedAt } }];
    };
    const apiApps = apps.filter((app) => app.isActive && app.signals.includes('traces'))
      .flatMap((app) => apiIssue('app', app.id, app.name, requestCounts.get(app.id), appPath(server.id, app.id, 'requests'), app.lastSeenAt));
    const requestContainers = !docker || dockerState === 'install' || !dockerCollectsHere('api') ? []
      : containers.flatMap((service) => { const requests = requestCounts.get(`${docker.id}/${service.key}`); return requests?.count ? [{ service, over: Number(Boolean(errorRateDetail(requests))), rate: requests.errorCount / requests.count }] : []; })
        .sort((a, b) => b.over - a.over || b.rate - a.rate).map(({ service }) => service);
    const apiContainers = !docker ? []
      : requestContainers.flatMap((service) => apiIssue('container', service.key, service.name, requestCounts.get(`${docker.id}/${service.key}`), `${containerPath(server.id, service.key)}?tab=requests`, service.observedAt));
    // 앱이 없으면 카드는 Docker Collector의 전체 합계를 보인다. 기준을 넘은 컨테이너가 없어도 합계가 넘으면 확인 필요다(이름은 서버와 같아 붙지 않는다).
    const apiDocker = apiContainers.length > 0 || !docker || dockerState === 'install' || !dockerCollectsHere('api') ? apiContainers
      : apiIssue('docker', docker.id, server.name, requestCounts.get(`${docker.id}/`), serverPath(server.id, 'api'), docker.lastSeenAt);

    // 순서가 같은 상태 안의 우선순위다: 모니터 장애가 앱의 대기보다 먼저 원인으로 보인다. 증상(업타임, API 오류율)이 원인(인프라)보다 먼저다.
    const candidates: (Omit<TargetIssue, 'state'> & { state: StatusTone })[] = [
      ...current.monitors.map((monitor) => {
        const result = monitorState(monitor);
        const incident = monitor.activeIncident?.active ? monitor.activeIncident : undefined;
        const detail = result.state === 'error' ? '응답 없음' : result.detail;
        const elapsed = result.state === 'error' && incident ? formatDuration(incident.durationSec) : undefined;
        return { kind: 'monitor' as const, id: monitor.id, name: monitor.name, state: result.state, detail, elapsed,
          text: `${monitor.name} ${detail}${elapsed ? `, ${elapsed}째` : ''}`, to: monitorPath(server.id, monitor.id), observedAt: monitor.lastCheckAt };
      }),
      ...[...apiApps, ...apiDocker].sort((a, b) => b.rate - a.rate).map(({ issue }) => issue),
      // 설치를 기다리는 Docker Collector의 호스트는 아래 Docker 후보가 이미 말한다.
      ...(current.infrastructure && !(dockerState === 'install' && current.infrastructure.id === docker?.id) ? [current.infrastructure].map((resource) => {
        const result = infrastructureState(resource);
        return { kind: 'infrastructure' as const, id: resource.id, name: resource.name, state: result.state, detail: result.detail, text: withThreshold(result.detail, result.threshold), to: serverPath(server.id, 'infrastructure'), observedAt: resource.lastSeenAt, threshold: result.threshold };
      }) : []),
      // 쿼리가 막히거나 접속이 찬 DB. 알림은 보내지 않고 여기서만 말한다.
      ...(input.stale?.databases ? [] : databases).map((db) => {
        const { state, detail } = databaseState(db);
        return { kind: 'database' as const, id: db.id, name: db.name, state, detail, text: `${db.name} ${detail}`, to: databasePath(server.id, db.id), observedAt: db.lastSeenAt };
      }),
      // 수집 중인 Docker Collector도 후보다(정상): Docker Collector만 있는 서버가 '연결한 대상 없음'이 되지 않게.
      ...(docker ? [{
        kind: 'docker' as const, id: docker.id, name: docker.name, state: dockerTone!,
        detail: dockerState === 'install' ? '설치 대기' : dockerState === 'delayed' ? 'Docker Collector 수신 끊김' : '수집 중',
        text: dockerState === 'install' ? 'Docker Collector 설치 대기' : dockerState === 'delayed' ? 'Docker Collector 수신 끊김' : 'Docker Collector 수집 중',
        to: serverPath(server.id), observedAt: docker.lastSeenAt,
      }] : []),
      ...(input.services ? containers : []).map((service) => {
        const breached = containerBreaches.get(`${service.agentId}/${service.key}`) ?? [];
        if (service.healthy && breached.length > 0) {
          const detail = breachedDetail(breached);
          return { kind: 'container' as const, id: service.key, name: service.name, state: 'warn' as const, detail,
            text: `${service.name} ${detail}`, to: `${containerPath(server.id, service.key)}?tab=metrics`, observedAt: service.observedAt };
        }
        const state = containerTone(service);
        // 이름과 원인이 붙어 읽히지 않게 `멈춤, 12분째:` 뒤에 까닭을 둔다. 개요 표의 원인 칸(detail)은 `멈춤`만이다.
        const outage = state === 'error' ? containerOutage(service) : undefined;
        const detail = outage?.label ?? '정상';
        const elapsed = state === 'error' && service.outageSec !== undefined ? formatDuration(service.outageSec) : undefined;
        return { kind: 'container' as const, id: service.key, name: service.name, state, detail, elapsed,
          text: `${service.name} ${detail}${elapsed ? `, ${elapsed}째` : ''}${outage?.reason ? `: ${outage.reason}` : ''}`,
          to: containerPath(server.id, service.key), observedAt: service.observedAt };
      }),
      ...current.apps.map((app) => {
        const breached = breachedOf(app);
        const base = { kind: 'app' as const, id: app.id, name: app.name, observedAt: app.lastSeenAt ?? app.createdAt };
        if (breached.length > 0) {
          const detail = breachedDetail(breached);
          return { ...base, state: 'warn' as const, detail, text: `${app.name} ${detail}`, to: appPath(server.id, app.id, 'metrics') };
        }
        const result = appState(app);
        return { ...base, state: result.state, detail: result.detail, text: `${app.name} ${result.detail}`, to: appPath(server.id, app.id) };
      }),
    ];
    // 확인할 수 없는 기능: 목록을 불러오지 못했거나(대상이 있는지 모른다, 앱은 기능을 모르므로 "앱") 이전 목록에 대상이 있다.
    const unverified = [
      ...(!input.monitors || (!known.monitors && monitors.length > 0) ? ['업타임'] : []),
      ...(!input.infrastructure || (!known.infrastructure && infrastructure) ? ['인프라'] : []),
      ...(input.databases === null || (input.stale?.databases && databases.length > 0) ? ['DB'] : []),
      // 컨테이너 목록을 불러오지 못하면 컨테이너가 정상이라고 하지 않는다.
      ...(dockerUnknown ? ['Docker Collector'] : docker && input.services === null ? ['컨테이너'] : []),
      ...(!input.apps ? ['앱'] : known.apps ? [] : SERVER_CAPABILITIES
        .filter(({ key }) => key !== 'uptime' && key !== 'infrastructure' && apps.some((app) => app.signals.includes(SIGNAL_OF[key as 'logs' | 'api' | 'metrics'])))
        .map(({ label }) => label)),
    ];
    const checked = worst(candidates.map((candidate) => candidate.state)) ?? 'idle';
    // 확인한 장애와 확인 필요는 그대로다. 그 밖에는 확인하지 못한 기능이 있으면 정상이라고 하지 않고 대기로 둔다:
    // 장애 중인 모니터의 목록만 불러오지 못한 서버가 남은 인프라로 정상이 되면 안 된다.
    const unsure = unverified.length > 0 && (checked === 'healthy' || checked === 'idle');
    const state: StatusTone = unsure ? 'idle' : checked;
    // 대기도 까닭을 적는다. 확인할 수 없는 기능이 있으면 대상이 없다고 단정하지 않고 그 기능을 적는다.
    // 대상이 없는 서버와 Docker Collector 설치를 기다리는 서버는 이름 아래 연결 줄(serverText `connectionText`)이
    // `연결한 대상 없음`·`Docker Collector 설치 대기`로 이미 말하므로 원인을 두지 않는다(같은 문장이 한 행에 두 번 나왔다).
    const found = unsure ? { text: `${unverified.join(', ')} 확인 불가`, to: undefined }
      : state === 'healthy' ? undefined
        : candidates.find((candidate) => candidate.state === state);
    const culprit = found && 'kind' in found && found.kind === 'docker' && dockerState === 'install' ? undefined : found;

    const appsWith = (capability: 'logs' | 'api' | 'metrics') => current.apps.filter((app) => app.signals.includes(SIGNAL_OF[capability]));
    const logApps = appsWith('logs');
    // allLogRows와 같은 줄을 센다: 로그 연결을 끊은 앱도 남긴 로그가 있으면 들어가고, Collector 목록을 모르면 같은 ID의 서버로 본다.
    const logRows = input.logSummaries?.filter((summary) => summary.agentId ? summary.agentId === (docker?.id ?? server.id) : apps.some((app) => app.id === summary.serviceId)) ?? [];
    const logsUnknown = !known.apps || (!input.logSummaries && (logApps.length > 0 || dockerCollectsHere('logs')));
    const errorLogs = !logsUnknown && (logRows.length > 0 || (input.logSummaries && logApps.length > 0))
      ? logRows.reduce((sum, summary) => sum + summary.error, 0)
      : undefined;
    const metricsDocker = containers.some((service) => containerBreaches.has(`${service.agentId}/${service.key}`));
    const lowest = (values: (number | undefined)[]) => { const known = values.filter((value): value is number => value !== undefined); return known.length ? Math.min(...known) : undefined; };

    return {
      server,
      targets: { monitors, apps, infrastructure, docker, containers, databases },
      state,
      cause: culprit && { text: culprit.text, to: culprit.to, container: 'kind' in culprit && culprit.kind === 'container' ? culprit.name : undefined },
      // 장애 → 확인 필요 순, 같은 상태 안에서는 대상 종류 순(sort는 안정 정렬): 개요 원인 칸이 장애 까닭부터 읽힌다.
      issues: candidates.filter((candidate): candidate is TargetIssue => candidate.state === 'error' || candidate.state === 'warn')
        .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]),
      capabilities: {
        uptime: worst(current.monitors.map((monitor) => monitorState(monitor).state)),
        infrastructure: current.infrastructure ? infrastructureState(current.infrastructure).state : null,
        logs: worst([...logApps.map((app) => appState(app).state), ...(dockerCollectsHere('logs') ? [dockerTone!] : [])]),
        api: worst([...appsWith('api').map((app) => (apiApps.some(({ issue }) => issue.id === app.id) ? 'warn' : appState(app).state)), ...(dockerCollectsHere('api') ? [apiDocker.length > 0 ? 'warn' : dockerTone!] : [])]),
        metrics: worst([...appsWith('metrics').map((app) => (breachedOf(app).length > 0 ? 'warn' : appState(app).state)), ...(dockerCollectsHere('metrics') ? [dockerTone === 'healthy' && metricsDocker ? 'warn' : dockerTone!] : [])]),
      },
      containers: docker ? (input.services ? worst([dockerTone!, ...containers.map(containerTone)]) : dockerTone) : dockerUnknown ? 'idle' : null,
      databases: input.stale?.databases ? (databases.length > 0 ? 'idle' : null) : worst(databases.map((db) => databaseState(db).state)),
      databasesUnknown: input.databases === null,
      containersUnknown: dockerUnknown || (Boolean(docker) && input.services === null),
      knownContainers: docker ? (input.services ?? input.lastServices ?? []).filter((service) => service.agentId === docker.id) : [],
      dockerUnknown,
      unverified: unverified.length > 0,
      cpu: current.infrastructure?.cpuUsage,
      memory: current.infrastructure?.memoryUsage,
      disk: current.infrastructure?.diskUsage,
      uptime: lowest(current.monitors.map((monitor) => monitor.uptime90d)),
      uptime24h: lowest(current.monitors.map((monitor) => monitor.uptime)),
      errorLogs,
      // 로그 요약만 실패했으면 로그를 연결하지 않은 서버는 여전히 수집 안 함이다.
      unavailable: [
        ...(known.infrastructure ? [] : ['cpu', 'memory', 'disk'] as const),
        ...(known.monitors ? [] : ['uptime'] as const),
        ...(input.logSummaries !== undefined && logsUnknown ? ['errorLogs'] as const : []),
      ],
      unknownCapabilities: [
        ...(input.monitors ? [] : ['uptime'] as const),
        ...(input.infrastructure ? [] : ['infrastructure'] as const),
        ...(input.apps ? [] : ['logs', 'api', 'metrics'] as const),
      ],
      breachedApps: current.apps.filter((app) => breachedOf(app).length > 0).map((app) => app.id),
      apiErrorApps: apiApps.map(({ issue }) => issue.id),
      apiContainers: requestContainers.map((service) => service.key),
      breachedCapabilities: [
        ...(apiApps.length + apiDocker.length > 0 ? ['api'] as const : []),
        ...(current.apps.some((app) => breachedOf(app).length > 0) || (dockerTone === 'healthy' && dockerCollectsHere('metrics') && metricsDocker) ? ['metrics'] as const : []),
      ],
      staleCapabilities: [
        ...(input.monitors && !known.monitors ? ['uptime'] as const : []),
        ...(input.infrastructure && !known.infrastructure ? ['infrastructure'] as const : []),
        ...(input.apps && !known.apps ? ['logs', 'api', 'metrics'] as const : []),
      ],
    };
  }).sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.server.name.localeCompare(b.server.name));
}

/** 이 기능의 상태를 지금 알 수 없다: 목록을 불러오지 못했거나 이전에 불러온 목록이다. 직접 연결한 앱이 없으면 Docker Collector가 모으는지도 알아야 한다. */
export const capabilityUnverified = (row: ServerRow, capability: ServerCapability) =>
  row.unknownCapabilities.includes(capability) || row.staleCapabilities.includes(capability)
  || (row.dockerUnknown && row.capabilities[capability] === null && capability !== 'uptime' && capability !== 'infrastructure');

// 서버 목록 검색(ServersPage). 서버 이름이 아니라 소속 대상이 일치하면 그 대상의 이름을 돌려준다.
export function matchServerTargets(row: ServerRow, query: string, catalog: ObservedServiceMetricName[]): string[] | null {
  if (!query || row.server.name.toLowerCase().includes(query)) return [];
  const { monitors, apps, infrastructure, containers, databases } = row.targets;
  const metrics = catalog.flatMap((metric) => {
    const app = apps.find((candidate) => candidate.id === metric.serviceId);
    const title = metricTitle(metric);
    return app && (metric.metricName.toLowerCase().includes(query) || title.toLowerCase().includes(query)) ? [`${app.name} ${title}`] : [];
  });
  const names = [
    ...monitors.filter((monitor) => monitor.name.toLowerCase().includes(query) || monitor.url.toLowerCase().includes(query)).map((monitor) => monitor.name),
    ...apps.filter((app) => app.name.toLowerCase().includes(query)).map((app) => app.name),
    ...(infrastructure?.name.toLowerCase().includes(query) ? [infrastructure.name] : []),
    ...containers.filter((container) => container.name.toLowerCase().includes(query)).map((container) => container.name),
    ...databases.filter((db) => db.name.toLowerCase().includes(query)).map((db) => db.name),
    ...new Set(metrics),
  ];
  return names.length ? names : null;
}

const INFRA_TAKEN = '이미 인프라가 연결되어 있습니다';
const DOCKER_TAKEN = 'Docker Collector가 이미 있습니다';

// OpenTelemetry Collector로 직접 연결한 인프라. Docker Collector의 호스트 메트릭(`everyup-agent`)은 Docker Collector를 따른다.
export const otelInfrastructure = (row: ServerRow) => row.targets.infrastructure?.adapter === 'otel-collector' ? row.targets.infrastructure : undefined;

/**
 * 이 서버(row)와 고른 서버들을 합칠 때의 규칙(같은 호스트 합치기, ADR 0012). 고르지 않은 후보를 막는 까닭과, 인프라 출처를
 * 골라야 하는지를 정한다. 서버 하나에 Docker Collector와 OpenTelemetry 인프라 리소스는 각각 하나다.
 */
export function mergeRules(row: ServerRow, selected: ServerRow[], checked: ReadonlySet<string>, infraUnknown: boolean) {
  const merged = [row, ...selected];
  const infraTaken = !infraUnknown && merged.some((candidate) => otelInfrastructure(candidate));
  const dockerTaken = merged.some((candidate) => candidate.targets.docker);
  const blockedBy = (candidate: ServerRow) => {
    if (checked.has(candidate.server.id)) return null;
    if (dockerTaken && candidate.targets.docker) return DOCKER_TAKEN;
    return infraTaken && otelInfrastructure(candidate) ? INFRA_TAKEN : null;
  };
  // 합친 서버의 Docker Collector가 인프라를 수집하고 OpenTelemetry Collector 리소스도 있으면 출처를 고른다.
  const docker = merged.find((candidate) => candidate.targets.docker);
  const needsInfraSource = Boolean(docker && dockerCollects(docker.targets, 'infrastructure')) && merged.some((candidate) => otelInfrastructure(candidate));
  return { blockedBy, needsInfraSource };
}
