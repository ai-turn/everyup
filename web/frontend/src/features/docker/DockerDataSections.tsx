import type { MomentTarget } from '../../components/charts';
import type { ChartIncident } from '../../components/charts/incidentSpans';
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTimeRange } from '../../hooks/useTimeRange';
import { ButtonLink, ContainerName, DetailMeta, EmptyState, ListSkeleton, ListViewToggle, LoadErrorBanner, NoValue, ResourceTable, ResourceTableSkeleton, Section, StatusLight, TabRangePicker, Tooltip, withRange, type GlobalTimeRange } from '../../components/common';
import { staleClass, useHeldQuery } from '../../hooks/useHeldQuery';
import { useInfraMetrics } from '../../hooks/useInfra';
import { useListView } from '../../hooks/useListView';
import { useRetentionNote } from '../../hooks/useRetentionNote';
import { windowOf } from '../../components/common/timeRange';
import { api, type AgentServiceFlat, type ApiRequestStatusSummary, type InfrastructureResource } from '../../services/api';
import { formatDateTime, withUnit } from '../../utils/incidentFormat';
import { alertRulesPath } from '../alerts/alertTarget';
import { causeSeries, type PanelStatus } from '../servers/serverStatus';
import { InfraCauseLink } from '../infrastructure/components/InfraCauseLink';
import { AgentServiceRequestTrends } from '../api-requests/ServiceRequestTrends';
import { ATTENTION_ERROR_RATE, errorRateText, fewRequestsText } from '../api-requests/requestInsights';
import { useRequestWindow } from '../api-requests/useRequestQuery';
import { InfraTrends } from '../infrastructure/components/InfraTrends';
import { LogServiceOverview } from '../logs/components/LogServiceOverview';
import { logScopeKey, withLogSummaries } from '../logs/logServiceRows';
import { containerPath } from './dockerPaths';
import { Bell, ChartLine, Gauge, ScrollText } from 'lucide-react';

// 서버 탭 안에서 Docker Collector가 수집한 데이터를 그리는 구역들(ADR 0012). 옛 Docker 환경 화면의 인프라·로그·API 요청 탭과 같다.
// 값이 없는 까닭은 셋이다(DESIGN.md §2.8): 불러오는 중(자리 표시 + role=status), 실패(다시 시도), 받은 것이 없음(안내).

/**
 * Docker Collector가 수집한 호스트 메트릭. 일반 서버의 인프라 탭과 같은 상태 줄(상태 · 마지막 수신 | 알림 규칙)과 2×2 추세다
 * (DESIGN.md §4.7). 수치 타일만 두면 같은 이름의 탭이 서버 종류에 따라 다른 화면이었다. 키·이동·연결 중지는 서버 머리말의 Docker 조작이다.
 */
export function DockerHostInfra({ resource, status, refreshKey, incidents, moment }: { moment: MomentTarget; resource: InfrastructureResource; status: PanelStatus; refreshKey: number; incidents?: ChartIncident[] }) {
  // 기간은 주소(range)에 둔다(일반 서버의 인프라 탭과 같다).
  const { range } = useTimeRange();
  const { data, loading, error, retry } = useInfraMetrics(resource.id, range, refreshKey);
  const causeChart = causeSeries(resource, status);
  return (
    <div className="page-stack">
      <h2 className="sr-only">인프라</h2>
      <DetailMeta status={<>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <StatusLight tone={status.tone} label={status.label} />
          {causeChart ? <InfraCauseLink chart={causeChart}>{status.detail}</InfraCauseLink> : status.detail && <span>{status.detail}</span>}
          {!status.stale && resource.lastSeenAt && <span className="tabular-nums">마지막 수신 {formatDateTime(resource.lastSeenAt)}</span>}
        </span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-lead max-sm:w-full">
          <div className="min-w-0 empty:hidden max-sm:mr-auto"><TabRangePicker long /></div>
          <ButtonLink collapseLabel variant="secondary" to={alertRulesPath({ kind: 'infrastructure', resourceId: resource.id })}><Bell />알림 규칙</ButtonLink>
        </div>
      </>} />
      <InfraTrends target={moment} incidents={incidents} hostId={resource.id} charts={data?.charts} loading={loading} range={range} error={error} onRetry={retry} showHeading={false}
        empty={<EmptyState icon={Gauge} headingLevel="h2" title="아직 수집된 인프라 데이터가 없습니다" description="Docker Collector가 데이터를 보내면 CPU, 메모리, 디스크, 네트워크가 여기에 표시됩니다." />} />
    </div>
  );
}

