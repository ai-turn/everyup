import { useEffect, useState } from 'react';
import { EmptyState, ListSkeleton, ListViewToggle, PageHeader, RefreshStatus, Section } from '../../components/common';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useSpinAction } from '../../hooks/useSpinAction';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { useListView } from '../../hooks/useListView';
import { windowOf } from '../../components/common/timeRange';
import { LogServiceOverview } from '../../features/logs/components/LogServiceOverview';
import { allLogRows, withLogSummaries, type LogPatternRow, type LogServiceRow } from '../../features/logs/logServiceRows';
import { SERVERS_PATH } from '../../features/servers/serverPaths';
import { api, type LogServiceSummary } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { CircleAlert, ScrollText } from 'lucide-react';

/**
 * 전체 로그: 여러 서버를 가로지르는 앱과 컨테이너의 로그 요약과 반복 패턴(설계 6.6). 장애가 어느 서버에서 났는지 모를 때 본다.
 * 개요의 `오류 로그`가 이 화면을 연다. 그 수와 이 목록의 합이 같도록 같은 요약의 모든 줄을 보인다(allLogRows).
 */
const LIST_TITLE = '앱과 컨테이너';
/** 한 번에 보이는 반복 패턴 수. API의 상한이기도 하다. */
const PATTERN_LIMIT = 50;

/** 앱과 모든 Docker 서버의 반복 패턴. API가 Docker Collector마다 따로 주므로 합쳐서 같은 순서(오류 먼저, 많은 순)로 세운다. */
async function allPatterns(summaries: LogServiceSummary[]) {
  const agentIds = new Set(summaries.flatMap(({ agentId, error, warn }) => agentId && error + warn > 0 ? [agentId] : []));
  const lists = await Promise.all([undefined, ...agentIds].map(agentId => api.getLogPatterns({ agentId, limit: PATTERN_LIMIT })));
  return lists.flatMap(list => list ?? [])
    .sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error') || b.count - a.count).slice(0, PATTERN_LIMIT);
}

export function LogsPage() {
  useBreadcrumb([{ label: '전체 로그' }]);
  const { view, setView, returnTo } = useListView();
  const [rows, setRows] = useState<LogServiceRow[]>([]);
  const [patterns, setPatterns] = useState<LogPatternRow[] | null>([]);
  const [span, setSpan] = useState<[number, number]>([0, 0]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(key => key + 1);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  useAutoRefresh(reload, 30_000, autoRefresh);
  const { spinning, trigger: handleRefresh } = useSpinAction(reload);

  useEffect(() => {
    let alive = true;
    Promise.all([
      // 서버, 컨테이너, 패턴은 보조 정보라 실패해도 목록은 그린다.
      api.getObservedServices(), api.getServers({ includeDocker: true }).catch(() => null), api.getAgents().catch(() => null), api.getAllAgentServicesFlat().catch(() => null), api.getLogSummary(),
    ])
      .then(async ([apps, servers, agents, containers, summaries]) => {
        const patternRows = await allPatterns(summaries ?? []).catch(() => null);
        if (!alive) return;
        const base = allLogRows({ apps: apps ?? [], servers, agents, containers, summaries: summaries ?? [] });
        const next = withLogSummaries(base, summaries ?? [], patternRows ?? []);
        setError(null);
        setUpdatedAt(new Date());
        setSpan(windowOf('24h'));
        setRows(next.rows);
        setPatterns(patternRows === null ? null : next.patterns);
      })
      .catch(requestError => { if (alive) setError(getErrorMessage(requestError)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [reloadKey]);

  return (
    <div>
      {/* 사이드바에 없는 화면이라 제목을 숨기지 않는다. 로그 연결은 서버의 로그 탭에서 한다.
          갱신 상태는 개요·서버 목록과 같은 RefreshStatus다: 데스크톱은 상단 줄 오른쪽(menu), 모바일은 제목 아래. */}
      <PageHeader menu title="전체 로그"
        meta={loading ? undefined : <RefreshStatus updatedAt={updatedAt} failed={error !== null} onRefresh={handleRefresh} refreshing={spinning}
          autoRefresh={autoRefresh} onAutoRefreshChange={setAutoRefresh} />}>
        {!error && (loading || rows.length > 0) && <ListViewToggle view={view} onChange={setView} />}
      </PageHeader>
      {loading ? (
        <Section title={LIST_TITLE} meta="최근 24시간"><ListSkeleton label="전체 로그" view={view} /></Section>
      ) : error ? (
        <EmptyState icon={CircleAlert} title="로그를 불러오지 못했습니다" description={error} headingLevel="h2" action={{ label: '다시 시도', onClick: reload }} />
      ) : rows.length === 0 ? (
        <EmptyState icon={ScrollText} title="아직 받은 로그가 없습니다" description="서버에 Docker Collector를 설치하거나 앱을 연결하면 로그가 여기에 표시됩니다." headingLevel="h2"
          action={{ label: '서버 목록 보기', to: SERVERS_PATH }} />
      ) : (
        <LogServiceOverview rows={rows} patterns={patterns} range="24h" span={span} view={view} returnTo={returnTo} title={LIST_TITLE} noun="이름"
          meta={`오류 ${rows.reduce((sum, row) => sum + (row.summary?.error ?? 0), 0).toLocaleString()}건`} onRetryPatterns={reload} />
      )}
    </div>
  );
}
