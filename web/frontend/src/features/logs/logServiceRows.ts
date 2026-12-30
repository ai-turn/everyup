import type { AgentServiceFlat, ConnectedAgent, LogPattern, LogServiceSummary, ObservedService, Server } from '../../services/api';
import { containerPath } from '../docker/dockerPaths';
import { appPath, serverPath } from '../servers/serverPaths';

// "지금 이상이 있는가"에 답하는 창 — 보존 기간 전체를 세면 끝난 사고가 계속 빨갛게 남는다.
// /logs/summary·/logs/patterns도 서버에서 같은 24시간을 센다.
const WINDOW_MS = 24 * 60 * 60 * 1000;

// 수집은 Docker 서비스를 에이전트+이름으로, 직접 연결을 id로 묶는다 — 요약·패턴도 같은 키다.
export const logScopeKey = (scope: { serviceId?: string; agentId?: string; serviceName?: string }) =>
  scope.agentId ? `agent:${scope.agentId}:${scope.serviceName}` : `direct:${scope.serviceId}`;

export interface LogServiceRow {
  key: string;
  name: string;
  /** 컨테이너의 행이면 이름의 프로젝트를 흐리게 그린다. 없으면 앱이다. */
  container?: boolean;
  subtitle?: string;
  /** 여러 서버를 가로지르는 목록(전체 로그)에서만: 패턴 행에 이름과 함께 보인다. */
  serverName?: string;
  /** 직접 연결을 꺼 둔 상태. */
  stopped?: boolean;
  /** 서비스 로그 화면 — 카드가 센 것과 같은 24시간 창으로 연다. */
  to: string;
  summary?: LogServiceSummary;
}

/**
 * 전체 로그의 행: 로그를 받는 앱과, 로그를 보낸 적이 있는 컨테이너. 요약(`/logs/summary`)의 모든 줄이 행 하나를 가지므로 행의 합이 개요의
 * `오류 로그`와 같다. 컨테이너 목록에서 이미 사라진 컨테이너와 로그 연결을 끊은 앱도 24시간 안에 남긴 로그가 있으면 남는다.
 * servers·agents·containers는 이름과 링크에만 쓴다. 불러오지 못하면(null) 컨테이너는 그 서버의 로그 탭으로 연다.
 */
export function allLogRows({ apps, servers, agents, containers, summaries }: {
  apps: ObservedService[]; servers: Server[] | null; agents: ConnectedAgent[] | null; containers: AgentServiceFlat[] | null; summaries: LogServiceSummary[];
}): LogServiceRow[] {
  const serverNames = new Map(servers?.map(server => [server.id, server.name]));
  const summarized = new Set(summaries.map(logScopeKey));
  const onServer = (serverId: string, name: string) => {
    const serverName = serverNames.get(serverId);
    return { name, serverName, subtitle: serverName && serverName !== name ? `서버 ${serverName}` : undefined };
  };
  const appRows = apps.flatMap(app => {
    const key = logScopeKey({ serviceId: app.id });
    // 서버가 없는 앱은 열 화면이 없다. 백엔드는 모든 직접 연결 앱을 서버에 묶는다(설계 5.3).
    if (!app.serverId || !(app.signals.includes('logs') || summarized.has(key))) return [];
    return [{ key, ...onServer(app.serverId, app.name), stopped: !app.isActive, to: `${appPath(app.serverId, app.id, 'logs')}&range=24h` }];
  });
  const containerRows = summaries.flatMap(summary => {
    if (!summary.agentId) return [];
    // Docker 서버는 그 Collector와 ID가 같다. 다른 서버와 합쳤을 때만 다르다(ADR 0012).
    const serverId = agents?.find(agent => agent.id === summary.agentId)?.serverId ?? summary.agentId;
    const container = containers?.find(item => item.agentId === summary.agentId && item.name === summary.serviceName);
    return [{
      key: logScopeKey(summary), ...onServer(serverId, summary.serviceName), container: true,
      to: container ? `${containerPath(serverId, container.key)}?tab=logs&range=24h` : serverPath(serverId, 'logs'),
    }];
  });
  return [...appRows, ...containerRows];
}

export interface LogPatternRow {
  pattern: LogPattern;
  row: LogServiceRow;
}

/** 요약을 행에 붙이고 문제가 있는 서비스를 앞으로 보낸다. 목록에 없는 서비스의 패턴은 열 곳이 없어 뺀다. */
export function withLogSummaries(baseRows: LogServiceRow[], summaries: LogServiceSummary[], patternRows: LogPattern[]) {
  const summaryByKey = new Map(summaries.map(summary => [logScopeKey(summary), summary]));
  const rows = baseRows.map(row => ({ ...row, summary: summaryByKey.get(row.key) }));
  // 지금 오류를 내는 앱이 먼저다: 최근 1시간 오류 → 24시간 오류 → 24시간 경고(DESIGN.md §4.2 로그 요약).
  // 24시간 합계만 보면 20시간 전에 오류를 내고 조용해진 앱이 지금 막 오류를 내는 앱보다 위였다. 정렬은 안정적이라 같은 건수끼리는 목록 순서를 지킨다.
  const lastHour = (row: LogServiceRow) => row.summary?.errorLastHour ?? 0;
  rows.sort((a, b) => lastHour(b) - lastHour(a) || (b.summary?.error ?? 0) - (a.summary?.error ?? 0) || (b.summary?.warn ?? 0) - (a.summary?.warn ?? 0));
  const rowByKey = new Map(rows.map(row => [row.key, row]));
  const patterns = patternRows.flatMap(pattern => {
    const row = rowByKey.get(logScopeKey(pattern));
    return row ? [{ pattern, row }] : [];
  });
  const now = Date.now();
  return { rows, patterns, span: [now - WINDOW_MS, now] as [number, number] };
}

