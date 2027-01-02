import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, ContainerName, EmptyState, LoadErrorBanner, NowBlock, ResourceTable, Section, StatusLight, Tooltip, Truncate, withRange, type MetricCell } from '../../../components/common';
import { useInfraMetrics } from '../../../hooks/useInfra';
import { formatMetricValue } from '../../../components/charts/chartTheme';
import type { ChartData } from '../../../types/infra';
import { api, type AgentServiceFlat, type ApiRequestStatBucket, type LogServiceSummary, type ObservedService, type SystemInfo } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { withUnit } from '../../../utils/incidentFormat';
import { formatCapacity, formatCores, formatThroughput } from '../../../utils/systemTransform';
import { agentSummary, ATTENTION_STATUS, directSummary, errorFigure, useRecentRequests, type RecentRequests } from '../../api-requests/recentRequestStatus';
import { errorTrend, TREND_MS, useTrendBuckets, type TrendSource } from '../../api-requests/errorTrend';
import { ATTENTION_ERROR_RATE } from '../../api-requests/requestInsights';
import { CONNECT_APP, connectAction, DOCKER_INSTALL } from '../../connections/connectCopy';
import { byContainerState, containerCounts } from '../../docker/containerValues';
import { containerStatusColumns } from '../../docker/containerColumns';
import { DatabasesSection } from '../../databases/DatabasesSection';
import { DockerUptimeStatus } from '../../uptime/components/DockerUptimeStatus';
import { containerPath } from '../../docker/dockerPaths';
import { WARNING_PCT } from '../../infrastructure/usage';
import { LogLine, LOG_LIST, LOG_ROW } from '../../logs/components/LogLine';
import { hasDatedTimes } from '../../../utils/incidentFormat';
import { environmentState } from '../../services/environmentState';
import { uptimeFigure } from '../../uptime/monitorKind';
import { useAgentCheckHistory } from '../../uptime/useAgentCheckHistory';
import { UptimeOverview } from '../../uptime/components/UptimeOverview';
import type { UptimeOverviewDay } from '../../uptime/historyDays';
import { appPath, CONNECT_STATE, SERVER_CAPABILITIES, serverPath, type ServerCapability } from '../serverPaths';
import { capabilityTargets, capabilityUnverified, dockerCollects, type ServerRow } from '../serverStatus';
import { appSummary } from '../app/appTabs';
import { networkTrend, thresholdBase, usageTrend } from '../overviewTrend';
import { IncidentBanners } from './IncidentBanners';
import { MetricCards, type MetricCard } from './MetricCards';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';
import { Server } from 'lucide-react';
import { Skeleton } from '../../../components/skeleton';

/**
 * `API 오류율 · 10분` 카드의 수치(요청 탭의 띠와 같은 조회·판정). 출처가 여럿이면 가장 나쁜 하나다. 요청이 적으면 오류율 대신 건수,
 * 요청이 없으면 값이 없고, 기준을 넘으면 라벨 옆 `▲ 확인 필요`다(DESIGN.md §4.7 지표 카드). `from`은 여럿 가운데 무엇의 값인지다(`6개 중 최대`).
 */
function apiCell(requests: RecentRequests, from?: string): MetricCell {
  const cell = { key: 'api', label: 'API 오류율 · 10분' };
  if (requests.state !== 'ready') return { ...cell, value: '-', detail: requests.state === 'loading' ? '불러오는 중' : '확인 불가' };
  const { recent, judged } = requests;
  if (recent.count === 0) return { ...cell, value: '-', detail: '요청 없음' };
  const { value, unit, few } = errorFigure(requests);
  const detail = [`요청 ${recent.count.toLocaleString()}건`, 
    // 1440px 칸에서 한 줄이다. 출처가 여럿이면 p95 대신 무엇의 값인지를 말한다(p95는 API 요청 탭에 있다).
    from ? from : recent.p95 === null ? null : `p95 ${withUnit(recent.p95.toLocaleString(), 'ms')}`];
  return { ...cell, label: few ? 'API 오류 · 10분' : cell.label, status: judged.attention ? ATTENTION_STATUS : undefined, value, unit, detail: detail.filter(Boolean).join(' · ') };
}

