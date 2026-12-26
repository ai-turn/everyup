import { useEffect, useState } from 'react';
import { EmptyState, ListViewToggle, PageHeader, RefreshStatus } from '../../components/common';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useSpinAction } from '../../hooks/useSpinAction';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { useListView } from '../../hooks/useListView';
import { LogServiceOverview } from '../../features/logs/components/LogServiceOverview';
import { logScopeKey, withLogSummaries, type LogPatternRow, type LogServiceRow } from '../../features/logs/logServiceRows';
import { appPath, SERVERS_PATH } from '../../features/servers/serverPaths';
import { api } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { CircleAlert, ScrollText } from 'lucide-react';
import { LogOverviewSkeleton } from '../../features/logs/components/LogOverviewSkeleton';

/**
 * 앱 로그: 여러 서버를 가로지르는 앱 로그 요약과 반복 패턴(설계 6.6). 장애가 어느 서버에서 났는지 모를 때 본다.
 * 서버에 속한 앱(직접 연결)만 나온다. 컨테이너 로그는 그 서버의 로그 탭에 있다(ADR 0011). 제목이 범위를 말하므로 따로 안내하지 않는다.
 */
export function LogsPage() {
  useBreadcrumb([{ label: '앱 로그' }]);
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
      // 패턴과 서버 이름은 보조 정보라, 실패해도 앱 목록은 그린다. 행의 링크는 앱의 serverId로 만든다.
      api.getObservedServices('logs'), api.getServers({ includeDocker: true }).catch(() => null), api.getLogSummary(), api.getLogPatterns({ limit: 50 }).catch(() => null),
    ])
      .then(([apps, servers, summaries, patternRows]) => {
        if (!alive) return;
        const serverNames = new Map((servers ?? []).map(server => [server.id, server.name]));
        // 서버가 없는 앱은 열 화면이 없다. 백엔드는 모든 직접 연결 앱을 서버에 묶는다(설계 5.3).
        const base: LogServiceRow[] = (apps ?? []).flatMap(app => {
          if (!app.serverId) return [];
          const serverName = serverNames.get(app.serverId);
          return [{
            key: logScopeKey({ serviceId: app.id }),
            name: app.name,
            subtitle: serverName && serverName !== app.name ? `서버 ${serverName}` : undefined,
            serverName,
            stopped: !app.isActive,
            to: `${appPath(app.serverId, app.id, 'logs')}&range=24h`,
          }];
        });
        const next = withLogSummaries(base, summaries ?? [], patternRows ?? []);
        setError(null);
        setUpdatedAt(new Date());
        setSpan(next.span);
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
      <PageHeader menu title="앱 로그" count={!loading && !error ? rows.length : undefined}
        meta={loading ? undefined : <RefreshStatus updatedAt={updatedAt} failed={error !== null} onRefresh={handleRefresh} refreshing={spinning}
          autoRefresh={autoRefresh} onAutoRefreshChange={setAutoRefresh} />}>
        {!error && (loading || rows.length > 0) && <ListViewToggle view={view} onChange={setView} />}
      </PageHeader>
      {loading ? (
        <LogOverviewSkeleton label="앱 로그" view={view} />
      ) : error ? (
        <EmptyState icon={CircleAlert} title="로그를 불러오지 못했습니다" description={error} headingLevel="h2" action={{ label: '다시 시도', onClick: reload }} />
      ) : rows.length === 0 ? (
        <EmptyState icon={ScrollText} title="로그를 보내는 앱이 없습니다" description="서버의 로그 탭에서 앱을 OpenTelemetry로 연결하면 로그가 여기에 표시됩니다." headingLevel="h2"
          action={{ label: '서버 목록 보기', to: SERVERS_PATH }} />
      ) : (
        <LogServiceOverview rows={rows} patterns={patterns} span={span} view={view} returnTo={returnTo} title="앱" noun="앱" onRetryPatterns={reload} hideListHeader />
      )}
    </div>
  );
}
