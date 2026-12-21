import { UptimeOverview } from './UptimeOverview';
import { uptimeKpis } from '../uptimeKpis';
import { useAgentCheckHistory } from '../useAgentCheckHistory';

interface AgentCheckHistoryBarProps {
  agentId: string;
  refreshKey?: number;
  className?: string;
  /** 화면 낭독기용 제목의 단계. 섹션(h2) 안에 놓이면 h3를 넘긴다. */
  headingLevel?: 'h2' | 'h3';
}

export function AgentCheckHistoryBar({ agentId, refreshKey, className, headingLevel }: AgentCheckHistoryBarProps) {
  const { days, uptime90d, loading, error, retry } = useAgentCheckHistory(agentId, refreshKey);

  return (
    <UptimeOverview
      className={className}
      headingLevel={headingLevel}
      loading={loading && !error}
      error={error}
      retrying={loading}
      onRetry={retry}
      // 90일 응답률은 컨테이너 페이지와 같은 큰 수치(uptimeKpis)다. 띠 머리 캡션(`지난 90일 · 99.87%`)으로 두면 같은 값이 화면마다 이름과 크기가 달랐다(DESIGN.md §2.7).
      // 이 API는 날짜별 값만 주므로 24시간 보조 줄은 없다. 장애 일수는 머리글의 `일부 실패 N일, 절반 이상 실패 N일`이 말한다(§4.7).
      stats={error ? [] : uptimeKpis({ uptime90d, name: '응답률' })}
      days={days}
    />
  );
}