const NO_SPAN = [Infinity, Infinity] as const;

/** 고른 시간의 컨테이너 로그 요약과 반복 패턴. 패턴은 보조 정보라 그것만 실패하면 요약은 그대로 그린다. */
export function DockerLogsSection({ serverId, agentId, containers, refreshKey, range, sayRetention, onRetryContainers }: {
  serverId: string; agentId: string; containers: AgentServiceFlat[]; refreshKey: number; range: GlobalTimeRange;
  /** 보관 기간보다 오래된 시간이면 이유를 말한다. 위에 앱의 로그가 있으면 그쪽이 말한다. */
  sayRetention: boolean;
  /** 컨테이너 목록을 불러오지 못했을 때만 준다. 이전 목록도 없으면 로그가 없다고 하지 않고 다시 시도를 보인다. */
  onRetryContainers?: () => void;
}) {
  const { view, setView, returnTo } = useListView();
  const load = useCallback(async () => {
    const [summaries, patterns] = await Promise.all([api.getLogSummary(serverId, range), api.getLogPatterns({ agentId, limit: 50, range }).catch(() => null)]);
    return { summaries: summaries ?? [], patterns: patterns ?? null, range, span: windowOf(range) };
  }, [serverId, agentId, range]);
  const { data, stale, error, retry, retrying } = useHeldQuery(load, `${serverId}/${agentId}`, range, refreshKey);
  const first = data && Math.min(...data.summaries.flatMap(({ buckets }) => buckets.map(({ time }) => Date.parse(time))));
  const retention = useRetentionNote('logs', data?.span ?? NO_SPAN, first !== null && Number.isFinite(first) ? first : undefined);
  const overview = useMemo(() => data && withLogSummaries(
    containers.map((service) => ({
      key: logScopeKey({ agentId, serviceName: service.name }),
      name: service.name,
      container: true,
      subtitle: service.runtime ?? service.checkType,
      to: withRange(`${containerPath(serverId, service.key)}?tab=logs`, data.range),
    })),
    data.summaries,
    data.patterns ?? [],
  ), [data, containers, agentId, serverId]);
  // 컨테이너가 없으면(설치 전) 열 이름만 남은 표 대신 기다리는 것을 말한다.
  if (containers.length === 0 && onRetryContainers) return <LoadErrorBanner inline title="컨테이너 목록을 불러오지 못했습니다" onRetry={onRetryContainers} />;
  if (containers.length === 0) return <EmptyState icon={ScrollText} title="아직 수집된 컨테이너 로그가 없습니다" description="Docker Collector가 컨테이너를 감지하면 로그가 여기에 표시됩니다." headingLevel="h2" />;
  if (!data || !overview) {
    if (error) return <LoadErrorBanner inline title="컨테이너 로그 요약을 불러오지 못했습니다" message={error} onRetry={retry} retrying={retrying} />;
    return <ListSkeleton label="컨테이너 로그 요약" view={view} />;
  }
  return (
    <div className="space-y-heading">
      {error && <LoadErrorBanner role="status" title="컨테이너 로그 요약을 새로 불러오지 못했습니다" message={`이전에 불러온 정보입니다. ${error}`} onRetry={retry} retrying={retrying} />}
      <div aria-busy={stale} className={staleClass(stale)}><LogServiceOverview rows={overview.rows} patterns={data.patterns === null ? null : overview.patterns} range={data.range} span={data.span} view={view} returnTo={returnTo}
        description={sayRetention ? retention?.text : undefined}
        title="컨테이너 로그" noun="컨테이너" meta={`컨테이너 ${overview.rows.length}개`} onRetryPatterns={retry} viewToggle={<ListViewToggle view={view} onChange={setView} />} /></div>
    </div>
  );
}

/**
 * 모든 컨테이너의 요청을 합친 추이(eBPF Observer). 기간은 탭의 범위 줄이 정한다(카드 머리에는 합계만).
 * 아래에 컨테이너별 요청 표를 둔다: 차트 하나로 끝나 아래 절반이 비었고, 어느 컨테이너의 요청인지 볼 길이 없었다(2026-12-19).
 */