/** API 카드의 출처 `docker:<Collector ID>[/<컨테이너 키>]`를 Collector ID와 컨테이너 키로 나눈다. 키가 없으면 전체 합계다. */
function dockerSource(id: string): [agentId: string, serviceKey?: string] {
  const [agentId, key] = id.slice('docker:'.length).split('/');
  return [agentId, key && decodeURIComponent(key)];
}

/** API 카드: 수치와, 같은 출처의 6시간 추세. 오류율이면 0부터 기준(20%)과 최댓값 중 큰 쪽까지, 건수면 0부터 4건 이상까지다. */
function apiCard(requests: RecentRequests, buckets: ApiRequestStatBucket[] | undefined, to: string, from?: string, since?: string): MetricCard {
  const card = { ...apiCell(requests, from), to };
  if (requests.state !== 'ready' || !buckets) return card;
  const { few, points } = errorTrend(buckets, requests, since ? Date.parse(since) : 0);
  if (points.length === 0) return card;
  const values = points.map((point) => point.v);
  const top = Math.max(...values);
  return { ...card, peak: few ? `10분당 최대 ${top}건` : `최대 ${top.toFixed(1)}%`, trend: {
    points, window: [requests.at - TREND_MS, requests.at],
    // 1건이 카드 꼭대기까지 솟아 큰 사건처럼 보이지 않게 한다(요청 추이의 막대와 같다).
    yMax: Math.max(top, few ? 4 : ATTENTION_ERROR_RATE), base: few ? undefined : thresholdBase(values, ATTENTION_ERROR_RATE),
  } };
}

/** 네트워크 카드. 지금 값은 호스트 조회에만 있어 다른 카드보다 늦게 온다. 자리는 처음부터 잡는다. */
function networkCard(to: string, chart: ChartData | undefined, info: SystemInfo | null | undefined, failed: boolean): MetricCard {
  const card = { key: 'network', label: '네트워크 수신', to };
  if (!info?.network) return { ...card, value: '-', detail: failed ? '확인 불가' : info === undefined ? '불러오는 중' : '아직 수집된 값 없음' };
  // Docker Collector가 서버의 어댑터를 읽지 못했거나 아직 두 번 재지 못했다. 0으로 보이면 트래픽이 없는 서버로 읽힌다.
  if (info.network.in === null || info.network.out === null) return { ...card, value: '-', detail: '수집한 값 없음' };
  const received = formatThroughput(info.network.in);
  const sent = formatThroughput(info.network.out);
  const most = (key: string) => chart ? withUnit(formatMetricValue(Math.max(0, ...chart.data.map((point) => point[key] ?? 0))), chart.unit) : '';
  return { ...card, ...received, detail: `송신 ${withUnit(sent.value, sent.unit)}`, trend: chart && networkTrend(chart), peak: chart && `최대 수신 ${most('netIn')}, 송신 ${most('netOut')}` };
}

const CONTAINER_PREVIEW = 6;
/** 구역 머리 오른쪽의 `… 열기`: 그 내용의 탭으로 간다. 개요의 구역 머리는 모두 `제목 + 흐린 메타 + 열기` 한 모양이다(DESIGN.md §4.7). */
const OPEN_LINK = 'inline-flex min-h-11 items-center type-caption text-text-muted link-underline sm:min-h-0';

const APP_CAPABILITIES = new Set<ServerCapability>(['api', 'logs', 'metrics']);

/** 개요의 대상 표 한 줄: 컨테이너 또는 직접 연결 앱(혼합 서버). */
type TargetLine = { kind: 'container'; container: AgentServiceFlat } | { kind: 'app'; app: ObservedService };
/** 밑줄 글자 링크: 같은 화면의 `로그 보기`·`전체 보기`와 같은 모양이다. 밑줄 없는 본문 글자(`Button variant="text"`)는 조작으로 읽히지 않았다. */
const CONNECT_LINK = 'inline-flex min-h-11 cursor-pointer items-center type-body text-text link-underline sm:min-h-8';

