import { useEffect, useState } from 'react';
import { UptimeOverview } from './UptimeOverview';
import { historySlots, historySummary } from '../historyDays';
import { api, type ServiceUptimeDay } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';

interface AgentCheckHistoryBarProps {
  agentId: string;
  refreshKey?: number;
  className?: string;
}

const HISTORY_DAYS = 90;

export function AgentCheckHistoryBar({ agentId, refreshKey, className }: AgentCheckHistoryBarProps) {
  const [days, setDays] = useState<ServiceUptimeDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    api.getAgentUptime(agentId, HISTORY_DAYS)
      .then((rows) => { setDays(rows); setError(undefined); })
      // 불러오지 못한 이력을 `장애 0일`로 보이지 않는다.
      .catch((cause) => { setDays([]); setError(getErrorMessage(cause)); })
      .finally(() => setLoading(false));
  }, [agentId, refreshKey, attempt]);

  const uptime90d = days.length > 0
    ? days.reduce((sum, day) => sum + day.uptimePct, 0) / days.length
    : null;
  const overviewDays = days.map((day) => ({ date: day.date, uptime: day.uptimePct, detail: `${day.healthyChecks}/${day.totalChecks} 정상` }));
  // 띠의 칸 색과 같은 기준(실패가 있는 날)으로 센다.
  const { partialDays, downDays } = historySummary(historySlots(overviewDays));

  return (
    <UptimeOverview
      className={className}
      loading={loading}
      error={error}
      onRetry={() => setAttempt((value) => value + 1)}
      stats={[
        { label: '90일 업타임', value: error ? '확인 불가' : uptime90d === null ? '-' : `${uptime90d.toFixed(2)}%` },
        { label: '90일 장애', value: error ? '확인 불가' : loading ? '-' : `${partialDays + downDays}일` },
      ]}
      days={overviewDays}
    />
  );
}
