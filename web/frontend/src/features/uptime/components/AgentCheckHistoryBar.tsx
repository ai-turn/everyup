import { useEffect, useState } from 'react';
import { UptimeOverview } from './UptimeOverview';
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

  return (
    <UptimeOverview
      className={className}
      loading={loading}
      error={error}
      onRetry={() => setAttempt((value) => value + 1)}
      // 90일 업타임은 띠 머리글이고, 장애 일수는 머리글의 `일부 실패 N일, 절반 이상 실패 N일`이 말한다(DESIGN.md §4.7).
      stats={[]}
      historyUptime={uptime90d ?? undefined}
      days={overviewDays}
    />
  );
}
