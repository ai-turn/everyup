import { AgentEventRows } from '../uptime/components/AgentFailureHistory';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { CELL_SECONDARY, ContainerName, EmptyState, FilterChips, List, ListMore, ListRow, ListViewToggle, LoadErrorBanner, NoValue, ResourceCardHeader, ResourceTable, Section, Tooltip, Truncate } from '../../components/common';
import { ResolvedMark, StatusShape } from '../../components/common/StatusShape';
import { useKeptState } from '../../hooks/useKeptState';
import { useListView } from '../../hooks/useListView';
import { api, type AgentEvent, type AgentIncident, type AgentServiceFlat, type OtelServiceMetric } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatDuration, formatIncidentTime } from '../../utils/incidentFormat';
import { AgentCheckHistoryBar } from '../uptime/components/AgentCheckHistoryBar';
import { DockerUptimeStatus } from '../uptime/components/DockerUptimeStatus';
import { IncidentBanners } from '../servers/components/IncidentBanners';
import { serverPath } from '../servers/serverPaths';
import { runtimeLabel } from '../services/runtimeLabels';
import type { TargetIssue } from '../servers/serverStatus';
import { containerPath } from './dockerPaths';
import { byContainerState, containerCounts, containerTone, containerLatency, containerStatusCode, deployEvent, formatMetricValue, metricLabel, NO_LATENCY, NO_STATUS_CODE } from './containerValues';
import { Container } from 'lucide-react';
import { ContainerRestarts, RESTART_LABEL } from './ContainerRestarts';
import { containerStatusColumns } from './containerColumns';
import { stateChipOptions } from '../servers/serverStatus';
import { Skeleton } from '../../components/skeleton';

/** 컨테이너의 둘째 줄: 감지한 언어 런타임(`Node.js`), 모르면 검사 방식(`HTTP`). 컨테이너 상세의 Runtime과 같은 이름이다. */
const kindLabel = (service: Pick<AgentServiceFlat, 'runtime' | 'checkType'>) => runtimeLabel(service.runtime) || service.checkType.toUpperCase();

/** 부가 정보 하나의 상태: undefined는 불러오는 중, null은 실패, 배열은 받은 것(빈 배열은 정말 없음). 셋을 한 모양으로 뭉치지 않는다(§2.8). */
type Loaded<T> = T | null | undefined;

/** 두 기록은 30일 치를 받아 다섯 건을 먼저 보이고 나머지는 펼친다. LIMIT는 백엔드가 주는 최대 건수다. */
const HISTORY_DAYS = 30;
const HISTORY_PREVIEW = 5;
const HISTORY_LIMIT = 100;
const DEPLOY_LIMIT = 500;

const METRIC_FAILED = '확인 불가';

/** 컨테이너 하나의 카드. 링크의 이름은 컨테이너 이름과 상태다(카드 전체 글자를 읽지 않고, 상태를 빼지도 않는다). */
function ContainerCard({ serverId, service, metric, metricsFailed, returnTo }: { serverId: string; service: AgentServiceFlat; metric?: OtelServiceMetric; metricsFailed: boolean; returnTo: string }) {
  const nameId = useId();
  const statusId = useId();
  const latency = containerLatency(service);
  const statusCode = containerStatusCode(service);
  // 카드는 링크 하나라 안쪽에 Tab 지점(툴팁)을 두지 않는다. `-`의 뜻은 화면 낭독기에만 글로 준다.
  const empty = (reason: string) => <NoValue focusable={false} className="text-text-faint" reason={reason} />;
  return (
    <Tooltip content={service.name} overflow><Link to={containerPath(serverId, service.key)} state={{ returnTo }} aria-labelledby={`${nameId} ${statusId}`}
      data-layout-card
      className="card-interactive surface-card p-5 flex flex-col gap-heading">
      <ResourceCardHeader
        title={<h3 id={nameId} className="wrap-anywhere type-card-title text-text"><ContainerName name={service.name} /></h3>}
        subtitle={kindLabel(service)}
        status={<span id={statusId} className="flex"><DockerUptimeStatus service={service} /></span>}
      />
      <dl className="grid grid-cols-3 gap-3 type-control">
        <div className="min-w-0 space-y-intra">
          <dt className="type-caption text-text-faint">{RESTART_LABEL}</dt>
          <dd className="font-medium"><ContainerRestarts service={service} /></dd>
        </div>
        <div className="min-w-0 space-y-intra">
          <dt className="type-caption text-text-faint">응답 시간</dt>
          <dd className="font-medium tabular-nums text-text">{latency ?? empty(NO_LATENCY(service))}</dd>
        </div>
        <div className="min-w-0 space-y-intra">
          <dt className="type-caption text-text-faint">상태 코드</dt>
          <dd className="font-medium tabular-nums text-text">{statusCode ?? empty(NO_STATUS_CODE)}</dd>
        </div>
        {(metric || metricsFailed) && (
          <div className="min-w-0 space-y-intra">
            <dt className="type-caption text-text-faint">{metric ? <Tooltip content={metric.metricName}><span className="block truncate">{metricLabel(metric.metricName)}</span></Tooltip> : '메트릭'}</dt>
            <dd className="font-medium tabular-nums text-text">{metric ? formatMetricValue(metric.value, metric.unit) : <span className="text-text-faint">{METRIC_FAILED}</span>}</dd>
          </div>
        )}
      </dl>
      {/* 응답 없는 까닭(lastError)은 탭 위 장애 배너 한 곳에만 쓴다. 카드에도 쓰면 머리말·배너·카드에서 같은 문장을 세 번 읽었다. */}
    </Link></Tooltip>
  );
}