/**
 * 컨테이너(Docker 서버). 직접 연결 앱도 있는 혼합 서버는 `앱·컨테이너`로 같은 표에 앱 줄을 더한다: 한 서버에 섞인 두 종류 대상 중
 * 한쪽만 보이면 앱의 경고(메트릭 기준 초과)를 개요에서 따라갈 길이 없었다. 앱 줄의 이미지 칸은 출처다.
 */
function ContainersSection({ row, onRetry }: { row: ServerRow; onRetry: () => void }) {
  // 볼 것이 먼저다. 컨테이너 탭의 목록과 같은 순서(byContainerState)다.
  const all = [...row.targets.containers].sort(byContainerState);
  // 설치 전에는 컨테이너가 없는지 아직 모른다(§4.7 모르는 것을 단정하지 않는다).
  const installing = row.targets.docker && environmentState(row.targets.docker) === 'install';
  const failed = row.containersUnknown;
  const apps = row.targets.apps;
  const title = apps.length ? '앱·컨테이너' : '컨테이너';
  const lines: TargetLine[] = [
    ...apps.map((app) => ({ kind: 'app' as const, app })),
    ...all.slice(0, CONTAINER_PREVIEW).map((container) => ({ kind: 'container' as const, container })),
  ];
  // 컨테이너 탭과 같은 상태별 개수다. 앱이 섞이면 무엇의 개수인지 총수로 말한다.
  const meta = [apps.length ? `앱 ${apps.length}개` : null, !failed && apps.length ? `컨테이너 ${all.length}개` : null, failed ? null : containerCounts(all)].filter(Boolean).join(' · ');
  return (
    <Section label={title} title={title} meta={meta || undefined}
      // 탭으로 가는 링크는 이것 하나다. 목록이 잘렸으면 링크가 전체 개수를 말한다.
      actions={<Link to={serverPath(row.server.id, 'containers')} className={OPEN_LINK}>{all.length > CONTAINER_PREVIEW ? `컨테이너 ${all.length}개 모두 보기` : '컨테이너 보기'}</Link>}>
      {failed && apps.length === 0 ? <div className="border-t border-border pt-3"><LoadErrorBanner inline title="컨테이너를 불러오지 못했습니다" onRetry={onRetry} /></div>
        : lines.length === 0 ? <p className="py-3 type-body text-text-muted">{installing ? 'Docker Collector를 설치하면 컨테이너가 표시됩니다.' : '컨테이너 없음'}</p> : (
        <div className="space-y-label">
        <ResourceTable rows={lines} rowKey={(line) => line.kind === 'app' ? `app:${line.app.id}` : line.container.key} ariaLabel={`${title} 요약`} columns={[
          { key: 'name', label: apps.length ? '이름' : '컨테이너', className: '@4xl:w-76', render: (line) => line.kind === 'app'
            ? <Link data-row-link to={appPath(row.server.id, line.app.id)} className="block wrap-anywhere type-label text-text">{line.app.name}</Link>
            : <Tooltip content={line.container.name} overflow><Link data-row-link to={containerPath(row.server.id, line.container.key)} className="block wrap-anywhere type-label text-text"><ContainerName name={line.container.name} /></Link></Tooltip> },
          ...containerStatusColumns<TargetLine>(line => line.kind === 'container' ? line.container : undefined, line => {
            if (line.kind === 'container') return <DockerUptimeStatus service={line.container} />;
            const { tone, label } = appSummary(row, line.app, false).status;
            return <StatusLight tone={tone} label={label} />;
          }),
          { key: 'image', label: '이미지', hideBelow: '@4xl', render: line => line.kind === 'container' && line.container.image
            ? <Truncate text={line.container.image} className="block font-mono type-caption text-text-muted" /> : null },
        ]} />
        {failed && <LoadErrorBanner inline title="컨테이너를 불러오지 못했습니다" onRetry={onRetry} />}
        </div>
      )}
    </Section>
  );
}

/**
 * 최근 오류 로그: 로그를 보내는 앱과 컨테이너마다 가장 최근의 오류(없으면 경고) 한 줄, 새것부터 다섯.
 * 레벨은 글자로 쓴다(색만으로 오류와 경고를 가르지 않는다). 줄 전체가 그 앱·컨테이너의 로그로 간다. 행은 로그 탭과 같은 한 줄(LogLine)이다.
 */
