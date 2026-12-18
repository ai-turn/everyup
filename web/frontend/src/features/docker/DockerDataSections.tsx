import { useEffect, useMemo, useState } from 'react';
import { EmptyState, ListViewToggle, LoadErrorBanner } from '../../components/common';
import { useInfraMetrics } from '../../hooks/useInfra';
import { useListView } from '../../hooks/useListView';
import { api, type AgentServiceFlat, type LogPattern, type LogServiceSummary } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { AgentServiceRequestTrends } from '../api-requests/ServiceRequestTrends';
import { InfraGauges } from '../infrastructure/components/InfraGauges';
import { LogServiceOverview } from '../logs/components/LogServiceOverview';
import { logScopeKey, withLogSummaries } from '../logs/logServiceRows';
import { containerPath } from './dockerPaths';
import { ChartLine, Gauge } from 'lucide-react';
import { Skeleton } from '../../components/skeleton';

// 서버 탭 안에서 Docker Collector가 수집한 데이터를 그리는 구역들(ADR 0012). 옛 Docker 환경 화면의 인프라·로그·API 요청 탭과 같다.
// 값이 없는 까닭은 셋이다(DESIGN.md §2.8): 불러오는 중(자리 표시 + role=status), 실패(다시 시도), 받은 것이 없음(안내).

/** 표 모양의 자리 표시. 전체 로그의 앱 요약(LogsPage)과 같은 모양과 낭독이다. */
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