export function DockerRequestsSection({ agentId, serverId, containers, refreshKey, range }: {
  agentId: string; refreshKey: number; range: GlobalTimeRange;
  /** 둘 다 있으면 컨테이너별 요청 표를 그린다. */
  serverId?: string; containers?: AgentServiceFlat[];
}) {
  return (
    <div className="space-y-section">
      <AgentServiceRequestTrends agentId={agentId} refreshKey={refreshKey} range={range}
        empty={<EmptyState icon={ChartLine} title="최근 요청이 없습니다" description="컨테이너가 요청을 받으면 추이가 여기에 표시됩니다." headingLevel="h2" />} />
      {serverId && containers && containers.length > 0 && <ContainerRequestTable agentId={agentId} serverId={serverId} containers={containers} refreshKey={refreshKey} range={range} />}
    </div>
  );
}

interface ContainerRequestRow { service: AgentServiceFlat; summary: ApiRequestStatusSummary; count: number }

/** 컨테이너별 요청 수·오류율·p95. 오류 많은 순이고, 기간 안에 요청이 없던 컨테이너는 뺀다. 행을 누르면 그 컨테이너의 API 요청 탭이다. */
function ContainerRequestTable({ agentId, serverId, containers, refreshKey, range }: {
  agentId: string; serverId: string; containers: AgentServiceFlat[]; refreshKey: number; range: GlobalTimeRange;
}) {
  const window = useRequestWindow(range, refreshKey);
  const load = useCallback(async () => {
    // ponytail: 컨테이너마다 요약 한 번씩 부른다. 컨테이너가 수십 개가 되면 서버에 컨테이너별 집계 API를 둔다.
    const rows = await Promise.all(containers.map(async (service): Promise<ContainerRequestRow> => {
      const summary = await api.getRequestStatusSummary(agentId, service.key, window);
      return { service, summary, count: summary.count2xx + summary.count3xx + summary.count4xx + summary.count5xx + summary.countOther };
    }));
    return { range, rows: rows.filter((row) => row.count > 0).sort((a, b) => b.summary.errorCount - a.summary.errorCount || b.count - a.count) };
  }, [agentId, containers, window, range]);
  const { data: held, stale, error, retry, retrying } = useHeldQuery(load, agentId, range);
  const rows = held?.rows;
  const failure = error !== null && <LoadErrorBanner inline title={held ? '최신 컨테이너별 요청을 불러오지 못했습니다' : '컨테이너별 요청을 불러오지 못했습니다'} message={held ? '이전에 불러온 정보입니다.' : error} retryLabel="컨테이너별 요청 다시 불러오기" onRetry={retry} retrying={retrying} />;

  const body = () => {
    if (!held && failure) return failure;
    if (!rows) return <ResourceTableSkeleton label="컨테이너별 요청" />;
    return <div className="space-y-label">{failure}<div aria-busy={stale} className={staleClass(stale)}><ResourceTable rows={rows} rowKey={(row) => row.service.key} ariaLabel="컨테이너별 요청 표" columns={[
      { key: 'name', label: '컨테이너', render: (row) => <Tooltip content={row.service.name} overflow><Link to={withRange(`${containerPath(serverId, row.service.key)}?tab=requests`, held.range)} data-row-link className="block wrap-anywhere font-medium text-text"><ContainerName name={row.service.name} /></Link></Tooltip> },
      { key: 'count', label: '요청', className: 'w-20', align: 'right', render: (row) => <span className="text-text">{row.count.toLocaleString()}</span> },
      // 요청이 적으면 오류율 대신 건수다(`1건 중 1건 실패`, 상태 줄과 같은 기준).
      { key: 'errors', label: '오류율', className: 'w-36', align: 'right', render: (row) => {
        const few = fewRequestsText(row.count, row.summary.errorCount);
        const rate = (row.summary.errorCount / row.count) * 100;
        // Endpoint 표와 같은 기준(20%)이다. 요청이 적으면 비율로 판단하지 않으므로 중립이다.
        return <span className={few === null && rate >= ATTENTION_ERROR_RATE ? 'text-crit-text' : 'text-text'}>{few ?? errorRateText(row.summary.errorCount, row.count)}</span>;
      } },
      { key: 'p95', label: 'p95', className: 'w-24', align: 'right', hideBelow: '@xl', render: (row) => row.summary.timed > 0
        ? <span className="text-text">{withUnit(row.summary.p95.toLocaleString(), 'ms')}</span> : <NoValue reason="측정하지 않음" /> },
    ]} /></div></div>;
  };
  // 요청이 있는 컨테이너가 없으면 위 차트의 빈 상태가 말한다.
  if (rows && rows.length === 0 && !failure) return null;
  return <Section title="컨테이너별 요청" meta={rows && !stale ? `${rows.length}개, 오류 많은 순` : undefined}>{body()}</Section>;
}
