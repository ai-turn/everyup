import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useMatch, useNavigate } from 'react-router-dom';
import {
  ButtonLink, EmptyState, FilterChips, LoadErrorBanner, PageHeader, RefreshStatus, SearchInput, Select,
} from '../../components/common';
import { useMonitorBuckets } from '../../features/uptime/useMonitorBuckets';
import { ServerTable } from '../../features/servers/components/ServerTable';
import { ALL_LOGS_PATH, NEW_SERVER_PATH, SERVERS_PATH, rememberServersSearch, serverPath } from '../../features/servers/serverPaths';
import { ServerAddPanel } from '../../features/servers/components/ServerAddPanel';
import { matchServerTargets, parseStateFilter, stateChipOptions, type ServerRow } from '../../features/servers/serverStatus';
import { partialFailureMessage, useServers } from '../../features/servers/useServers';

import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useListSearch } from '../../hooks/useListSearch';
import { Skeleton } from '../../components/skeleton';
import { useSpinAction } from '../../hooks/useSpinAction';
import { Plus, RefreshCwOff, Search, Server } from 'lucide-react';
import { AdminOnly, useIsAdmin } from '../../contexts/AuthContext';

/** 불러오는 동안의 자리. 실제 모양(상태 탭 줄 → 표 머리 → 헤어라인 사이의 두 줄 행)을 따라, 불러온 뒤 목록이 밀려 내려가지 않는다. */
function ServerListSkeleton() {
  return <div role="status" className="page-stack">
    <span className="sr-only">서버 목록을 불러오는 중</span>
    <div className="flex h-11 items-center gap-5 border-b border-border sm:h-9.5">
      {['w-16', 'w-12', 'w-20', 'w-10'].map((w) => <Skeleton key={w} className={`h-3.5 ${w}`} />)}
    </div>
    <div className="pt-8">
      {[0, 1, 2, 3].map((item) => <div key={item} className="space-y-label border-t border-border py-3 last:border-b">
        <Skeleton className="h-3.5 w-32" />
        <Skeleton className="h-3 w-48 max-w-full" />
      </div>)}
    </div>
  </div>;
}

/** 직접 연결한 대상이 있다: 업타임 모니터, 앱, OpenTelemetry Collector 인프라(Docker Collector의 호스트 지표는 빼고). */
const hasDirectTargets = ({ targets }: ServerRow) =>
  targets.monitors.length > 0 || targets.apps.length > 0 || Boolean(targets.infrastructure && targets.infrastructure.adapter !== 'everyup-agent');