/** 부가 정보 구역의 본문: 불러오는 중이면 자리 표시, 실패면 다시 시도, 없으면 한 줄, 있으면 내용. */
function SideState<T>({ value, error, label, failTitle, empty, onRetry, children }: {
  value: Loaded<T[]>; error: string; label: string; failTitle: string; empty: string; onRetry: () => void; children: (rows: T[]) => ReactNode;
}) {
  if (value === undefined) return <Skeleton className="h-24 rounded-md" label={`${label} 불러오는 중…`} />;
  if (value === null) return <LoadErrorBanner inline title={failTitle} message={error} onRetry={onRetry} />;
  if (value.length === 0) return <p className="py-3 type-body text-text-muted">{empty}</p>;
  return <>{children(value)}</>;
}

/** 다섯 건을 먼저 보이고 나머지는 펼친다. */
function Preview<T>({ rows, noun, children }: { rows: T[]; noun: string; children: (rows: T[]) => ReactNode }) {
  const [all, setAll] = useKeptState(noun, false);
  return <>
    {children(all ? rows : rows.slice(0, HISTORY_PREVIEW))}
    {rows.length > HISTORY_PREVIEW && (
      <div className="list-more max-w-180">
        <ListMore expanded={all} onToggle={() => setAll((value) => !value)} label={all ? '접기' : `${noun} ${rows.length - HISTORY_PREVIEW}건 더 보기`} />
      </div>
    )}
  </>;
}

/** 부가 정보 하나를 불러온다. 다시 불러오는 동안에는 이전 값을 두고, 실패하면 null이다. */
function useSide<T>(load: () => Promise<T[] | null | undefined>, key: string) {
  const [value, setValue] = useState<Loaded<T[]>>(undefined);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    load().then((rows) => { if (alive) setValue(rows ?? []); }, (cause: unknown) => { if (alive) { setValue(null); setError(getErrorMessage(cause)); } });
    return () => { alive = false; };
  }, [key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps -- load는 key로 정해지는 호출이다.
  return { value, error, retry: () => { setValue(undefined); setAttempt((n) => n + 1); } };
}

interface DockerContainersPanelProps {
  serverId: string;
  agentId: string;
  containers: AgentServiceFlat[];
  /** 지금 장애인 컨테이너(서버 행의 issues). 배너 문장은 서버 머리말의 원인과 같다. */
  issues: TargetIssue[];
  /** 컨테이너 목록을 불러오지 못했다. 0개가 아니라 확인 불가다. */
  failed: boolean;
  /** Docker Collector를 아직 설치하지 않았다. 컨테이너가 없는지 아직 모른다. */
  installing: boolean;
  onRetry: () => void;
  /** 머리말의 새로고침과 30초 자동 갱신마다 오른다. 장애 이력·배포 이력·90일 기록·대표 메트릭도 함께 다시 불러온다. */
  refreshToken: number;
}

