import { useEffect, useState } from 'react';
import { UptimeOverview } from './UptimeOverview';
import { dockerUptimeFigures, uptimeKpis } from '../uptimeKpis';
import { api, type ServiceHistoryPoint, type ServiceUptimeDay } from '../../../services/api';
import { UptimeFetchNotice } from './UptimeFetchNotice';

interface AgentUptimeOverviewProps {
  agentId: string;
  serviceKey: string;
  refreshKey?: number;
}

const HISTORY_DAYS = 90;

export function AgentUptimeOverview({ agentId, serviceKey, refreshKey }: AgentUptimeOverviewProps) {
  const [points, setPoints] = useState<ServiceHistoryPoint[] | null>(null);
  const [days, setDays] = useState<ServiceUptimeDay[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api.getAgentServiceHistory(agentId, serviceKey, '24h'),
      api.getAgentServiceUptime(agentId, serviceKey, HISTORY_DAYS),
    ])
      .then(([historyPoints, uptimeDays]) => {
        if (!active) return;
        if (historyPoints.status === 'fulfilled') setPoints(historyPoints.value);
        if (uptimeDays.status === 'fulfilled') setDays(uptimeDays.value);
        setErrors([...(historyPoints.status === 'rejected' ? ['체크 이력'] : []), ...(uptimeDays.status === 'rejected' ? ['90일 이력'] : [])]);
        setLoading(false);
      })
    return () => { active = false; };
  }, [agentId, serviceKey, refreshKey, attempt]);

  const { uptime24h, uptime30d, uptime90d } = dockerUptimeFigures(points ?? [], days ?? []);

  // 수치와 90일 띠는 한 묶음이다(모니터 상세와 같다). 응답 시간 차트는 이 아래에 따로 둔다.
  return (
    <div className="space-y-heading">
      {errors.length > 0 && <UptimeFetchNotice source={errors.join(', ')} onRetry={() => setAttempt((value) => value + 1)} />}
      <UptimeOverview
        loading={loading}
        error={!days && errors.includes('90일 이력') ? '조회 실패' : undefined}
        stats={loading ? uptimeKpis({}) : uptimeKpis({ uptime24h, uptime30d })}
        historyUptime={uptime90d ?? undefined}
        days={(days ?? []).filter((day) => day.totalChecks > 0).map((day) => ({
          date: day.date,
          uptime: day.uptimePct,
          detail: `${day.healthyChecks}/${day.totalChecks} 정상`,
        }))}
      />
    </div>
  );
}
