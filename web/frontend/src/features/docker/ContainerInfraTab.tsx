import type { GlobalTimeRange } from '../../components/common';
import type { ChartIncident } from '../../components/charts/incidentSpans';
import { InfraTrends } from '../infrastructure/components/InfraTrends';
import { useInfraMetrics } from '../../hooks/useInfra';

interface Props {
  agentId: string;
  refreshKey: number;
  /** Shared chart range from the page-header picker. */
  range: GlobalTimeRange;
  incidents?: ChartIncident[];
}

export function ContainerInfraTab({ agentId, refreshKey, range, incidents }: Props) {
  const { data, loading, error, retry } = useInfraMetrics(agentId, range, refreshKey);
  // 컨테이너가 아니라 그 호스트의 수치다(같은 서버의 컨테이너는 모두 같은 값). 제목이 `호스트 인프라`다.
  return <InfraTrends hostId={agentId} charts={data?.charts} loading={loading} range={range} error={error} onRetry={retry} incidents={incidents} />;
}
