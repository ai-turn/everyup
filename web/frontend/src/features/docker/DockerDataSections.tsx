import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ListViewToggle, LoadErrorBanner, ResourceTable, Truncate } from '../../components/common';
import { useInfraMetrics } from '../../hooks/useInfra';
import { useListView } from '../../hooks/useListView';
import { api, type AgentServiceFlat, type LogPattern, type LogServiceSummary, type OtelServiceMetric } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { AgentServiceRequestTrends } from '../api-requests/ServiceRequestTrends';
import { InfraGauges } from '../infrastructure/components/InfraGauges';
import { LogServiceOverview } from '../logs/components/LogServiceOverview';
import { logScopeKey, withLogSummaries } from '../logs/logServiceRows';
import { byContainerState, formatMetricValue, metricLabel } from './containerValues';
import { containerPath } from './dockerPaths';
import { ChartLine, Gauge } from 'lucide-react';
import { Skeleton } from '../../components/skeleton';

// 서버 탭 안에서 Docker Collector가 수집한 데이터를 그리는 구역들(ADR 0012). 옛 Docker 환경 화면의 인프라·로그·API 요청 탭과 같다.
// 값이 없는 까닭은 셋이다(DESIGN.md §2.8): 불러오는 중(자리 표시 + role=status), 실패(다시 시도), 받은 것이 없음(안내).

/** 표 모양의 자리 표시. 앱 로그 요약(ServerLogsTab)과 같은 모양과 낭독이다. */
function RowsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-label">
      <span className="sr-only">{label} 불러오는 중…</span>
      {[0, 1, 2].map((item) => <Skeleton key={item} className="h-14 rounded-lg" />)}
    </div>
  );
}

/** Docker Collector가 수집한 호스트 지표. 인프라를 수집할 때만 그려야 지표를 요청한다. */
export function DockerHostGauges({ hostId, refreshKey }: { hostId: string; refreshKey: number }) {
  const [attempt, setAttempt] = useState(0);
  const { data, loading, error } = useInfraMetrics(hostId, '6h', refreshKey + attempt);
  // 이전에 받은 게이지가 있으면 다시 불러오다 실패해도 그대로 두고 알린다.
  if (error && !data) return <LoadErrorBanner inline title="호스트 지표를 불러오지 못했습니다" message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!loading && data && data.gauges.length === 0) {
    return <EmptyState icon={Gauge} headingLevel="h2" title="아직 받은 호스트 지표가 없습니다" description="Docker Collector가 호스트 지표를 보내면 CPU, 메모리, 디스크가 여기에 나타납니다." />;
  }
  return (
    <div className="space-y-heading">
      {error && <LoadErrorBanner role="status" title="호스트 지표를 새로 불러오지 못했습니다" message={`이전에 불러온 정보입니다. ${error}`} onRetry={() => setAttempt((n) => n + 1)} />}
      <InfraGauges gauges={data?.gauges} loading={loading} />
    </div>
  );
}

/** 컨테이너 로그의 24시간 요약과 반복 패턴. 패턴은 보조 정보라 그것만 실패하면 요약은 그대로 그린다. */
export function DockerLogsSection({ serverId, agentId, containers, refreshKey }: { serverId: string; agentId: string; containers: AgentServiceFlat[]; refreshKey: number }) {
  const { view, setView, returnTo } = useListView();
  const [data, setData] = useState<{ summaries: LogServiceSummary[]; patterns: LogPattern[] | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    Promise.all([api.getLogSummary(serverId), api.getLogPatterns({ agentId }).catch(() => null)])
      .then(([summaries, patterns]) => { if (alive) { setData({ summaries: summaries ?? [], patterns: patterns ?? null }); setError(null); } },
        (cause: unknown) => { if (alive) setError(getErrorMessage(cause)); });
    return () => { alive = false; };
  }, [serverId, agentId, refreshKey, attempt]);
  const retry = () => { setError(null); setAttempt((n) => n + 1); };
  const overview = useMemo(() => data && withLogSummaries(
    containers.map((service) => ({
      key: logScopeKey({ agentId, serviceName: service.name }),
      name: service.name,
      subtitle: service.runtime ?? service.checkType,
      to: `${containerPath(serverId, service.key)}?tab=logs&range=24h`,
    })),
    data.summaries,
    data.patterns ?? [],
  ), [data, containers, agentId, serverId]);
  if (!overview) {
    if (error) return <LoadErrorBanner inline title="컨테이너 로그 요약을 불러오지 못했습니다" message={error} onRetry={retry} />;
    return <RowsSkeleton label="컨테이너 로그 요약" />;
  }
  return (
    <div className="space-y-heading">
      {error && <LoadErrorBanner role="status" title="컨테이너 로그 요약을 새로 불러오지 못했습니다" message={`이전에 불러온 정보입니다. ${error}`} onRetry={retry} />}
      <LogServiceOverview rows={overview.rows} patterns={data?.patterns === null ? null : overview.patterns} span={overview.span} view={view} returnTo={returnTo}
        title="컨테이너 로그" noun="컨테이너" onRetryPatterns={retry} viewToggle={<ListViewToggle view={view} onChange={setView} />} />
    </div>
  );
}

