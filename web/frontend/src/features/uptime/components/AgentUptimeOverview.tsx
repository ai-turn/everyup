import { useEffect, useState } from 'react';
import { UptimeOverview } from './UptimeOverview';
import { dockerUptimeFigures, uptimeStat } from '../uptimeKpis';
import { api, type ServiceHistoryPoint, type ServiceUptimeDay } from '../../../services/api';
import { UptimeFetchNotice } from './UptimeFetchNotice';
import { getErrorMessage } from '../../../utils/errors';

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
  const [historyError, setHistoryError] = useState('');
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
        setErrors([...(historyPoints.status === 'rejected' ? ['체크 기록'] : []), ...(uptimeDays.status === 'rejected' ? ['90일 이력'] : [])]);
        setHistoryError(uptimeDays.status === 'rejected' ? getErrorMessage(uptimeDays.reason) : '');
        setLoading(false);
      })
    return () => { active = false; };
  }, [agentId, serviceKey, refreshKey, attempt]);

  const { uptime24h, uptime30d, uptime90d } = dockerUptimeFigures(points ?? [], days ?? []);

  const historyFailed = !days && errors.includes('90일 이력');
  const notices = errors.filter((source) => !historyFailed || source !== '90일 이력');
  const retry = () => setAttempt((value) => value + 1);

  return (
    <div className="space-y-heading">
      {/* 띠에 그릴 이력이 하나도 없으면 띠 자리가 실패를 말한다. 위에 또 쓰지 않는다. */}
      {notices.length > 0 && <UptimeFetchNotice source={notices.join(', ')} kept={Boolean(points && days)} onRetry={retry} />}
      <UptimeOverview
        label="응답률 90일"
        loading={loading}
        name="응답률"
        error={historyFailed ? historyError : undefined}
        onRetry={retry}
        stat={uptimeStat(loading ? { name: '응답률' } : { uptime24h, uptime30d, uptime90d, name: '응답률' })}
        days={(days ?? []).filter((day) => day.totalChecks > 0).map((day) => ({
          date: day.date,
          uptime: day.uptimePct,
          detail: `${day.healthyChecks}/${day.totalChecks} 정상`,
        }))}
      />
    </div>
  );
}