function RecentErrorLogs({ row, refreshToken }: { row: ServerRow; refreshToken: number }) {
  const serverId = row.server.id;
  const [summary, setSummary] = useState<LogServiceSummary[] | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    api.getLogSummary(serverId).then((rows) => { if (alive) setSummary(rows ?? []); }).catch(() => { if (alive) setSummary(null); });
    return () => { alive = false; };
  }, [serverId, refreshToken, attempt]);
  const lines = (summary ?? []).filter((s) => s.latest).sort((a, b) => Date.parse(b.latest!.createdAt) - Date.parse(a.latest!.createdAt)).slice(0, 5);
  const errors = (summary ?? []).reduce((sum, s) => sum + s.error, 0);
  const dated = hasDatedTimes(lines.map((s) => s.latest!.createdAt));
  // 이 구역은 24시간을 본다. 누른 로그가 도착한 목록의 첫 줄이 되게 같은 기간과 그 로그의 레벨로 연다.
  // 컨테이너 로그는 그 컨테이너의 로그 탭으로 간다. 목록에 없는 컨테이너(지워진 것)는 서버의 로그 탭으로 간다.
  const allLogs = withRange(serverPath(serverId, 'logs'), '24h');
  const target = (s: LogServiceSummary) => {
    const shown = `range=24h&level=${s.latest!.level}`;
    if (s.serviceId) return `${appPath(serverId, s.serviceId, 'logs')}&${shown}`;
    const container = row.knownContainers.find((candidate) => candidate.name === s.serviceName);
    return container ? `${containerPath(serverId, container.key)}?tab=logs&${shown}` : allLogs;
  };
  return (
    <Section label="최근 오류 로그" title="최근 오류 로그" meta={summary ? `24시간 · 오류 ${errors}건, 앱·컨테이너 ${(summary ?? []).filter(service => service.latest).length}개` : undefined}
      actions={<Link to={allLogs} className={OPEN_LINK}>로그 보기</Link>}>
      {summary === undefined ? <Skeleton className="h-24 rounded-md" label="최근 오류 로그 불러오는 중…" />
        : summary === null ? <div className="border-t border-border pt-3"><LoadErrorBanner inline title="로그를 불러오지 못했습니다" onRetry={() => { setSummary(undefined); setAttempt((n) => n + 1); }} /></div>
          // 한 번도 로그를 받지 않았으면 오류가 없는지 아직 모른다.
          : lines.length === 0 ? <p className="py-3 type-body text-text-muted">{summary.some((s) => s.lastReceivedAt) ? '24시간 오류·경고 없음' : '아직 수집된 로그 없음'}</p> : (
            <ul className={LOG_LIST}>
              {lines.map((s) => (
                <li key={`${s.serviceId ?? s.agentId}-${s.serviceName}`}>
                  <Link to={target(s)} className={`${LOG_ROW} hover:bg-surface-hover active:bg-surface-active`}>
                    <LogLine time={s.latest!.createdAt} dated={dated} level={s.latest!.level} source={s.serviceName} container={!s.serviceId} message={s.latest!.message} previewLines={2} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
    </Section>
  );
}

/**
 * 업타임 카드: 90일 수치와 서버의 모니터들의 날마다 가장 낮은 업타임. 띠는 모니터 상세와 같은 UptimeOverview라 칸의 높이 문법(SLOT_CLASS)과
 * 방향키로 날을 옮기는 조작이 같다. 장애 중이라는 표시는 붙이지 않는다: 상태 줄·탭·배너가 이미 말한다(DESIGN.md §4.7).
 */
function UptimeCard({ row, refreshToken }: { row: ServerRow; refreshToken: number }) {
  const monitorIds = row.targets.monitors.map((monitor) => monitor.id);
  const [days, setDays] = useState<UptimeOverviewDay[]>([]);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const key = monitorIds.join(',');
  const several = monitorIds.length > 1;
  useEffect(() => {
    let alive = true;
    Promise.all(key.split(',').map((id) => api.getUptimeMonitorHistory(id, 90))).then((histories) => {
      if (!alive) return;
      const merged = new Map<string, UptimeOverviewDay>();
      for (const history of histories) for (const day of history?.days ?? []) {
        const prev = merged.get(day.date);
        const uptimes = [prev?.uptime, day.uptime].filter((value): value is number => value !== undefined);
        // 점검이 걸린 날은 남은 체크가 모두 성공이어도 점검이다(모니터 90일 띠와 같다).
        const maintenance = prev?.maintenance ?? (day.maintenance || day.status === 'maintenance' ? ['점검 시간 있음'] : undefined);
        merged.set(day.date, { date: day.date, uptime: uptimes.length ? Math.min(...uptimes) : undefined, maintenance, detail: several ? `모니터 ${monitorIds.length}개 중 최저` : undefined });
      }
      setDays([...merged.values()]);
      setError(undefined);
    }, (cause: unknown) => { if (alive) setError(getErrorMessage(cause)); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [key, refreshToken, attempt, several, monitorIds.length]);
  // 서버 업타임은 가장 낮은 모니터의 값이다(서버 상태가 가장 나쁜 대상을 따르는 것과 같다). 모니터가 여럿이면 그렇다고 적는다.
  // 대표 업타임은 90일이고 24시간은 보조 줄이다. 모니터 목록을 불러오지 못했으면 이전 값을 지금 값처럼 두지 않는다(row.uptime이 없다).
  const { uptime, uptime24h } = row;
  const detail = uptime === undefined ? capabilityUnverified(row, 'uptime') ? '확인 불가' : '아직 체크 기록 없음'
    : [uptime24h !== undefined ? `24시간 ${uptimeFigure(uptime24h)}%` : null, several ? `모니터 ${monitorIds.length}개 중 최저` : null].filter(Boolean).join(' · ') || '모니터 1개';
  return (
    <UptimeOverview label="업타임 90일" days={days} loading={loading} error={error}
      stat={{ label: '업타임 · 90일', to: serverPath(row.server.id, 'uptime'), ...(uptime === undefined ? { value: '-' } : { value: uptimeFigure(uptime), unit: '%' }), detail }}
      onRetry={() => { setLoading(true); setError(undefined); setAttempt((n) => n + 1); }} />
  );
}

/**
 * onConnectApp: 서버 화면의 `앱 연결` 창을 연다.
 * onInstallDocker: Docker Collector가 없는 서버에 설치 창을 연다(ADR 0012). 연결할 수 있는 기능의 끝에 둔다.
 * setupGuide: Docker Collector 설정 가이드. 설정이 끝나지 않았으면 개요 맨 위, 끝났으면 개요 블록 뒤(`연결할 수 있는 기능` 위)다(소유자 결정 4).
 * 자리를 옮겨도 다시 그리지 않도록 같은 목록 안에서 키로 순서만 바꾼다(펼침 상태와 설정 상태 요청이 이어진다).
 */
export function ServerOverviewTab({ row, onConnectApp, onInstallDocker, onRetry, refreshToken = 0, setupGuide, setupSettled }: {
  row: ServerRow; onConnectApp: () => void; onInstallDocker?: () => void; onRetry: () => void; refreshToken?: number; setupGuide?: (actions?: ReactNode) => ReactNode; setupSettled?: boolean;
}) {
  const infra = row.targets.infrastructure;
  // 카드의 추세선은 6시간 고정이다. 기간을 바꾸며 보는 곳은 각 탭이다(개요는 요약만, DESIGN.md §4.7).
  const { data: metrics, loading: metricsLoading, error: metricsError, retry: retryMetrics } = useInfraMetrics(infra?.id ?? '', '6h', refreshToken);

  // 연결은 데이터가 보일 자리(기능 탭)에서 시작한다. 개요는 그 탭으로 옮기면서 대화 상자를 열어 달라고만 한다(연결 진입점 정리 D2).
  // 연결·설치는 관리자 쓰기다. 읽기 전용 계정에게는 버튼 대신 관리자가 하면 보인다고 말한다(DESIGN §4.11).
  const isAdmin = useIsAdmin();
  const connectTo = (key: ServerCapability) => ({ to: serverPath(row.server.id, key), state: { [CONNECT_STATE]: true } });
  const unknown = (key: ServerCapability) => capabilityUnverified(row, key);
  const connected = SERVER_CAPABILITIES.filter(({ key }) => row.capabilities[key] !== null || unknown(key));
  // Docker 서버는 업타임 모니터 밖의 기능을 설정 가이드가 더한다(가이드가 수집 중인 기능도, 더할 기능도 말한다). 업타임 모니터는 Docker 기능이 아니다.
  const offeredByGuide = (key: ServerCapability) => key !== 'uptime' && Boolean(row.targets.docker);
  const connectable = SERVER_CAPABILITIES.filter(({ key }) => row.capabilities[key] === null && !unknown(key) && !offeredByGuide(key));
  const appConnectKey = connectable.find(({ key }) => APP_CAPABILITIES.has(key))?.key;

  // 최근 10분 요청(API 카드): 트레이스를 보내는 직접 연결 앱마다(연결을 끈 앱은 서버 상태처럼 판정하지 않는다), Docker Collector가 요청을 모으면 그것도(설치 전에는 받을 수 없다).
  // 컨테이너만 있으면 전체 합계다. 앱과 견줄 때는 컨테이너도 하나하나 견주므로 서버 목록이 센 가장 나쁜 컨테이너만 조회한다.
  // 컨테이너마다는 요청이 적어 판정하지 못하고 합계만 기준을 넘었으면 합계를 견준다(서버 상태와 같은 판정).
  const apiApps = row.targets.apps.filter((app) => app.isActive && app.signals.includes('traces')).map((app) => app.id);
  const totalOver = row.issues.some((issue) => issue.kind === 'docker' && issue.threshold !== undefined);
  const worstContainer = apiApps.length > 0 && !totalOver ? row.apiContainers[0] : undefined;
  const apiIds = [...apiApps, ...(row.targets.docker && dockerCollects(row.targets, 'api') && environmentState(row.targets.docker) !== 'install'
    ? [`docker:${row.targets.docker.id}${worstContainer ? `/${encodeURIComponent(worstContainer)}` : ''}`] : [])].join(',');
  const apiSources = useMemo(() => apiIds ? apiIds.split(',').map((id) => id.startsWith('docker:') ? agentSummary(...dockerSource(id)) : directSummary(id)) : [], [apiIds]);
  const { result: requests } = useRecentRequests(apiSources, refreshToken);
  // 출처가 여럿이면 값은 가장 나쁜 하나다. 선도 그 출처의 것이다.
  const apiId = requests.state === 'ready' ? apiIds.split(',')[apiSources.indexOf(requests.source)] : undefined;
  const compared = apiApps.length + row.apiContainers.length;
  const apiFrom = apiApps.length === 0 ? undefined
    : apiId?.startsWith('docker:') && !worstContainer ? '컨테이너 전체 합계'
      : compared > 1 ? `${compared}개 중 최대` : undefined;
  const trendSource = useMemo<TrendSource | undefined>(() => apiId ? { id: apiId, fetch: (params) => {
    if (!apiId.startsWith('docker:')) return api.getRequestStats({ kind: 'direct', observedServiceId: apiId }, params);
    const [agentId, key] = dockerSource(apiId);
    return key ? api.getRequestStats({ kind: 'agent', agentId, serviceKey: key }, params) : api.getAgentRequestStats(agentId, params);
  } } : undefined, [apiId]);
  const apiTrend = useTrendBuckets(trendSource, refreshToken);

  const docker = row.targets.docker;
  const dockerInstalling = Boolean(docker && environmentState(docker) === 'install');
  const hasDockerHistory = Boolean(docker && !dockerInstalling && row.containers !== null);
  const dockerHistory = useAgentCheckHistory(hasDockerHistory ? docker?.id : undefined, refreshToken);

  if (connected.length === 0 && row.containers === null && row.databases === null) {
    return (
      // 시작점은 설치가 필요 없는 업타임 모니터, 앱 연결, 한 번에 모으는 Docker Collector 셋이다. 나머지 기능은 바로 위 탭이 같은 일을 한다
      // (버튼 여섯 개가 휴대폰에서 세 줄로 흩어졌다, DESIGN.md §4.7 대상이 없는 서버).
      <EmptyState icon={Server} headingLevel="h2" title="아직 연결한 기능이 없습니다" description={isAdmin ? '업타임 모니터는 설치 없이 바로 추가할 수 있습니다. 인프라는 위 탭에서 연결하세요.' : '관리자가 기능을 연결하면 여기에 표시됩니다.'}>
        <AdminOnly><div className="flex flex-wrap justify-center gap-2">
          <ButtonLink {...connectTo('uptime')}>{connectAction('uptime')}</ButtonLink>
          <Button variant="secondary" onClick={onConnectApp}>{CONNECT_APP}</Button>
          {/* 설치 창을 여는 조작이라 버튼이다. */}
          {onInstallDocker && <Button variant="secondary" onClick={onInstallDocker}>{DOCKER_INSTALL}</Button>}
        </div></AdminOnly>
      </EmptyState>
    );
  }

  const info = metrics?.info;
  const warnAt = (pct: number) => pct >= WARNING_PCT ? { tone: 'warn' as const, label: '확인 필요' } : undefined;
  // 같은 내용은 한 번만 보인다(DESIGN.md §4.7): 값과 그 값의 최근 6시간이 카드 하나다. 증상(RED) 먼저, 원인(USE) 뒤로 늘 같은 순서다.
  const chartOf = (key: string) => metrics?.charts.find((chart) => chart.series[0]?.key === key);
  const infraPath = serverPath(row.server.id, 'infrastructure');
  const usage = (key: string, label: string, series: string, value: number | undefined, detail?: string): MetricCard[] => {
    if (value === undefined) return [];
    const chart = chartOf(series);
    const trend = chart && usageTrend(chart, value, WARNING_PCT);
    return [{ key, label, to: infraPath, value: value.toFixed(1), unit: '%', detail, status: warnAt(value), trend,
      peak: trend && `최대 ${Math.max(...trend.points.map((point) => point.v ?? 0)).toFixed(1)}%` }];
  };
  const infraCards = [
    ...usage('cpu', 'CPU', 'cpu', row.cpu, info ? formatCores(info.cpu.cores) : undefined),
    ...usage('memory', '메모리', 'memUsage', row.memory, info ? formatCapacity(info.memory) : undefined),
    ...usage('disk', '디스크', 'diskUsage', row.disk, info ? formatCapacity(info.disk) : undefined),
  ];
  const cards: MetricCard[] = [
    ...(apiSources.length > 0 ? [apiCard(requests, apiTrend.buckets, serverPath(row.server.id, 'api'), apiFrom, row.targets.apps.find((app) => app.id === apiId)?.createdAt)] : []),
    ...infraCards,
    ...(infraCards.length > 0 ? [networkCard(infraPath, chartOf('netIn'), info, Boolean(metricsError))] : []),
  ];
  // 이전에 불러온 대상 목록의 장애를 지금의 장애처럼 띄우지 않는다.
  const issues = row.issues.filter((issue) => issue.state === 'error' && !(issue.kind === 'monitor' && unknown('uptime')));
  // Docker Collector 설치 전에는 컨테이너도 로그도 아직 받을 수 없다. 빈 구역 둘을 두면 가이드의 `수신 대기`와 같은 말을 세 번 했다.
  // 직접 연결한 앱의 로그는 설치와 무관하게 보인다.
  const hasLogs = row.capabilities.logs !== null && (!dockerInstalling || capabilityTargets(row.targets, 'logs').length > 0);

  const incident = issues.length > 0;
  const banner = incident ? [<IncidentBanners key="incidents" issues={issues} />] : [];
  const uptimeCards = [
    ...(row.targets.monitors.length > 0 ? [<UptimeCard key="uptime" row={row} refreshToken={refreshToken} />] : []),
    ...(hasDockerHistory ? [<UptimeOverview key="containers" label="컨테이너 응답률 90일" name="응답률" days={dockerHistory.days} loading={dockerHistory.loading && !dockerHistory.error}
      error={dockerHistory.error} retrying={dockerHistory.loading} onRetry={dockerHistory.retry}
      stat={{ label: '컨테이너 응답률 · 90일', to: serverPath(row.server.id, 'containers'),
        value: dockerHistory.uptime90d == null ? '-' : uptimeFigure(dockerHistory.uptime90d), unit: dockerHistory.uptime90d == null ? undefined : '%',
        detail: dockerHistory.error ? '확인 불가' : dockerHistory.loading ? '불러오는 중' : row.containersUnknown ? undefined : `컨테이너 ${row.targets.containers.length}개` }} />] : []),
  ];
  const kpi = [
    // 둘이면 넓은 화면에서 한 줄에 반씩 놓는다. 쌓으면 컨테이너 표가 첫 화면 밖으로 밀린다.
    ...(uptimeCards.length > 0 ? [<div key="uptime" className="@container"><div className={`grid gap-tile ${uptimeCards.length > 1 ? '@4xl:grid-cols-2' : ''}`}>{uptimeCards}</div></div>] : []),
    ...(cards.length > 0 ? [<MetricCards key="kpi" cards={cards} error={metricsError || apiTrend.failed ? {
      onRetry: () => { if (metricsError) retryMetrics(); if (apiTrend.failed) apiTrend.retry(); }, retrying: metricsLoading,
    } : undefined} />] : []),
  ];
  const containers = row.containers !== null && (!dockerInstalling || row.targets.apps.length > 0) ? [{ key: 'containers', node: <ContainersSection row={row} onRetry={onRetry} /> }] : [];
  const logs = hasLogs ? [{ key: 'logs', node: <RecentErrorLogs row={row} refreshToken={refreshToken} /> }] : [];
  // 장애 우선 배치(DESIGN.md §4.7): 제목 없는 '지금 상태'(배너 → 업타임 카드 → 지표 카드, 사이 16px, 뒤 40px)가 맨 위이고, 그 뒤는 상태와
  // 상관없이 컨테이너 → DB → 로그의 한 열이다. 장애일 때 컨테이너를 카드 앞에 두었더니 제목 없는 수치가 컨테이너 표의 마지막 줄처럼 읽혔다(2026-12-20).
  const databases = row.databases !== null ? [{ key: 'databases', node: <DatabasesSection row={row} /> }] : [];
  const rest = [...containers, ...databases, ...logs];
  // 보여 줄 것이 없으면(설치 전) 빈 구역이 간격만 한 번 더 만들지 않게 뺀다.
  const blocks = banner.length + kpi.length + rest.length === 0 ? [] : [{ key: 'body', node: (
    <NowBlock now={[...banner, ...kpi]}>
      {rest.length > 0 && <div className="flex flex-col gap-section">{rest.map(({ key, node }) => <div key={key} className="contents">{node}</div>)}</div>}
    </NowBlock>
  ) }];
  const connectionActions = isAdmin && (connectable.length > 0 || onInstallDocker) ? (
    <div className="flex flex-wrap gap-x-4">
      {connectable.map(({ key }) => !APP_CAPABILITIES.has(key)
        ? <Link key={key} className={CONNECT_LINK} {...connectTo(key)}>{connectAction(key)}</Link>
        // API 요청·로그·메트릭은 앱을 한 번 연결하면 함께 들어온다. 빠진 것이 여럿이어도 버튼은 하나다.
        : key === appConnectKey && <button key={key} type="button" className={CONNECT_LINK} onClick={onConnectApp}>{CONNECT_APP}</button>)}
      {onInstallDocker && <button type="button" className={CONNECT_LINK} onClick={onInstallDocker}>{DOCKER_INSTALL}</button>}
    </div>
  ) : null;
  // 끝났는지 아직 모르면(undefined) 가이드를 그리지 않는다.
  const guide = setupGuide && setupSettled !== undefined ? [{ key: 'guide', node: setupGuide(setupSettled ? connectionActions : undefined) }] : [];
  const connect = connectionActions && (setupSettled === false || !row.targets.docker) ? [{ key: 'connect', node: (
    <Section id="server-connectable" title="연결할 수 있는 기능">
      {connectionActions}
    </Section>
  ) }] : [];
  const ordered = setupSettled ? [...blocks, ...guide, ...connect] : [...guide, ...blocks, ...connect];

  return (
    <div className="flex flex-col gap-section">
      {ordered.map(({ key, node }) => <div key={key} className="contents">{node}</div>)}
    </div>
  );
}
