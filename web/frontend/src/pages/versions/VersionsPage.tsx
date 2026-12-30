import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Package, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  Button, CELL_SECONDARY, ConfirmDialog, EmptyState, FOLD_ABOVE, ListToolbar, LoadErrorBanner, OverflowMenu, PageHeader, ResourceTable, ResourceTableSkeleton,
  SearchInput, Select, type ResourceColumn,
} from '../../components/common';
import { AdminOnly, useIsAdmin } from '../../contexts/AuthContext';
import { VersionDialog } from '../../features/versions/VersionDialog';
import { VersionPlaces } from '../../features/versions/VersionPlaces';
import { Skeleton } from '../../components/skeleton';
import { useKeptState } from '../../hooks/useKeptState';
import { useListSearch } from '../../hooks/useListSearch';
import { api, type Server, type VersionList, type VersionPlace, type VersionRow } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';

const PAGE = 100;
/** 서버가 한 번에 주는 최대 줄 수(handlers/versions.go). */
const MAX_SHOWN = 5000;

/** 검색 결과에 빠졌을 수 있는 곳. 결과가 없다는 말을 설치되지 않았다는 말로 읽지 않게 한다. */
function Missing({ label, places }: { label: string; places: VersionPlace[] }) {
  if (places.length === 0) return null;
  return (
    <div className="space-y-intra type-body">
      <p className="text-text-muted">{label}</p>
      <VersionPlaces places={places} label={label} />
    </div>
  );
}

