import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, EmptyState, LoadErrorBanner, ResourceTable, Section, StatusLight, TimeRangePicker, type GlobalTimeRange } from '../../../components/common';
import { StatusShape } from '../../../components/common/StatusShape';
import { useInfraMetrics } from '../../../hooks/useInfra';
import { api, type LogServiceSummary } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { formatClock } from '../../../utils/incidentFormat';
import { formatCapacity, formatCores, formatThroughput } from '../../../utils/systemTransform';
import { connectAction, DOCKER_INSTALL } from '../../connections/connectCopy';
import { byContainerState, containerStateText, containerTone } from '../../docker/containerValues';
import { containerPath } from '../../docker/dockerPaths';
import { InfraTrends } from '../../infrastructure/components/InfraTrends';
import { WARNING_PCT } from '../../infrastructure/usage';
import { LEVEL_TEXT } from '../../logs/logLevelStyle';
import { environmentState } from '../../services/environmentState';
import { UptimeOverview } from '../../uptime/components/UptimeOverview';
import type { UptimeOverviewDay } from '../../uptime/historyDays';
import { appPath, CONNECT_STATE, SERVER_CAPABILITIES, serverPath, type ServerCapability } from '../serverPaths';
import { capabilityUnverified, type ServerRow } from '../serverStatus';
import { IncidentBanners } from './IncidentBanners';
import { AdminOnly, useIsAdmin } from '../../../contexts/AuthContext';
import { Server } from 'lucide-react';
import { Skeleton } from '../../../components/skeleton';

interface Kpi { label: string; value: ReactNode; unit?: string; note?: string; warn?: boolean }

/**
 * 주요 지표 띠: 테두리 하나에 칸을 세로선으로 나눈다(개요의 요약 띠와 같은 틀).
 * 기준을 넘은 칸은 색만이 아니라 라벨 옆 `▲ 확인 필요`로도 말한다(인프라 차트 머리와 같은 표시). 값과 단위는 한 덩어리로 줄을 바꾸지 않고,
 * 보조 글(코어 수, 용량)은 그 아래 자기 줄이다.
 * 한 줄로 펼칠지는 화면 폭이 아니라 띠가 놓인 자리의 폭으로 정한다(@container): 사이드바·확대에서도 칸 안의 값이 넘치지 않는다.
 * 좁으면 두 칸씩 놓고 칸 사이 선을 그리며, 홀수 개면 마지막 칸이 한 줄을 다 쓴다.
 */
