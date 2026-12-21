import { useEffect, useState } from 'react';
import { UptimeOverview } from './UptimeOverview';
import { uptimeKpis } from '../uptimeKpis';
import { api, type ServiceUptimeDay } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';

interface AgentCheckHistoryBarProps {
  agentId: string;
  refreshKey?: number;
  className?: string;
  /** 화면 낭독기용 제목의 단계. 섹션(h2) 안에 놓이면 h3를 넘긴다. */
  headingLevel?: 'h2' | 'h3';
}

const HISTORY_DAYS = 90;

export function AgentCheckHistoryBar({ agentId, refreshKey, className, headingLevel }: AgentCheckHistoryBarProps) {
  const [days, setDays] = useState<ServiceUptimeDay[]>([]);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  // 마지막으로 끝난 조회의 대상·시도. 다시 시도를 누르면 끝날 때까지 불러오는 중이다(새로고침은 띠를 그대로 둔다).
  const [settled, setSettled] = useState<string | null>(null);
  const key = `${agentId}|${attempt}`;

  useEffect(() => {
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

  return (
    <UptimeOverview
      className={className}
      headingLevel={headingLevel}
      loading={loading && !error}
      error={error}
      retrying={loading}
      onRetry={() => setAttempt((value) => value + 1)}
      // 90일 응답률은 컨테이너 페이지와 같은 큰 수치(uptimeKpis)다. 띠 머리 캡션(`지난 90일 · 99.87%`)으로 두면 같은 값이 화면마다 이름과 크기가 달랐다(DESIGN.md §2.7).
      // 이 API는 날짜별 값만 주므로 24시간 보조 줄은 없다. 장애 일수는 머리글의 `일부 실패 N일, 절반 이상 실패 N일`이 말한다(§4.7).
      stats={error ? [] : uptimeKpis({ uptime90d, name: '응답률' })}
      days={overviewDays}
    />
  );
}