export function VersionsPage() {
  const isAdmin = useIsAdmin();
  const { params, query, search, setQuery, setParam, clearFilters } = useListSearch();
  const serverId = params.get('server') ?? '';
  const [servers, setServers] = useState<Server[] | null>(null);
  const [list, setList] = useState<{ q: string; data: VersionList } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // `더 보기`는 누른 그 조건에서만 이어진다.
  const scope = `${serverId}|${search}`;
  const [expandedScope, setExpandedScope] = useKeptState<string | undefined>('versions', undefined);
  const limit = expandedScope === scope ? MAX_SHOWN : PAGE;
  const [reloadKey, setReloadKey] = useState(0);
  const [dialog, setDialog] = useState<{ entry?: VersionRow } | null>(null);
  const [removing, setRemoving] = useState<VersionRow | null>(null);
  const [processing, setProcessing] = useState(false);
  const countRef = useRef<HTMLParagraphElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const reload = () => setReloadKey((n) => n + 1);

  useEffect(() => {
    // 거르기와 직접 입력에만 쓴다. 실패해도 목록은 보인다.
    api.getServers({ includeDocker: true }).then((rows) => setServers(rows ?? []), () => setServers([]));
  }, []);
  useEffect(() => {
    let active = true;
    // 검색은 입력이 멈춘 뒤 한 번 묻는다. 늦게 온 이전 조건의 결과는 버린다.
    const timer = setTimeout(() => {
      setLoading(true);
      api.getVersions({ q: search, serverId, limit }).then((data) => {
        if (active) { setList({ q: search, data }); setError(null); }
      }, (cause: unknown) => {
        if (active) { setList(null); setError(getErrorMessage(cause)); }
      }).finally(() => { if (active) setLoading(false); });
    }, search ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [search, serverId, limit, reloadKey]);

  const remove = async (row: VersionRow) => {
    setProcessing(true);
    try {
      await api.deleteVersion(row.id!);
      toast.success(`${row.name} ${row.version} 항목을 삭제했습니다`);
    } catch (cause) {
      // 다른 관리자가 먼저 지웠다: 바라던 결과가 이미 이뤄졌다.
      if (!(cause instanceof ApiError && cause.code === 'NOT_FOUND')) {
        toast.error(getErrorMessage(cause));
        setProcessing(false);
        return;
      }
    }
    setProcessing(false);
    setRemoving(null);
    reload();
  };

  const columns: ResourceColumn<VersionRow>[] = [
    {
      key: 'name', label: '이름', className: '@2xl:w-1/4', render: (row) => (
        <div className="min-w-0">
          <p className="wrap-anywhere type-label text-text">{row.name}</p>
          <p className={`${FOLD_ABOVE['@lg']} ${CELL_SECONDARY} wrap-anywhere tabular-nums text-text`}>{row.version}</p>
          {row.source && <p className={`${CELL_SECONDARY} wrap-anywhere text-text-muted`}>{row.source}에 포함된 패키지</p>}
          {row.manual && <p className={`${FOLD_ABOVE['@2xl']} ${CELL_SECONDARY} text-text-muted`}>직접 입력</p>}
        </div>
      ),
    },
    { key: 'version', label: '버전', className: '@2xl:w-1/4', hideBelow: '@lg', render: (row) => <span className="wrap-anywhere tabular-nums text-text">{row.version}</span> },
    { key: 'places', label: '쓰는 곳', render: (row) => <VersionPlaces places={row.places} label={`${row.name} ${row.version} 쓰는 곳`} /> },
    { key: 'manual', label: '수집', className: 'w-28', hideBelow: '@2xl', render: (row) => <span className="text-text-muted">{row.manual ? '직접 입력' : '자동'}</span> },
    ...(isAdmin ? [{
      key: 'actions', label: <span className="sr-only">작업</span>, className: 'w-16 @lg:w-20', align: 'right' as const, render: (row: VersionRow) => row.manual && (
        <OverflowMenu label={`${row.name} ${row.version} 더보기`} items={[
          { label: '수정', icon: Pencil, onSelect: () => setDialog({ entry: row }) },
          { label: '삭제', icon: Trash2, danger: true, onSelect: () => setRemoving(row) },
        ]} />
      ),
    }] : []),
  ];

  const data = list?.data;
  const searched = Boolean(list?.q);
  const more = data ? Math.min(data.total, MAX_SHOWN) - data.rows.length : 0;
  const total = data?.total.toLocaleString();
  const countText = !data || data.total === 0 ? ''
    : searched ? `검색 결과 ${total}개`
      : `주요 프로그램 ${total}개입니다.${data.packages ? ` 검색하면 설치된 패키지 ${data.packages.toLocaleString()}개도 함께 찾습니다.` : ''}`;
  const clear = () => { clearFilters(['server']); searchRef.current?.focus(); };
  return (
    <div>
      <PageHeader title="버전" menu>
        <AdminOnly><Button onClick={() => setDialog({})} disabled={!servers}><Plus />직접 입력</Button></AdminOnly>
      </PageHeader>
      <div className="page-stack">
        <ListToolbar foldActiveCount={serverId ? 1 : 0} search={
          <SearchInput ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery('')} maxLength={200}
            placeholder="이름, 버전 검색" aria-label="버전 목록 검색" />
        }>
          <Select aria-label="서버" wrapperClassName="w-full @xl:w-56" value={serverId} onChange={(event) => setParam('server', event.target.value)}>
            <option value="">전체 서버</option>
            {servers?.map((server) => <option key={server.id} value={server.id}>{server.name}</option>)}
          </Select>
        </ListToolbar>
        <div className="space-y-heading" aria-busy={loading || undefined}>
          {error && <LoadErrorBanner title="버전 목록을 불러오지 못했습니다" message={error} onRetry={reload} retrying={loading} />}
          {/* 늘 있는 상태 영역이다: 검색 결과 수가 바뀌면 화면 낭독기가 읽는다. `더 보기`를 누르면 포커스가 여기로 온다. */}
          <p ref={countRef} tabIndex={-1} role="status" className="type-body text-text-muted outline-none empty:hidden">{countText}</p>
          {!data && !error && <Skeleton className="h-4.5 w-96 max-w-full" />}
          {!data ? !error && <ResourceTableSkeleton label="버전 목록" />
            : data.rows.length > 0 ? <ResourceTable ariaLabel="버전 목록" rows={data.rows} columns={columns} rowKey={(row) => row.id ?? `${row.name}\n${row.version}`} />
              : searched ? (
                <EmptyState icon={Package} headingLevel="h2" compact title={`‘${list?.q}’ 검색 결과가 없습니다`}
                  description="Spring, Next.js처럼 앱 안에 포함된 라이브러리는 이 목록에 나오지 않습니다." action={{ label: '필터 해제', onClick: clear }} />
              ) : (
                <EmptyState icon={Package} headingLevel="h2" compact={Boolean(serverId)} title="아직 수집된 버전이 없습니다"
                  description="서버에 Docker Collector를 설치하거나 인프라나 앱을 연결하면 버전이 자동으로 표시됩니다." />
              )}
          {data && more > 0 && (
            <Button size="sm" variant="quiet" disabled={loading} onClick={() => { setExpandedScope(scope); countRef.current?.focus(); }}>{more.toLocaleString()}개 더 보기</Button>
          )}
        </div>
        {data && searched && (
          <div className="space-y-heading empty:hidden">
            <Missing label="버전을 보내지 않아 확인할 수 없는 서버" places={data.silent} />
            <Missing label="설치된 패키지를 읽지 못해 확인할 수 없는 곳" places={data.unread} />
          </div>
        )}
      </div>
      {dialog && <VersionDialog entry={dialog.entry} serverId={serverId} servers={servers ?? []} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />}
      <ConfirmDialog isOpen={removing !== null} onClose={() => setRemoving(null)} onConfirm={() => { if (removing) void remove(removing); }}
        title={`${removing?.name} ${removing?.version} 항목을 삭제할까요?`} message={`쓰는 곳: ${removing?.places[0].name}`} confirmLabel="삭제" isProcessing={processing} />
    </div>
  );
}