function KpiStrip({ cells }: { cells: Kpi[] }) {
  return (
    <section aria-label="주요 지표" className="@container rounded-lg border border-border bg-surface">
      <div className="grid grid-cols-2 @3xl:flex @3xl:divide-x @3xl:divide-border">
        {cells.map((cell) => (
          <div key={cell.label} className="min-w-0 flex-1 border-border px-4.5 py-3.5 @max-3xl:even:border-l @max-3xl:[&:nth-child(n+3)]:border-t @max-3xl:last:odd:col-span-2">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-intra type-caption text-text-faint">{cell.label}{cell.warn && <StatusLight tone="warn" label="확인 필요" />}</p>
            <p className={`mt-label whitespace-nowrap type-kpi ${cell.warn ? 'text-attn-text' : 'text-text'}`}>{cell.value}<span className="type-caption text-text-faint">{cell.unit}</span></p>
            {cell.note && <p className="mt-intra whitespace-nowrap type-caption tabular-nums text-text-faint">{cell.note}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}

const CONTAINER_PREVIEW = 6;
/** 밑줄 글자 링크: 같은 화면의 `로그 열기`·`전체 보기`와 같은 모양이다. 밑줄 없는 본문 글자(`Button variant="text"`)는 조작으로 읽히지 않았다. */
const CONNECT_LINK = 'inline-flex min-h-11 cursor-pointer items-center type-body text-text link-underline sm:min-h-8';

function ContainersSection({ row, onRetry }: { row: ServerRow; onRetry: () => void }) {
  // 볼 것이 먼저다. 컨테이너 탭의 목록과 같은 순서(byContainerState)다.
  const all = [...row.targets.containers].sort(byContainerState);
  const running = all.filter((container) => containerTone(container) === 'healthy').length;
  // 설치 전에는 컨테이너가 없는지 아직 모른다(§4.7 모르는 것을 단정하지 않는다).
  const installing = row.targets.docker && environmentState(row.targets.docker) === 'install';
  const failed = row.containersUnknown;
  return (
    <Section label="컨테이너" title="컨테이너" meta={failed ? undefined : `${all.length} · 실행 중 ${running}`}
      actions={<Link to={serverPath(row.server.id, 'containers')} className="inline-flex min-h-11 items-center type-caption text-text-muted link-underline sm:min-h-0">전체 보기</Link>}>
      {failed ? <div className="border-t border-border pt-3"><LoadErrorBanner inline title="컨테이너를 불러오지 못했습니다" onRetry={onRetry} /></div>
        : all.length === 0 ? <p className="py-3 type-body text-text-muted">{installing ? '아직 받은 데이터 없음' : '발견한 컨테이너 없음'}</p> : (
        <ResourceTable rows={all.slice(0, CONTAINER_PREVIEW)} rowKey={(container) => container.key} ariaLabel="컨테이너 요약" columns={[
          { key: 'name', label: '컨테이너', className: '@2xl:w-48', render: (container) => (
            // 행의 주인공 이름은 자르지 않고 줄을 바꾼다(§4.5 글자 열).
            <span className="flex min-w-0 items-start gap-lead">
              <span className="flex h-5 shrink-0 items-center"><StatusShape tone={containerTone(container)} /></span>
              <Link data-row-link to={containerPath(row.server.id, container.key)} className="min-w-0 wrap-anywhere type-label text-text">{container.name}</Link>
            </span>
          ) },
          { key: 'image', label: '이미지', hideBelow: '@2xl', render: (container) => <span className="block wrap-anywhere font-mono type-caption text-text-faint">{container.image ?? '-'}</span> },
          { key: 'restarts', label: '재시작', className: 'w-20', align: 'right', render: (container) => (
            <span className={`tabular-nums ${(container.restartCount ?? 0) > 0 ? 'text-attn-text' : 'text-text-muted'}`}>{container.restartCount ?? 0}</span>
          ) },
          { key: 'state', label: '상태', className: 'w-28', render: (container) => {
            const [label, color] = containerStateText(container);
            return <span className={`type-label ${color}`}>{label}</span>;
          } },
        ]} />
      )}
    </Section>
  );
}

/**
 * 최근 오류 로그: 로그를 보내는 앱과 컨테이너마다 가장 최근의 오류(없으면 경고) 한 줄, 새것부터 다섯.
 * 레벨은 글자로 쓴다(색만으로 오류와 경고를 가르지 않는다). 줄 전체가 그 앱·컨테이너의 로그로 가고, 메시지는 두 줄까지 보인다.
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
  // 컨테이너 로그는 그 컨테이너의 로그 탭으로 간다. 목록에 없는 컨테이너(지워진 것)는 서버의 로그 탭으로 간다.
  const target = (s: LogServiceSummary) => {
    if (s.serviceId) return appPath(serverId, s.serviceId, 'logs');
    const container = row.targets.containers.find((candidate) => candidate.name === s.serviceName);
    return container ? `${containerPath(serverId, container.key)}?tab=logs&range=24h` : serverPath(serverId, 'logs');
  };
  return (
    <Section label="최근 오류 로그" title="최근 오류 로그" meta={summary ? `24시간 · ${errors}건` : undefined}
      actions={<Link to={serverPath(serverId, 'logs')} className="inline-flex min-h-11 items-center type-caption text-text-muted link-underline sm:min-h-0">로그 열기</Link>}>
      {summary === undefined ? <Skeleton className="h-24 rounded-md" label="최근 오류 로그 불러오는 중…" />
        : summary === null ? <div className="border-t border-border pt-3"><LoadErrorBanner inline title="로그를 불러오지 못했습니다" onRetry={() => { setSummary(undefined); setAttempt((n) => n + 1); }} /></div>
          // 한 번도 로그를 받지 않았으면 오류가 없는지 아직 모른다.
          : lines.length === 0 ? <p className="py-3 type-body text-text-muted">{summary.some((s) => s.lastReceivedAt) ? '24시간 오류·경고 없음' : '아직 받은 로그 없음'}</p> : (
            <ul className="@container border-t border-border">
              {lines.map((s) => (
                <li key={`${s.serviceId ?? s.agentId}-${s.serviceName}`} className="border-b border-border">
                  <Link to={target(s)}
                    className="grid grid-cols-[4rem_3rem_minmax(0,1fr)] gap-x-3 gap-y-intra px-3 cell font-mono type-caption-stack transition-[background-color] hover:bg-surface-hover @xl:grid-cols-[4rem_3rem_minmax(0,8rem)_minmax(0,1fr)]">
                    <span className="tabular-nums text-text-faint">{formatClock(s.latest!.createdAt, true)}</span>
                    <span className={LEVEL_TEXT[s.latest!.level] ?? 'text-text-muted'}>{s.latest!.level}</span>
                    <span className="min-w-0 wrap-anywhere text-text-muted">{s.serviceName}</span>
                    <span className="col-span-full line-clamp-2 wrap-anywhere text-text @xl:col-span-1">{s.latest!.message}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
    </Section>
  );
}

/**
 * 90일 업타임: 서버의 모니터들의 날마다 가장 낮은 업타임. 띠는 모니터 상세와 같은 UptimeOverview라 칸의 높이 문법(SLOT_CLASS)과
 * 머리글(`일부 실패 N일, 절반 이상 실패 N일`), 방향키로 날을 옮기는 조작이 같다.
 */
function Uptime90({ monitorIds, refreshToken }: { monitorIds: string[]; refreshToken: number }) {
  const [days, setDays] = useState<UptimeOverviewDay[]>([]);
  const [pct, setPct] = useState<number | undefined>();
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
      const values = histories.map((history) => history?.percentage).filter((value): value is number => value !== undefined);
      setPct(values.length ? Math.min(...values) : undefined);
    }, (cause: unknown) => { if (alive) setError(getErrorMessage(cause)); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [key, refreshToken, attempt, several, monitorIds.length]);
  return (
    <Section label="업타임 90일" title="업타임" meta={several ? '90일 · 모니터 중 최저' : '90일'}>
      <div className="border-t border-border pt-3">
        <UptimeOverview stats={[]} days={days} historyUptime={pct} loading={loading} error={error} headingLevel="h3"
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
  row: ServerRow; onInstallDocker?: () => void; onRetry: () => void; refreshToken?: number; setupGuide?: ReactNode; setupSettled?: boolean;
}) {
  const [range, setRange] = useState<GlobalTimeRange>('6h');
  const infra = row.targets.infrastructure;
  const { data: metrics, loading: metricsLoading, error: metricsError, retry: retryMetrics } = useInfraMetrics(infra?.id ?? '', range, refreshToken);

  // 연결은 데이터가 보일 자리(기능 탭)에서 시작한다. 개요는 그 탭으로 옮기면서 대화 상자를 열어 달라고만 한다(연결 진입점 정리 D2).
  // 연결·설치는 관리자 쓰기다. 읽기 전용 계정에게는 버튼 대신 관리자가 하면 보인다고 말한다(DESIGN §4.11).
  const isAdmin = useIsAdmin();
  const connectTo = (key: ServerCapability) => ({ to: serverPath(row.server.id, key), state: { [CONNECT_STATE]: true } });
  const unknown = (key: ServerCapability) => capabilityUnverified(row, key);
  const connected = SERVER_CAPABILITIES.filter(({ key }) => row.capabilities[key] !== null || unknown(key));
  // Docker 서버는 업타임 모니터 밖의 기능을 설정 가이드가 더한다(가이드가 수집 중인 기능도, 더할 기능도 말한다). 업타임 모니터는 Docker 기능이 아니다.
  const offeredByGuide = (key: ServerCapability) => key !== 'uptime' && Boolean(row.targets.docker);
  const connectable = SERVER_CAPABILITIES.filter(({ key }) => row.capabilities[key] === null && !unknown(key) && !offeredByGuide(key));

  if (connected.length === 0 && row.containers === null) {
    return (
      <EmptyState icon={Server} headingLevel="h2" title="아직 연결한 기능이 없습니다" description={isAdmin ? '업타임 모니터는 설치 없이 바로 추가할 수 있습니다. 다른 기능은 연결하면 API Key와 설정 예시를 받습니다.' : '관리자가 기능을 연결하면 여기에 보입니다.'}>
        <AdminOnly><div className="flex flex-wrap justify-center gap-2">
          <ButtonLink {...connectTo('uptime')}>{connectAction('uptime')}</ButtonLink>
          {SERVER_CAPABILITIES.filter(({ key }) => key !== 'uptime').map(({ key }) => (
            <ButtonLink key={key} variant="secondary" {...connectTo(key)}>{connectAction(key)}</ButtonLink>
          ))}
          {/* 설치 창을 여는 조작이라 버튼이다. */}
          {onInstallDocker && <Button variant="secondary" onClick={onInstallDocker}>{DOCKER_INSTALL}</Button>}
        </div></AdminOnly>
      </EmptyState>
    );
  }

  const info = metrics?.info;
  const cells: Kpi[] = [
    ...(row.cpu !== undefined ? [{ label: 'CPU', value: row.cpu.toFixed(0), unit: '%', note: info ? formatCores(info.cpu.cores) || undefined : undefined, warn: row.cpu >= WARNING_PCT }] : []),
    ...(row.memory !== undefined ? [{ label: '메모리', value: row.memory.toFixed(0), unit: '%', note: info ? formatCapacity(info.memory) || undefined : undefined, warn: row.memory >= WARNING_PCT }] : []),
    ...(row.disk !== undefined ? [{ label: '디스크', value: row.disk.toFixed(0), unit: '%', note: info ? formatCapacity(info.disk) || undefined : undefined, warn: row.disk >= WARNING_PCT }] : []),
    ...(info ? (() => {
      const inbound = formatThroughput(info.network.in);
      const outbound = formatThroughput(info.network.out);
      // 큰 숫자가 수신인지 합계인지 헷갈리지 않게 숫자 앞에 `수신`을, 옆에 `송신`을 쓴다(이전: `3.20 MB/s` 아래 `↓ 수신 · ↑ 1.40 MB/s`).
      return [{ label: '네트워크', value: <><span className="type-caption text-text-faint">수신 </span>{inbound.value}</>, unit: ` ${inbound.unit}`, note: `송신 ${outbound.value} ${outbound.unit}` }];
    })() : []),
    // 서버 업타임은 가장 낮은 모니터의 값이다(서버 상태가 가장 나쁜 대상을 따르는 것과 같다). 모니터가 여럿이면 그렇다고 적는다.
    ...(row.uptime !== undefined ? [{ label: '업타임 · 24시간', value: row.uptime.toFixed(2), unit: '%',
      note: row.targets.monitors.length > 1 ? `모니터 ${row.targets.monitors.length}개 중 최저` : '모니터 1개' }] : []),
  ];
  // 이전에 불러온 대상 목록의 장애를 지금의 장애처럼 띄우지 않는다.
  const issues = row.issues.filter((issue) => issue.state === 'error' && !(issue.kind === 'monitor' && unknown('uptime'))).slice(0, 3);
  const hasLogs = row.capabilities.logs !== null;
  const hasMonitors = row.targets.monitors.length > 0;

  const guide = setupGuide ? [{ key: 'guide', node: setupGuide }] : [];
  const incident = issues.length > 0;
  const banner = incident ? [{ key: 'incidents', node: <IncidentBanners issues={issues} /> }] : [];
  const kpi = cells.length > 0 ? [{ key: 'kpi', node: <KpiStrip cells={cells} /> }] : [];
  const containers = row.containers !== null ? [{ key: 'containers', node: <ContainersSection row={row} onRetry={onRetry} /> }] : [];
  // 기간은 그것이 거는 차트 묶음의 머리에 둔다(인프라 탭과 같은 자리). 상단 줄에 두면 탭을 바꿀 때 같은 조작이 자리를 옮겼다.
  const trends = infra ? [{ key: 'infra', node: (
    <Section label="인프라 추세" title="인프라" actions={<TimeRangePicker value={range} onChange={setRange} />}>
      <InfraTrends hostId={infra.id} charts={metrics?.charts} loading={metricsLoading} error={metricsError} onRetry={retryMetrics} range={range} showHeading={false} />
    </Section>
  ) }] : [];
  const logsUptime = hasLogs || hasMonitors ? [{ key: 'logs-uptime', node: (
    // 3:2는 두 섹션이 다 있을 때만이다. 하나뿐이면 전체 폭을 쓴다(`로그 열기`가 화면 가운데에 떠 있었다). 나란히 놓을지는 놓인 자리의 폭으로 정한다.
    <div className="@container">
      <div className={`grid gap-x-10 gap-y-section ${hasLogs && hasMonitors ? '@5xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : ''}`}>
        {hasLogs && <RecentErrorLogs row={row} refreshToken={refreshToken} />}
        {hasMonitors && <Uptime90 monitorIds={row.targets.monitors.map((monitor) => monitor.id)} refreshToken={refreshToken} />}
      </div>
    </div>
  ) }] : [];
  // 장애 우선 배치(DESIGN.md §4.7): 장애가 있으면 배너 → 컨테이너(장애 행과 재시작) → 자원 띠 → 로그·업타임 → 자원 추세다.
  // 원인을 확인할 로그와 업타임이 네 장의 자원 차트 뒤(휴대폰 y≈2350)로 밀리지 않는다. 정상이면 자원 요약이 먼저다.
  const blocks = incident ? [...banner, ...containers, ...kpi, ...logsUptime, ...trends] : [...kpi, ...containers, ...trends, ...logsUptime];
  const connect = isAdmin && (connectable.length > 0 || onInstallDocker) ? [{ key: 'connect', node: (
    <section aria-labelledby="server-connectable" className="space-y-label">
      <h2 id="server-connectable" className="type-section-title text-text">연결할 수 있는 기능</h2>
      <div className="flex flex-wrap gap-x-4">
        {connectable.map(({ key }) => <Link key={key} className={CONNECT_LINK} {...connectTo(key)}>{connectAction(key)}</Link>)}
        {onInstallDocker && <button type="button" className={CONNECT_LINK} onClick={onInstallDocker}>{DOCKER_INSTALL}</button>}
      </div>
    </section>
  ) }] : [];
  const ordered = setupSettled ? [...blocks, ...guide, ...connect] : [...guide, ...blocks, ...connect];

  return (
    <div className="flex flex-col gap-section">
      {ordered.map(({ key, node }) => <div key={key} className="contents">{node}</div>)}
    </div>
  );
}
