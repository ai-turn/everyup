import { UptimeOverview } from './UptimeOverview';
import { uptimeStat } from '../uptimeKpis';
import { useAgentCheckHistory } from '../useAgentCheckHistory';

/** Docker Collector가 확인하는 컨테이너 전체의 90일 응답률 카드. 이 API는 날짜별 값만 주므로 24시간 보조 줄은 없다. */
export function AgentCheckHistoryBar({ agentId, refreshKey }: { agentId: string; refreshKey?: number }) {
  const { days, uptime90d, loading, error, retry } = useAgentCheckHistory(agentId, refreshKey);
  return (
    <UptimeOverview label="컨테이너 응답률 90일" name="응답률" days={days}
      loading={loading && !error} error={error} retrying={loading} onRetry={retry}
      stat={uptimeStat({ uptime90d: error ? 'failed' : uptime90d, name: '컨테이너 응답률' })} />
  );
}