/**
 * 서버의 컨테이너 탭(ADR 0012). 옛 Docker 환경 개요의 본문이다: 진행 중 장애, 컨테이너 목록, 90일 체크 기록, 장애 이력과 배포 이력.
 * 장애 이력·배포 이력·대표 메트릭은 부가 정보라 각자 실패해도 목록은 그대로다. 실패는 그 구역에서 다시 시도한다.
 */
export function DockerContainersPanel({ serverId, agentId, containers, issues, failed, installing, onRetry, refreshToken }: DockerContainersPanelProps) {
  const { view, setView, returnTo } = useListView();
  const key = `${agentId}:${refreshToken}`;
  const incidents = useSide<AgentIncident>(() => api.getAgentIncidents(agentId, HISTORY_DAYS, HISTORY_LIMIT), key);
  // 서버는 오래된 것부터 준다(차트의 순서). 목록은 새것부터다. 배포는 어느 이미지에서 바뀌었는지까지 적는다.
  const deploys = useSide<AgentEvent>(() => api.getAgentDeploys(agentId, { from: new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString() })
    .then((rows) => (rows ?? []).map((event) => ({ ...event, message: deployEvent(event).detail })).reverse()), key);
  const metrics = useSide<OtelServiceMetric>(() => view === 'card' ? api.getAgentServiceMetrics(agentId) : Promise.resolve([]), `${key}:${view}`);
  const metricOf = Object.fromEntries((metrics.value ?? []).map((m) => [m.serviceName, m]));
  const metricsFailed = metrics.value === null;
  const to = (key: string) => containerPath(serverId, key);
  const [search, setSearch] = useLiveSearchParams();
  const options = stateChipOptions(containers.map(containerTone));
  const showFilter = containers.length > 10 || search.has('status');
  const status = options.find(option => option.value === search.get('status'))?.value ?? null;
  const sorted = containers.filter(container => !status || containerTone(container) === status).sort(byContainerState);
  const shown = !failed && containers.length > 0;

  // 배너가 말하는 진행 중 장애는 이력에서 뺀다. 점검 중이거나 상태를 몰라 배너에 없는 것은 남는다.
  const past = incidents.value?.filter((incident) => !incident.active || !issues.some((issue) => issue.id === incident.key));
  const countMeta = (value: Loaded<unknown[]>, count: number, limit: number) => value ? `${HISTORY_DAYS}일 · ${count}건${value.length >= limit ? ' 이상' : ''}` : `${HISTORY_DAYS}일`;

  return (
    <div className="@container space-y-section">
      <IncidentBanners issues={issues} limit={1} />

      <Section title="컨테이너" meta={shown ? containerCounts(containers) : undefined} actions={shown && <ListViewToggle view={view} onChange={setView} />}>
        {shown && showFilter && <div className="mb-6 border-b border-border"><FilterChips variant="tabs" ariaLabel="컨테이너 상태 필터" value={status}
          total={containers.length} options={options} onChange={next => setSearch(previous => {
            const params = new URLSearchParams(previous);
            if (next) params.set('status', next);
            else params.delete('status');
            return params;
          }, { replace: true, preventScrollReset: true })} /></div>}
        {failed ? (
          <LoadErrorBanner inline title="컨테이너를 불러오지 못했습니다" onRetry={onRetry} />
        ) : containers.length === 0 ? (
          installing ? <p className="py-3 type-body text-text-muted">Docker Collector를 설치하면 컨테이너가 표시됩니다.</p>
            : <EmptyState icon={Container} title="컨테이너가 없습니다" description="Docker Collector가 실행 중인 컨테이너를 감지하면 여기에 표시됩니다."
              action={{ to: serverPath(serverId), label: '설정 가이드 보기' }} />
        ) : sorted.length === 0 ? <p className="py-3 type-body text-text-muted">조건에 맞는 컨테이너가 없습니다</p> : view === 'grid' ? (
          <ResourceTable rows={sorted} rowKey={(row) => row.key} ariaLabel="컨테이너 표" columns={[
            { key: 'name', label: '컨테이너', className: '@4xl:w-76', render: (row) => <div className="min-w-0">
              <Tooltip content={row.name} overflow><Link to={to(row.key)} state={{ returnTo }} data-row-link className="block wrap-anywhere font-medium text-text"><ContainerName name={row.name} /></Link></Tooltip>
              {row.image && <Truncate as="p" text={row.image} className={`${CELL_SECONDARY} font-mono text-text-muted`} />}
              {row.endpoint && <Truncate as="p" text={row.endpoint} className={`${CELL_SECONDARY} font-mono text-text-muted @4xl:hidden`} />}
              <p className={`${CELL_SECONDARY} tabular-nums text-text-muted @2xl:hidden`}>
                상태 코드 {containerStatusCode(row) ?? <NoValue focusable={false} reason={NO_STATUS_CODE} />} · 응답 시간 {containerLatency(row) ?? <NoValue focusable={false} reason={NO_LATENCY(row)} />}
              </p>
            </div> },
            ...containerStatusColumns<AgentServiceFlat>(row => row, row => <DockerUptimeStatus service={row} />),
            { key: 'code', label: '상태 코드', className: 'w-24', hideBelow: '@2xl', align: 'right', render: (row) => <span className="tabular-nums">{containerStatusCode(row) ?? <NoValue reason={NO_STATUS_CODE} />}</span> },
            { key: 'latency', label: '응답 시간', className: 'w-28', hideBelow: '@2xl', align: 'right', render: (row) => <span className="tabular-nums">{containerLatency(row) ?? <NoValue reason={NO_LATENCY(row)} />}</span> },
            { key: 'endpoint', label: '체크 주소', hideBelow: '@4xl', render: row => row.endpoint
              ? <Truncate text={row.endpoint} className="block font-mono text-xs/5 text-text-muted" />
              : <NoValue reason="Docker 상태 체크는 주소가 없습니다" /> },
          ]} />
        ) : (
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @6xl:grid-cols-3">
            {sorted.map((service) => <ContainerCard key={service.key} serverId={serverId} service={service} metric={metricOf[service.name]} metricsFailed={metricsFailed} returnTo={returnTo} />)}
          </div>
        )}
      </Section>

      {shown && <>
        {/* 90일 체크 기록은 낮고 넓은 막대라 폭 전체 한 줄이다. */}
        <AgentCheckHistoryBar agentId={agentId} refreshKey={refreshToken} />

        {/* 장애 이력 | 배포 이력: 카드 없이 제목과 간격으로 나눈 두 구역(DESIGN.md §3.1). 놓인 자리의 폭으로 나란히 둔다. */}
        <div className="grid grid-cols-1 gap-x-10 gap-y-section @4xl:grid-cols-2">
          <Section title="장애 이력" meta={countMeta(incidents.value, past?.length ?? 0, HISTORY_LIMIT)}>
            <SideState value={incidents.value && past} error={incidents.error} label="장애 이력" failTitle="장애 이력을 불러오지 못했습니다" empty={`${incidents.value?.length ? '진행 중인 장애 외에는 ' : ''}30일 동안 장애 없음`} onRetry={incidents.retry}>
              {(rows) => <Preview rows={rows} noun="장애">{(shownRows) => (
                <List>
                  {shownRows.map((incident) => (
                    <ListRow
                      key={`${incident.key}-${incident.startedAt}`}
                      to={to(incident.key)}
                      marker={incident.active ? <StatusShape tone="error" size={8} /> : <ResolvedMark size={8} />}
                      title={<ContainerName name={incident.serviceName} wrap />}
                      detail={`${formatIncidentTime(incident.startedAt)} 시작 · ${formatDuration(incident.durationSec)}`}
                      detailSize="caption"
                      trailing={<span className={incident.active ? 'text-crit-text' : 'text-text-muted'}>{incident.active ? '진행 중' : '복구'}</span>}
                    />
                  ))}
                </List>
              )}</Preview>}
            </SideState>
          </Section>
          <Section title="배포 이력" meta={countMeta(deploys.value, deploys.value?.length ?? 0, DEPLOY_LIMIT)}>
            <SideState value={deploys.value} error={deploys.error} label="배포 이력" failTitle="배포 이력을 불러오지 못했습니다" empty="30일 동안 배포 없음" onRetry={deploys.retry}>
              {(rows) => <Preview rows={rows} noun="배포">{(shownRows) => <AgentEventRows events={shownRows} target={(event) => {
                const container = containers.find((item) => item.key === event.targetKey)
                  ?? containers.find((item) => item.name === event.serviceName);
                return container ? { name: container.name, to: to(container.key) }
                  : event.serviceName ? { name: event.serviceName } : undefined;
              }} />}</Preview>}
            </SideState>
          </Section>
        </div>
      </>}
    </div>
  );
}
