import { useEffect, useState } from 'react';
import { api, type ServiceUptimeDay } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { HISTORY_DAYS } from './historyDays';

export function useAgentCheckHistory(agentId?: string, refreshKey?: number) {
  const [days, setDays] = useState<ServiceUptimeDay[]>([]);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  // 마지막으로 끝난 조회의 대상·시도. 다시 시도를 누르면 끝날 때까지 불러오는 중이다(새로고침은 띠를 그대로 둔다).
  const [settled, setSettled] = useState<string | null>(null);
  const key = `${agentId}|${attempt}`;

  useEffect(() => {
    if (!agentId) return;
    let alive = true;
    api.getAgentUptime(agentId, HISTORY_DAYS)
      .then((rows) => { if (alive) { setDays(rows); setError(undefined); } })
      // 불러오지 못한 이력을 `장애 0일`로 보이지 않는다.
      .catch((cause) => { if (alive) { setDays([]); setError(getErrorMessage(cause)); } })
      .finally(() => { if (alive) setSettled(`${agentId}|${attempt}`); });
    return () => { alive = false; };
  }, [agentId, refreshKey, attempt]);

  const uptime90d = days.length > 0
    ? days.reduce((sum, day) => sum + day.uptimePct, 0) / days.length
    : null;
  const overviewDays = days.map((day) => ({ date: day.date, uptime: day.uptimePct, detail: `${day.healthyChecks}/${day.totalChecks} 정상` }));
  const loading = settled !== key;

  return { days: overviewDays, uptime90d, loading, error, retry: () => setAttempt((value) => value + 1) };
}