/** 모든 컨테이너의 요청을 합친 추이(eBPF Observer). */
export function DockerRequestsSection({ agentId, refreshKey }: { agentId: string; refreshKey: number }) {
  return <AgentServiceRequestTrends agentId={agentId} refreshKey={refreshKey}
    empty={<EmptyState icon={ChartLine} title="최근 요청이 없습니다" description="컨테이너가 요청을 받으면 여기에 추이가 나타납니다." headingLevel="h2" />} />;
}

/**
 * 컨테이너가 보낸 OpenTelemetry 메트릭(Docker Collector가 받아 넘긴다). 컨테이너마다 대표 메트릭 하나와, 그 컨테이너의
 * 메트릭 화면으로 가는 링크다. 서버의 메트릭 탭이 Docker Collector의 메트릭 수집을 `연결 전`으로 말하지 않게 한다.
 */
export function DockerMetricsSection({ serverId, agentId, containers, refreshKey }: { serverId: string; agentId: string; containers: AgentServiceFlat[]; refreshKey: number }) {
  const { returnTo } = useListView();
  const [metrics, setMetrics] = useState<OtelServiceMetric[] | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    api.getAgentServiceMetrics(agentId).then((rows) => { if (alive) setMetrics(rows ?? []); },
      (cause: unknown) => { if (alive) { setMetrics(null); setError(getErrorMessage(cause)); } });
    return () => { alive = false; };
  }, [agentId, refreshKey, attempt]);
  if (metrics === undefined) return <RowsSkeleton label="컨테이너 메트릭" />;
  if (metrics === null) return <LoadErrorBanner inline title="컨테이너 메트릭을 불러오지 못했습니다" message={error} onRetry={() => { setMetrics(undefined); setAttempt((n) => n + 1); }} />;
  const byName = new Map(metrics.map((metric) => [metric.serviceName, metric]));
  const rows = containers.filter((container) => byName.has(container.name)).sort(byContainerState);
  if (rows.length === 0) {
    return <EmptyState icon={ChartLine} headingLevel="h2" title="아직 받은 컨테이너 메트릭이 없습니다" description="컨테이너가 OpenTelemetry로 메트릭을 보내면 여기에 나타납니다." />;
  }
  return (
    <ResourceTable rows={rows} rowKey={(row) => row.key} ariaLabel="컨테이너 메트릭" columns={[
      { key: 'name', label: '컨테이너', render: (row) => (
        <Link data-row-link to={`${containerPath(serverId, row.key)}?tab=metrics`} state={{ returnTo }} className="wrap-anywhere font-medium text-text">{row.name}</Link>
      ) },
      { key: 'metric', label: '대표 메트릭', render: (row) => <Truncate text={metricLabel(byName.get(row.name)!.metricName)} className="text-text-muted" /> },
      { key: 'value', label: '값', className: 'w-32', align: 'right', render: (row) => {
        const metric = byName.get(row.name)!;
        return <span className="tabular-nums text-text">{formatMetricValue(metric.value, metric.unit)}</span>;
      } },
    ]} />
  );
}
