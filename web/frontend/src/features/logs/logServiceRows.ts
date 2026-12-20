import type { LogPattern, LogServiceSummary } from '../../services/api';

// "지금 이상이 있는가"에 답하는 창 — 보존 기간 전체를 세면 끝난 사고가 계속 빨갛게 남는다.
// /logs/summary·/logs/patterns도 서버에서 같은 24시간을 센다.
const HOUR_MS = 60 * 60 * 1000;
const WINDOW_MS = 24 * HOUR_MS;

// 수집은 Docker 서비스를 에이전트+이름으로, 직접 연결을 id로 묶는다 — 요약·패턴도 같은 키다.
export const logScopeKey = (scope: { serviceId?: string; agentId?: string; serviceName?: string }) =>
  scope.agentId ? `agent:${scope.agentId}:${scope.serviceName}` : `direct:${scope.serviceId}`;

export interface LogServiceRow {
  key: string;
  name: string;
  subtitle?: string;
  /** 여러 서버를 가로지르는 목록(앱 로그)에서만: 패턴 행에 앱 이름과 함께 보인다. */
  serverName?: string;
  /** 직접 연결을 꺼 둔 상태. */
  stopped?: boolean;
  /** 서비스 로그 화면 — 카드가 센 것과 같은 24시간 창으로 연다. */
  to: string;
  summary?: LogServiceSummary;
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
  const hour = Math.floor(Date.now() / HOUR_MS);
  const lastHour = (row: LogServiceRow) => row.summary?.buckets.reduce((sum, bucket) => sum + (Math.floor(Date.parse(bucket.time) / HOUR_MS) === hour ? bucket.error : 0), 0) ?? 0;
  rows.sort((a, b) => lastHour(b) - lastHour(a) || (b.summary?.error ?? 0) - (a.summary?.error ?? 0) || (b.summary?.warn ?? 0) - (a.summary?.warn ?? 0));
  const rowByKey = new Map(rows.map(row => [row.key, row]));
  const patterns = patternRows.flatMap(pattern => {
    const row = rowByKey.get(logScopeKey(pattern));
    return row ? [{ pattern, row }] : [];
  });
  const now = Date.now();
  return { rows, patterns, span: [now - WINDOW_MS, now] as [number, number] };
}

