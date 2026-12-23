import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, EmptyState, LoadErrorBanner, MetricStrip, NowBlock, ResourceTable, Section, StatusLight, Truncate, type MetricCell } from '../../../components/common';
import { useInfraMetrics } from '../../../hooks/useInfra';
import { api, type AgentServiceFlat, type LogServiceSummary, type ObservedService } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { withUnit } from '../../../utils/incidentFormat';
import { formatCapacity, formatCores } from '../../../utils/systemTransform';
import { agentSummary, ATTENTION_STATUS, directSummary, errorFigure, useRecentRequests, type RecentRequests } from '../../api-requests/recentRequestStatus';
import { connectAction, DOCKER_INSTALL } from '../../connections/connectCopy';
import { byContainerState, containerCounts, containerTone } from '../../docker/containerValues';
import { StatusShape } from '../../../components/common/StatusShape';
import { containerStatusColumns } from '../../docker/containerColumns';
import { DockerUptimeStatus } from '../../uptime/components/DockerUptimeStatus';
import { containerPath } from '../../docker/dockerPaths';
import { InfraTrends } from '../../infrastructure/components/InfraTrends';
import { monitorIncidents } from '../../api-requests/requestInsights';
import { WARNING_PCT } from '../../infrastructure/usage';
import { LogLine, LOG_LIST, LOG_ROW } from '../../logs/components/LogLine';
import { hasDatedTimes } from '../../../utils/incidentFormat';
import { environmentState } from '../../services/environmentState';
import { useAgentCheckHistory } from '../../uptime/useAgentCheckHistory';
import { UptimeOverview } from '../../uptime/components/UptimeOverview';
import { historySlots, historySummary, type UptimeOverviewDay } from '../../uptime/historyDays';
import { appPath, CONNECT_STATE, SERVER_CAPABILITIES, serverPath, type ServerCapability } from '../serverPaths';
import { capabilityTargets, capabilityUnverified, dockerCollects, type ServerRow } from '../serverStatus';
import { appSummary } from '../app/appTabs';
import { IncidentBanners } from './IncidentBanners';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';
import { Server } from 'lucide-react';
import { Skeleton } from '../../../components/skeleton';

/**
 * 지표 띠의 `API 오류율 · 10분` 칸(요청 탭의 띠와 같은 조회·판정). 출처가 여럿이면 가장 나쁜 하나다. 요청이 적으면 오류율 대신 건수,
 * 요청이 없으면 값이 없고, 기준을 넘으면 라벨 옆 `▲ 확인 필요`다(DESIGN.md §4.7 주요 지표 띠).
 */
function apiCell(requests: RecentRequests): MetricCell {
  const cell = { key: 'api', label: 'API 오류율 · 10분' };
  if (requests.state !== 'ready') return { ...cell, value: '-', detail: requests.state === 'loading' ? '불러오는 중' : '확인 불가' };
  const { recent, judged, of } = requests;
  if (recent.count === 0) return { ...cell, value: '-', detail: '요청 없음' };
  const { value, unit, few } = errorFigure(requests);
  const detail = [`요청 ${recent.count.toLocaleString()}건`, 
    // 1440px 칸에서 한 줄이다. 출처가 여럿이면 p95 대신 무엇의 값인지를 말한다(p95는 API 요청 탭에 있다).
    of > 1 ? `${of}개 중 최고` : recent.p95 === null ? null : `p95 ${withUnit(recent.p95.toLocaleString(), 'ms')}`];
  return { ...cell, label: few ? 'API 오류 · 10분' : cell.label, status: judged.attention ? ATTENTION_STATUS : undefined, value, unit, detail: detail.filter(Boolean).join(' · ') };
}

const CONTAINER_PREVIEW = 6;
/** 구역 머리 오른쪽의 `… 열기`: 그 내용의 탭으로 간다. 개요의 구역 머리는 모두 `제목 + 흐린 메타 + 열기` 한 모양이다(DESIGN.md §4.7). */
const OPEN_LINK = 'inline-flex min-h-11 items-center type-caption text-text-muted link-underline sm:min-h-0';