export function ServersPage() {
  const { params, query, search, setQuery, setParam, clearFilters } = useListSearch();
  const location = useLocation();
  useEffect(() => { rememberServersSearch(location.search); }, [location.search]);
  const status = parseStateFilter(params.get('status'));
  // Docker Collector로 연결한 호스트도 서버다(ADR 0012). 목록 하나에 모두 보인다.
  const { rows, loading, loaded, error, failed, metricCatalog, updatedAt, reload, poll, refresh: joinRefresh } = useServers({ includeDocker: true });
  const navigate = useNavigate();
  // 서버 추가는 목록 옆의 밀기 패널이다(DESIGN.md §7). `/servers/new`가 패널이 열린 목록이라 북마크와 새로 고침에도 열린다.
  // 목록의 검색어와 필터는 주소에 두고 패널을 여닫아도 그대로 간다.
  const addRequested = useMatch(NEW_SERVER_PATH) !== null;
  // 읽기 전용 계정은 서버를 추가할 수 없다. 폼을 다 채운 뒤 거절하지 않게, 관리자 전용 화면(사용자·API 토큰)처럼 목록으로 돌려보낸다.
  const isAdmin = useIsAdmin();
  const adding = addRequested && isAdmin;
  // 옛 `Docker 연결`(`?connect=docker`, `/environments?connect=docker`)은 Docker Collector 설치를 고른 패널(`?connection=docker`)로 연다.
  // Docker 서버만 거른 목록에서 열어도 Docker Collector 설치가 골라져 있다.
  const connectDocker = params.get('connect') === 'docker';
  useEffect(() => {
    if (connectDocker && !adding) navigate(`${NEW_SERVER_PATH}?connection=docker`, { replace: true });
  }, [connectDocker, adding, navigate]);
  const addPath = { pathname: NEW_SERVER_PATH, search: location.search };
  // 목록에서 열었으면 기록 하나를 되돌린다(뒤로 가기가 다시 패널을 열지 않게). 열린 동안 필터를 바꿨거나 주소로 왔으면 목록으로 바꾼다.
  const openedFromList = (location.state as { fromList?: boolean } | null)?.fromList === true;
  const closeAdd = useCallback(() => {
    if (openedFromList) navigate(-1);
    else navigate(`${SERVERS_PATH}${location.search}`, { replace: true });
  }, [openedFromList, navigate, location.search]);
  // 패널에서 만든 서버는 필터와 관계없이 목록에 보이고, 한 번 그 행까지 스크롤한다.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const scrolledTo = useRef<string | null>(null);
  const onCreated = useCallback((id: string) => { setCreatedId(id); void reload(); }, [reload]);
  // 업타임 띠(모니터별 24시간 버킷). 서버 데이터와 같은 30초 주기로 다시 불러온다.
  const { buckets, reload: reloadBuckets } = useMonitorBuckets(rows.flatMap((row) => row.targets.monitors.map((monitor) => monitor.id)));
  useAutoRefresh(() => { poll(); void reloadBuckets(); }, 30_000);
  const { spinning, trigger: handleRefresh } = useSpinAction(() => void joinRefresh());

  // 연결 방식(ADR 0012): Docker Collector가 있는 서버, 직접 연결한 대상(모니터, 앱, OpenTelemetry 인프라)이 있는 서버.
  // 옛 Docker 환경 목록(`/environments`)은 `?connection=docker`로 온다. Docker 서버가 없으면 거르는 까닭이 보이지 않으므로 적용하지 않는다.
  const hasDocker = rows.some((row) => row.targets.docker);
  const requestedConnection = params.get('connection');
  const connection = hasDocker && (requestedConnection === 'docker' || requestedConnection === 'direct') ? requestedConnection : null;
  // 상태 칩의 개수는 검색어와 연결 방식을 따르고 상태 선택은 따르지 않는다. 고른 칩 옆의 다른 칩이 0이 되지 않는다.
  const { scoped, matches } = useMemo(() => {
    const found = new Map<string, string[]>();
    const list = rows.filter((row) => {
      if (connection && (connection === 'docker' ? !row.targets.docker : !hasDirectTargets(row))) return false;
      const matched = matchServerTargets(row, search, metricCatalog);
      if (matched === null) return false;
      found.set(row.server.id, matched);
      return true;
    });
    return { scoped: list, matches: found };
  }, [rows, connection, search, metricCatalog]);
  const filtered = status ? scoped.filter((row) => row.state === status) : scoped;
  const created = createdId && !filtered.some((row) => row.server.id === createdId) ? rows.find((row) => row.server.id === createdId) : undefined;
  const visible = created ? [created, ...filtered] : filtered;
  useEffect(() => {
    if (!createdId || scrolledTo.current === createdId) return;
    const row = document.querySelector(`[data-row-link][href$="${serverPath(createdId)}"]`)?.closest('tr');
    if (!row) return;
    scrolledTo.current = createdId;
    row.scrollIntoView({ block: 'nearest' });
  }, [createdId, rows]);
  const hasRows = rows.length > 0;

  if (addRequested && !isAdmin) return <Navigate to={`${SERVERS_PATH}${location.search}`} replace />;

  return (
    // 머리말 → 툴바 → 목록은 페이지 블록 24px(page-stack), 알림 배너 → 목록은 16px이다.
    <div className="page-stack">
      {/* 제목은 `서버 13`(DESIGN.md §3.4). 모르는 동안은 숫자만 비운다.
          갱신 시각과 전체 로그는 목록 밖의 일이라 머리말의 meta다: 데스크톱은 상단 줄 오른쪽, 모바일은 제목 아래. */}
      <PageHeader menu title="서버" count={hasRows || (loaded && !error) ? rows.length : null}
        meta={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {hasRows && <RefreshStatus updatedAt={updatedAt} onRefresh={handleRefresh} refreshing={spinning} />}
            {/* 여러 서버를 가로지르는 로그 요약(설계 6.6)은 사이드바에 없어 여기서 들어간다. 보조 이동이라 quiet다. */}
            <ButtonLink to={ALL_LOGS_PATH} variant="quiet">전체 로그</ButtonLink>
          </div>
        }>
        {/* 메뉴 첫 화면의 생성 버튼 하나(DESIGN.md §4.1 액션 앵커, G안 `서버 추가`). Docker 호스트도 서버 추가에서 연결 방식으로 고른다. */}
        <AdminOnly><ButtonLink to={addPath} state={{ fromList: true }} aria-expanded={adding}><Plus />서버 추가</ButtonLink></AdminOnly>
      </PageHeader>

      {/* G안: 상태 탭(밑줄) 한 줄, 오른쪽에 검색과 연결 방식. 탭 줄 아래 선이 목록의 시작이다. */}
      {hasRows && (
        <div className="flex flex-col gap-label border-border sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:border-b">
          <div className="min-w-0 border-b border-border sm:mr-auto sm:border-b-0">
            <FilterChips variant="tabs" ariaLabel="상태 필터" value={status} onChange={(next) => setParam('status', next)}
              total={scoped.length} options={stateChipOptions(scoped.map((row) => row.state))} />
          </div>
          {/* 휴대폰에서도 검색과 연결 방식은 한 줄이다. 검색이 남는 폭을 갖는다. */}
          <div className="flex items-center gap-2 sm:pb-1.5">
            <div className="min-w-0 flex-1 sm:w-56 sm:flex-none">
              <SearchInput size="sm" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery('')} resultCount={visible.length} shortcut placeholder="검색" aria-label="서버 또는 대상 검색" />
            </div>
            {hasDocker && (
              <Select size="sm" className="max-sm:h-11" aria-label="연결 방식 필터" wrapperClassName="w-32 shrink-0 sm:w-44" value={connection ?? ''} onChange={(event) => setParam('connection', event.target.value || null)}>
                <option value="">모든 연결 방식</option>
                <option value="docker">Docker Collector</option>
                <option value="direct">직접 연결</option>
              </Select>
            )}
          </div>
        </div>
      )}

      <div className="space-y-heading">
      {error && hasRows && (
        <LoadErrorBanner title="서버 목록을 새로 불러오지 못했습니다" message={`이전에 불러온 정보입니다. ${error}`} onRetry={reload} retrying={loading} />
      )}
      {!error && failed.length > 0 && (
        <LoadErrorBanner role="status" title="일부 정보를 불러오지 못했습니다" message={partialFailureMessage(failed)} onRetry={reload} retrying={loading} />
      )}

      {/* 한 번도 불러오지 못했으면 서버가 없는 것이 아니라 아직 모르는 것이다(매달린 첫 요청을 버린 뒤에도). */}
      {!loaded && !error ? <ServerListSkeleton />
        : error && !hasRows ? (
          <EmptyState icon={RefreshCwOff} headingLevel="h2" title="서버 목록을 불러오지 못했습니다" description={error} action={{ label: '다시 시도', onClick: () => void reload() }} />
        )
          : !hasRows ? (
            /* 추가 버튼은 머리말에 하나만 둔다(한 화면에 채운 버튼 하나). */
            <EmptyState icon={Server} headingLevel="h2" title="아직 서버가 없습니다"
              description="서버를 추가하고 업타임, 인프라, 로그, API 요청, 메트릭을 연결하세요. Docker 호스트라면 서버를 추가할 때 Docker Collector 설치를 고르세요." />
          ) : (
            <section aria-labelledby="servers-list-title" aria-busy={loading || undefined}>
              <h2 id="servers-list-title" className="sr-only">서버 목록</h2>
              {visible.length > 0 ? <ServerTable rows={visible} matches={matches} buckets={buckets} />
                : <EmptyState icon={Search} title={query.trim() ? `검색어 '${query.trim()}'에 맞는 서버가 없습니다` : '조건에 맞는 서버가 없습니다'}
                  action={{ label: '필터 해제', onClick: () => clearFilters(['status', 'connection']) }} />}
            </section>
          )}
      </div>

      <ServerAddPanel open={adding} initialConnection={params.get('connection') === 'docker' ? 'docker' : 'later'}
        onClose={closeAdd} onCreated={onCreated} onConnected={reload} />
    </div>
  );
}
