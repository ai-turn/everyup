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

  const historyFailed = !days && errors.includes('90일 이력');
  const notices = errors.filter((source) => !historyFailed || source !== '90일 이력');
  const retry = () => setAttempt((value) => value + 1);

  // 수치와 90일 띠는 한 묶음이다(모니터 상세와 같다). 응답 시간 차트는 이 아래에 따로 둔다.
  return (
    <div className="space-y-heading">
      {/* 띠에 그릴 이력이 하나도 없으면 띠 자리가 실패를 말한다. 위에 또 쓰지 않는다. */}
      {notices.length > 0 && <UptimeFetchNotice source={notices.join(', ')} kept={Boolean(points && days)} onRetry={retry} />}
      <UptimeOverview
        loading={loading}
        name="응답률"
        error={historyFailed ? '조회 실패' : undefined}
        onRetry={retry}
        stats={loading ? uptimeKpis({ name: '응답률' }) : uptimeKpis({ uptime24h, uptime30d, uptime90d, name: '응답률' })}
        days={(days ?? []).filter((day) => day.totalChecks > 0).map((day) => ({
          date: day.date,
          uptime: day.uptimePct,
          detail: `${day.healthyChecks}/${day.totalChecks} 정상`,
        }))}
      />
    </div>
  );
}