/** 개요의 대상 표 한 줄: 컨테이너 또는 직접 연결 앱(혼합 서버). */
type TargetLine = { kind: 'container'; container: AgentServiceFlat } | { kind: 'app'; app: ObservedService };
/** 밑줄 글자 링크: 같은 화면의 `로그 열기`·`전체 보기`와 같은 모양이다. 밑줄 없는 본문 글자(`Button variant="text"`)는 조작으로 읽히지 않았다. */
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
  // 컨테이너 탭과 같은 상태별 개수다. 앱이 섞이면 무엇의 개수인지 붙인다.
  const containerCount = failed ? null : `${apps.length ? '컨테이너 ' : ''}${containerCounts(all)}`;
  const meta = [apps.length ? `앱 ${apps.length}개` : null, containerCount].filter(Boolean).join(' · ');
  return (
    <Section label={title} title={title} meta={meta || undefined}
      actions={<Link to={serverPath(row.server.id, 'containers')} className={OPEN_LINK}>컨테이너 열기</Link>}>
      {failed && apps.length === 0 ? <div className="border-t border-border pt-3"><LoadErrorBanner inline title="컨테이너를 불러오지 못했습니다" onRetry={onRetry} /></div>
        : lines.length === 0 ? <p className="py-3 type-body text-text-muted">{installing ? '아직 받은 데이터 없음' : '발견한 컨테이너 없음'}</p> : (
        <div className="space-y-label">
        <ResourceTable rows={lines} rowKey={(line) => line.kind === 'app' ? `app:${line.app.id}` : line.container.key} ariaLabel={`${title} 요약`} columns={[
          { key: 'name', label: apps.length ? '이름' : '컨테이너', className: '@4xl:w-76', render: (line) => line.kind === 'app'
            ? <Link data-row-link to={appPath(row.server.id, line.app.id)} className="flex min-w-0 items-baseline gap-2 wrap-anywhere type-label text-text">
                <StatusShape tone={appSummary(row, line.app, false).status.tone} />{line.app.name}
              </Link>
            : <Link data-row-link to={containerPath(row.server.id, line.container.key)} className="flex min-w-0 items-baseline gap-2 wrap-anywhere type-label text-text">
                <StatusShape tone={containerTone(line.container)} />{line.container.name}
              </Link> },
          ...containerStatusColumns<TargetLine>(line => line.kind === 'container' ? line.container : undefined, line => {
            if (line.kind === 'container') return <DockerUptimeStatus service={line.container} />;
            const { tone, label } = appSummary(row, line.app, false).status;
            return <StatusLight tone={tone} label={label} />;
          }),
          { key: 'image', label: '이미지', hideBelow: '@4xl', render: line => line.kind === 'container' && line.container.image
            ? <Truncate text={line.container.image} className="block font-mono type-caption text-text-muted" /> : null },
        ]} />
        {all.length > CONTAINER_PREVIEW && <Link to={serverPath(row.server.id, 'containers')} className={OPEN_LINK}>
          컨테이너 {all.length - CONTAINER_PREVIEW}개 더 보기
        </Link>}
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
  const extra = (summary ?? []).reduce((sum, s) => sum + s.error + s.warn, 0) - lines.length;
  const dated = hasDatedTimes(lines.map((s) => s.latest!.createdAt));
  // 컨테이너 로그는 그 컨테이너의 로그 탭으로 간다. 목록에 없는 컨테이너(지워진 것)는 서버의 로그 탭으로 간다.
  const target = (s: LogServiceSummary) => {
    if (s.serviceId) return appPath(serverId, s.serviceId, 'logs');
    const container = row.targets.containers.find((candidate) => candidate.name === s.serviceName);
    return container ? `${containerPath(serverId, container.key)}?tab=logs&range=24h` : serverPath(serverId, 'logs');
  };
  return (
    <Section label="최근 오류 로그" title="최근 오류 로그" meta={summary ? `24시간 · 오류 ${errors}건 · 대상 ${(summary ?? []).filter(service => service.latest).length}개` : undefined}
      actions={<Link to={serverPath(serverId, 'logs')} className={OPEN_LINK}>로그 열기</Link>}>
      {summary === undefined ? <Skeleton className="h-24 rounded-md" label="최근 오류 로그 불러오는 중…" />
        : summary === null ? <div className="border-t border-border pt-3"><LoadErrorBanner inline title="로그를 불러오지 못했습니다" onRetry={() => { setSummary(undefined); setAttempt((n) => n + 1); }} /></div>
          // 한 번도 로그를 받지 않았으면 오류가 없는지 아직 모른다.
          : lines.length === 0 ? <p className="py-3 type-body text-text-muted">{summary.some((s) => s.lastReceivedAt) ? '24시간 오류·경고 없음' : '아직 받은 로그 없음'}</p> : (
            <ul className={LOG_LIST}>
              {lines.map((s) => (
                <li key={`${s.serviceId ?? s.agentId}-${s.serviceName}`}>
                  <Link to={target(s)} className={`${LOG_ROW} hover:bg-surface-hover`}>
                    <LogLine time={s.latest!.createdAt} dated={dated} level={s.latest!.level} source={s.serviceName} message={s.latest!.message} previewLines={2} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
      {summary && lines.length > 0 && extra > 0 && (
        <div className="px-4 pt-label"><Link to={serverPath(serverId, 'logs')} className={OPEN_LINK}>
          오류·경고 {extra}건 더 보기
        </Link></div>
      )}
    </Section>
  );
}

/**
 * 90일 업타임: 서버의 모니터들의 날마다 가장 낮은 업타임. 띠는 모니터 상세와 같은 UptimeOverview라 칸의 높이 문법(SLOT_CLASS)과
 * 머리글(`일부 실패 N일, 절반 이상 실패 N일`), 방향키로 날을 옮기는 조작이 같다.
 */
function Uptime90({ serverId, monitorIds, refreshToken }: { serverId: string; monitorIds: string[]; refreshToken: number }) {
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
  // 머리 메타가 띠의 요약이다(`90일 · 일부 실패 3일`). 90일 업타임 수치는 바로 위 지표 띠의 `업타임 · 90일` 타일이 대표 수치로 보인다(2026-12-19).
  // 띠 위 캡션 줄에 같은 `90일`을 또 쓰지 않고, 0일인 항목은 뺀다.
  const ready = !loading && !error;
  const { partialDays, downDays } = historySummary(historySlots(days));
  const meta = ['90일',
    ready && partialDays > 0 ? `일부 실패 ${partialDays}일` : null, ready && downDays > 0 ? `절반 이상 실패 ${downDays}일` : null].filter(Boolean).join(' · ');
  return (
    <Section label="업타임 90일" title="업타임" meta={meta}
      actions={<Link to={serverPath(serverId, 'uptime')} className={OPEN_LINK}>업타임 열기</Link>}>
      <div className="border-t border-border pt-3">
        <UptimeOverview stats={[]} days={days} loading={loading} error={error} headingLevel="h3" summary={false}
          onRetry={() => { setLoading(true); setError(undefined); setAttempt((n) => n + 1); }} />
      </div>
    </Section>
  );
}

/**
 * onInstallDocker: Docker Collector가 없는 서버에 설치 창을 연다(ADR 0012). 연결할 수 있는 기능의 끝에 둔다.
 * setupGuide: Docker Collector 설정 가이드. 설정이 끝나지 않았으면 개요 맨 위, 끝났으면 개요 블록 뒤(`연결할 수 있는 기능` 위)다(소유자 결정 4).
 * 자리를 옮겨도 다시 그리지 않도록 같은 목록 안에서 키로 순서만 바꾼다(펼침 상태와 설정 상태 요청이 이어진다).
 */
export function ServerOverviewTab({ row, onInstallDocker, onRetry, refreshToken = 0, setupGuide, setupSettled = false }: {
  row: ServerRow; onInstallDocker?: () => void; onRetry: () => void; refreshToken?: number; setupGuide?: (actions?: ReactNode) => ReactNode; setupSettled?: boolean;
}) {
  const infra = row.targets.infrastructure;
  // 개요의 추세는 6시간 고정이다. 기간을 바꾸며 보는 곳은 인프라 탭이다(개요는 요약만, DESIGN.md §4.7).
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

  // 최근 10분 요청(지표 띠의 API 칸): 트레이스를 보내는 직접 연결 앱마다, Docker Collector가 요청을 모으면 그 합 하나(설치 전에는 받을 수 없다).
  const apiIds = [...capabilityTargets(row.targets, 'api').map((app) => app.id), ...(row.targets.docker && dockerCollects(row.targets, 'api') && environmentState(row.targets.docker) !== 'install' ? [`docker:${row.targets.docker.id}`] : [])].join(',');
  const apiSources = useMemo(() => apiIds ? apiIds.split(',').map((id) => id.startsWith('docker:') ? agentSummary(id.slice(7)) : directSummary(id)) : [], [apiIds]);
  const { result: requests } = useRecentRequests(apiSources, refreshToken);

  const docker = row.targets.docker;
  const dockerInstalling = Boolean(docker && environmentState(docker) === 'install');
  const hasDockerHistory = Boolean(docker && !dockerInstalling && row.containers !== null);
  const dockerHistory = useAgentCheckHistory(hasDockerHistory ? docker?.id : undefined, refreshToken);

  if (connected.length === 0 && row.containers === null) {
    return (
      // 시작점은 설치가 필요 없는 업타임 모니터와 한 번에 모으는 Docker Collector 둘이다. 나머지 기능은 바로 위 탭이 같은 일을 한다
      // (버튼 여섯 개가 휴대폰에서 세 줄로 흩어졌다, DESIGN.md §4.7 대상이 없는 서버).
      <EmptyState icon={Server} headingLevel="h2" title="아직 연결한 기능이 없습니다" description={isAdmin ? '업타임 모니터는 설치 없이 추가합니다. 나머지 기능은 위 탭에서 연결합니다.' : '관리자가 기능을 연결하면 여기에 보입니다.'}>
        <AdminOnly><div className="flex flex-wrap justify-center gap-2">
          <ButtonLink {...connectTo('uptime')}>{connectAction('uptime')}</ButtonLink>
          {/* 설치 창을 여는 조작이라 버튼이다. */}
          {onInstallDocker && <Button variant="secondary" onClick={onInstallDocker}>{DOCKER_INSTALL}</Button>}
        </div></AdminOnly>
      </EmptyState>
    );
  }

  const info = metrics?.info;
  const warnAt = (pct: number) => pct >= WARNING_PCT ? { tone: 'warn' as const, label: '확인 필요' } : undefined;
  const monitorDown = !unknown('uptime') && row.issues.some((issue) => issue.kind === 'monitor' && issue.state === 'error');
  // 증상(RED) 먼저, 원인(USE) 뒤: 업타임 → API 오류율 → CPU → 메모리 → 디스크(DESIGN.md §4.7). 네트워크는 인프라 추세와 인프라 탭이 말한다.
  const cells: MetricCell[] = [
    // 서버 업타임은 가장 낮은 모니터의 값이다(서버 상태가 가장 나쁜 대상을 따르는 것과 같다). 모니터가 여럿이면 그렇다고 적는다.
    // 대표 업타임은 90일이다(DESIGN.md §4.7). 24시간은 보조 줄에 둔다. 진행 중 장애면 라벨 옆 `■ 장애`이고 값은 칠하지 않는다.
    ...(row.uptime !== undefined ? [{ key: 'uptime', label: '업타임 · 90일', value: row.uptime.toFixed(2), unit: '%', status: monitorDown ? { tone: 'error' as const, label: '장애' } : undefined,
      detail: [row.uptime24h !== undefined ? `24시간 ${row.uptime24h.toFixed(2)}%` : null, row.targets.monitors.length > 1 ? `${row.targets.monitors.length}개 중 최저` : null].filter(Boolean).join(' · ') || '모니터 1개' }] : []),
    ...(hasDockerHistory ? [{
      key: 'container-response', label: '컨테이너 응답률 · 90일',
      value: dockerHistory.uptime90d?.toFixed(2) ?? '-', unit: dockerHistory.uptime90d === null ? undefined : '%',
      detail: dockerHistory.error ? '확인 불가' : dockerHistory.loading ? '불러오는 중' : row.containersUnknown ? undefined : `컨테이너 ${row.targets.containers.length}개`,
    }] : []),
    ...(apiSources.length > 0 ? [apiCell(requests)] : []),
    ...(row.cpu !== undefined ? [{ key: 'cpu', label: 'CPU', value: row.cpu.toFixed(1), unit: '%', detail: info ? formatCores(info.cpu.cores) : undefined, status: warnAt(row.cpu) }] : []),
    ...(row.memory !== undefined ? [{ key: 'memory', label: '메모리', value: row.memory.toFixed(1), unit: '%', detail: info ? formatCapacity(info.memory) : undefined, status: warnAt(row.memory) }] : []),
    ...(row.disk !== undefined ? [{ key: 'disk', label: '디스크', value: row.disk.toFixed(1), unit: '%', detail: info ? formatCapacity(info.disk) : undefined, status: warnAt(row.disk) }] : []),
  ];
  // 이전에 불러온 대상 목록의 장애를 지금의 장애처럼 띄우지 않는다.
  const issues = row.issues.filter((issue) => issue.state === 'error' && !(issue.kind === 'monitor' && unknown('uptime')));
  // Docker Collector 설치 전에는 컨테이너도 로그도 아직 받을 수 없다. 빈 구역 둘을 두면 가이드의 `수신 대기`와 같은 말을 세 번 했다.
  // 직접 연결한 앱의 로그는 설치와 무관하게 보인다.
  const hasLogs = row.capabilities.logs !== null && (!dockerInstalling || capabilityTargets(row.targets, 'logs').length > 0);
  const hasMonitors = row.targets.monitors.length > 0;

  const incident = issues.length > 0;
  const banner = incident ? [<IncidentBanners key="incidents" issues={issues} />] : [];
  const kpi = cells.length > 0 ? [<MetricStrip key="kpi" label="주요 지표" cells={cells} />] : [];
  const containers = row.containers !== null && (!dockerInstalling || row.targets.apps.length > 0) ? [{ key: 'containers', node: <ContainersSection row={row} onRetry={onRetry} /> }] : [];
  // 개요의 인프라는 120px 추세 네 칸 한 줄이다(요약). 기간 선택과 자세한 2×2 차트는 인프라 탭이고, 기간은 제목 옆 메타로 말한다.
  // 2×2 큰 차트를 두면 로그·업타임이 첫 화면 밖(y≈1190)으로 밀렸다(2026-12-18 데스크톱 점검).
  const trends = infra ? [{ key: 'infra', node: (
    <Section label="인프라 추세" title="인프라" meta="6시간" actions={<Link to={serverPath(row.server.id, 'infrastructure')} className={OPEN_LINK}>인프라 열기</Link>}>
      <InfraTrends hostId={infra.id} charts={metrics?.charts} loading={metricsLoading} error={metricsError} onRetry={retryMetrics}
        range="6h" incidents={monitorIncidents(row.server.id, row.targets.monitors)} showHeading={false} compact />
    </Section>
  ) }] : [];
  const dockerDays = historySummary(historySlots(dockerHistory.days));
  const dockerMeta = ['90일',
    !dockerHistory.loading && !dockerHistory.error && dockerDays.partialDays > 0 ? `일부 실패 ${dockerDays.partialDays}일` : null,
    !dockerHistory.loading && !dockerHistory.error && dockerDays.downDays > 0 ? `절반 이상 실패 ${dockerDays.downDays}일` : null,
  ].filter(Boolean).join(' · ');
  const logsUptime = hasLogs || hasMonitors || hasDockerHistory ? [{ key: 'logs-uptime', node: (
    <div className="@container">
      <div className={`grid gap-x-10 gap-y-section ${hasLogs && (hasMonitors || hasDockerHistory) ? '@5xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : ''}`}>
        {hasLogs && <RecentErrorLogs row={row} refreshToken={refreshToken} />}
        {(hasMonitors || hasDockerHistory) && <div className="space-y-section">
          {hasMonitors && <Uptime90 serverId={row.server.id} monitorIds={row.targets.monitors.map((monitor) => monitor.id)} refreshToken={refreshToken} />}
          {hasDockerHistory && <Section title="컨테이너 응답률" meta={dockerMeta}
            actions={<Link to={serverPath(row.server.id, 'containers')} className={OPEN_LINK}>컨테이너 열기</Link>}>
            <div className="border-t border-border pt-3">
              <UptimeOverview stats={[]} days={dockerHistory.days} loading={dockerHistory.loading && !dockerHistory.error} error={dockerHistory.error}
                retrying={dockerHistory.loading} onRetry={dockerHistory.retry} headingLevel="h3" summary={false} />
            </div>
          </Section>}
        </div>}
      </div>
    </div>
  ) }] : [];
  // 장애 우선 배치(DESIGN.md §4.7): 제목 없는 '지금 상태'(배너 → 지표 띠, 사이 16px, 뒤 40px)가 맨 위이고, 그 뒤는 상태와 상관없이
  // 컨테이너 → 로그·업타임 → 자원 추세다. 장애 컨테이너는 배너가 `컨테이너 보기`로 가리킨다. 장애일 때 컨테이너를 띠 앞에 두었더니
  // 제목 없는 띠가 컨테이너 표의 마지막 줄처럼 읽혔다(2026-12-20).
  const rest = [...containers, ...logsUptime, ...trends];
  // 보여 줄 것이 없으면(설치 전) 빈 구역이 간격만 한 번 더 만들지 않게 뺀다.
  const blocks = banner.length + kpi.length + rest.length === 0 ? [] : [{ key: 'body', node: (
    <NowBlock now={[...banner, ...kpi]}>
      {rest.length > 0 && <div className="flex flex-col gap-section">{rest.map(({ key, node }) => <div key={key} className="contents">{node}</div>)}</div>}
    </NowBlock>
  ) }];
  const connectionActions = isAdmin && (connectable.length > 0 || onInstallDocker) ? (
    <div className="flex flex-wrap gap-x-4">
      {connectable.map(({ key }) => <Link key={key} className={CONNECT_LINK} {...connectTo(key)}>{connectAction(key)}</Link>)}
      {onInstallDocker && <button type="button" className={CONNECT_LINK} onClick={onInstallDocker}>{DOCKER_INSTALL}</button>}
    </div>
  ) : null;
  const guide = setupGuide ? [{ key: 'guide', node: setupGuide(setupSettled ? connectionActions : undefined) }] : [];
  const connect = connectionActions && !setupSettled ? [{ key: 'connect', node: (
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
