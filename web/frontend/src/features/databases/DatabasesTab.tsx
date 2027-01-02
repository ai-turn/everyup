import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Database, Hourglass, Plus } from 'lucide-react';
import { Button, EmptyState, LoadErrorBanner, OverflowMenu, Select, StatusLight, type GlobalTimeRange } from '../../components/common';
import { isPast, readRange, writeRange } from '../../components/common/timeRange';
import { AdminOnly, useIsAdmin } from '../../contexts/AuthContext';
import { api, type DatabaseStatus } from '../../services/api';
import { useBreakpoint } from '../../hooks/useMediaQuery';
import { staleClass, useHeldQuery } from '../../hooks/useHeldQuery';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { useTimeRange } from '../../hooks/useTimeRange';
import { formatDuration } from '../../utils/incidentFormat';
import { ScopeBar } from '../servers/components/ServerAppTab';
import { SharedTimeCursor } from '../../components/charts';
import { useDatabaseMoment } from '../targets/momentTarget';
import type { ServerRow } from '../servers/serverStatus';
import { BlockedHistory, BlockedQueriesCard } from './BlockedQueries';
import { DatabaseAddDialog } from './DatabaseAddDialog';
import { DatabaseDisconnectDialog } from './DatabaseCommand';
import { DatabaseConnection } from './DatabaseConnection';
import { DatabaseQueryTable } from './DatabaseQueryTable';
import { DatabaseStateCards } from './DatabaseStateCards';
import { DatabaseTrendCards, TrendCardsSkeleton } from './DatabaseTrendCards';
import { loadHistory } from './databaseTrends';
import { ADD_DATABASE, byDatabaseState, connectable, databaseState, kindText } from './databaseValues';

/** 머리말의 상태. 무엇이 문제인지는 바로 아래 카드와 그래프가 말하므로 여기서는 낱말만 쓴다. 연결이 끊긴 것만은 여기서 이유를 말한다. */
function stateLabel(db: DatabaseStatus): string {
  const { state, detail } = databaseState(db);
  return state === 'warn' && db.status === 'collecting' ? '확인 필요' : detail;
}

/** 서버 상세의 `DB` 탭. 언제부터 느려졌고 어느 쿼리 때문인지를 한 화면에서 찾는다(DESIGN.md §4.7). 종류마다 같은 틀에 그 DB가 주는 값만 넣는다. */
export function DatabasesTab({ row, refreshKey, onRetry, onChanged, onDeleted }: {
  row: ServerRow; refreshKey: number; onRetry: () => void; onChanged: () => Promise<void>; onDeleted: (id: string) => void;
}) {
  const [params, setParams] = useLiveSearchParams();
  const { range } = useTimeRange();
  const [dialog, setDialog] = useState<'add' | 'command' | 'disconnect' | null>(null);
  const items = [...row.targets.databases].sort(byDatabaseState);
  // 처음에는 확인이 필요한 DB를 연다. 보는 동안 상태가 바뀌어도 보던 DB가 바뀌지 않는다.
  const [firstId] = useState(() => items[0]?.id);
  const db = items.find(({ id }) => id === params.get('db')) ?? items.find(({ id }) => id === firstId) ?? items[0];

  // 정렬은 이어 가고 펼친 쿼리는 앞 DB의 것이라 버린다.
  const select = (id: string) => setParams((current) => {
    const sort = current.get('sort');
    return writeRange(new URLSearchParams({ db: id, ...(sort && { sort }) }), readRange(current));
  });
  const wide = useBreakpoint('sm');
  const action = <AdminOnly>{wide ? <Button variant="secondary" collapseLabel onClick={() => setDialog('add')}><Plus />{ADD_DATABASE}</Button>
    : <OverflowMenu items={[{ label: ADD_DATABASE, icon: Plus, onSelect: () => setDialog('add') }]} />}</AdminOnly>;
  const close = () => setDialog(null);
  const dialogs = <>
    {(dialog === 'add' || (dialog === 'command' && db)) && <DatabaseAddDialog key={dialog} row={row} existing={dialog === 'command' ? db : undefined} onClose={close}
      onCreated={(created) => { select(created.id); void onChanged(); }} onOpen={() => { close(); void onChanged(); }} />}
    {dialog === 'disconnect' && db && <DatabaseDisconnectDialog db={db} serverName={row.server.name} onClose={close}
      onDeleted={() => { close(); setParams((current) => { current.delete('db'); current.delete('query'); return current; }, { replace: true }); onDeleted(db.id); }} />}
  </>;

  // 창은 본문과 나란히 늘 같은 자리에 둔다. 첫 DB를 추가하면 본문이 바뀌는데, 그때 창이 다시 마운트되면 명령 대신 고르는 단계로 돌아간다.
  return <>
    {db ? <DatabaseView db={db} items={items} row={row} range={range} refreshKey={refreshKey} action={action} onSelect={select} onDialog={setDialog} onChanged={onChanged} />
      : row.databasesUnknown ? <LoadErrorBanner inline title="DB를 불러오지 못했습니다" onRetry={onRetry} /> : <NoDatabases serverId={row.server.id} onAdd={() => setDialog('add')} />}
    {dialogs}
  </>;
}

function DatabaseView({ db, items, row, range, refreshKey, action, onSelect, onDialog, onChanged }: {
  db: DatabaseStatus; items: DatabaseStatus[]; row: ServerRow; range: GlobalTimeRange; refreshKey: number; action: ReactNode;
  onSelect: (id: string) => void; onDialog: (dialog: 'command' | 'disconnect') => void; onChanged: () => Promise<void>;
}) {
  const uptime = db.now?.uptimeSeconds;
  const kind = kindText(db);
  // 지난 시간을 볼 때는 지금의 사실을 뺀다.
  const facts = isPast(range) ? [] : [kind !== db.name && kind, uptime !== undefined && `실행 시간 ${formatDuration(uptime >= 86_400 ? Math.floor(uptime / 86_400) * 86_400 : uptime)}`].filter(Boolean);
  const bar = (
    <ScopeBar action={action} meta={<>
      <StatusLight tone={databaseState(db).state} label={stateLabel(db)} />
      <span className="type-caption tabular-nums text-text-muted">{facts.join(' · ')}</span>
    </>}>
      {items.length > 1 ? (
        <Select aria-label="DB" value={db.id} onChange={(event) => onSelect(event.target.value)} wrapperClassName="w-full sm:w-48" className="font-medium">
          {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
      ) : <span className="min-w-0 wrap-anywhere font-medium text-text">{db.name}</span>}
    </ScopeBar>
  );
  return (
    <div className="space-y-section">
      {db.status === 'waiting'
        ? <div className="space-y-heading">{bar}<EmptyState icon={Hourglass} title="첫 값을 기다리는 중입니다" description={`${row.server.name}에서 연결 명령을 실행하면 30초 안에 값이 표시됩니다.`} headingLevel="h2">
          <AdminOnly><Button onClick={() => onDialog('command')}>연결 명령 보기</Button></AdminOnly>
        </EmptyState></div>
        : <DatabaseBody key={db.id} db={db} row={row} bar={bar} range={range} refreshKey={refreshKey} />}
      <DatabaseConnection key={`${db.id} 연결`} db={db} serverName={row.server.name} names={items.filter(({ id }) => id !== db.id).map(({ name }) => name)}
        onRenamed={onChanged} onShowCommand={() => onDialog('command')} onDisconnect={() => onDialog('disconnect')} />
    </div>
  );
}

/** 연결한 DB가 없는 탭. 이 서버에서 찾은 DB가 있으면 무엇을 연결할 수 있는지 함께 말한다. */
function NoDatabases({ serverId, onAdd }: { serverId: string; onAdd: () => void }) {
  const admin = useIsAdmin();
  const [found, setFound] = useState<string[]>([]);
  useEffect(() => {
    if (!admin) return;
    let active = true;
    // 찾지 못해도 추가할 수 있으므로 실패는 창에서 말한다.
    api.getFoundDatabases(serverId).then((list) => { if (active) setFound(connectable(list ?? []).map(kindText)); }).catch(() => undefined);
    return () => { active = false; };
  }, [serverId, admin]);
  return (
    <EmptyState icon={Database} title="아직 추가한 DB가 없습니다" headingLevel="h2"
      description={!admin ? '관리자가 추가하면 여기에 표시됩니다.' : `${found.length > 0 ? `이 서버에 ${found.join(', ')} DB가 있습니다. ` : ''}DB를 추가하면 응답 시간과 느린 쿼리, 막힌 쿼리를 볼 수 있습니다.`}>
      {admin && <Button onClick={onAdd}><Plus />{ADD_DATABASE}</Button>}
    </EmptyState>
  );
}

function DatabaseBody({ db, row, bar, range, refreshKey }: { db: DatabaseStatus; row: ServerRow; bar: ReactNode; range: GlobalTimeRange; refreshKey: number }) {
  const moment = useDatabaseMoment(row, db);
  const load = useCallback(() => loadHistory(db.id, range), [db.id, range]);
  const { data, stale, error, retry, retrying } = useHeldQuery(load, db.id, range, refreshKey);
  // 지금 막힌 것은 고른 시간과 상관없이 따로 받는다. 머리말의 상태(db)를 새로 받을 때마다 함께 받으므로 둘의 갱신 주기가 같다.
  const loadNow = useCallback(() => api.getDatabaseBlocks(db.id, '1h'), [db]);
  const now = useHeldQuery(loadNow, db.id, 'now');
  const past = data !== null && isPast(data.range);
  const empty = data !== null && data.points.length === 0 && (past || !db.now);
  const blocks = data?.blocks ?? [], current = now.data ?? [];
  const blocksFailed = now.error !== null || data?.blocks === null;
  const faded = staleClass(stale);
  const ready = (data !== null || error !== null) && (now.data !== null || now.error !== null);
  // 위의 그래프 셋과 아래의 작은 그래프가 같은 시각을 함께 보인다.
  return <SharedTimeCursor>
    <div className="space-y-heading">
      {bar}
      {error && <LoadErrorBanner inline={!data} title={data ? '최신 그래프를 불러오지 못했습니다' : '그래프를 불러오지 못했습니다'} message={data ? '이전에 불러온 정보입니다.' : error} onRetry={retry} retrying={retrying} />}
      {blocksFailed && <LoadErrorBanner inline title="막힌 쿼리를 불러오지 못했습니다" message={now.error !== null && current.length > 0 ? '이전에 불러온 정보입니다.' : undefined} onRetry={() => { retry(); now.retry(); }} retrying={retrying || now.retrying} />}
      {/* 카드와 그래프를 함께 보인다. 따로 나타나면 그래프가 밀린다. */}
      {ready ? <>
        <BlockedQueriesCard kind={db.kind} blocks={current} />
        {data && <div aria-busy={stale} className={faded}>
          {empty ? <EmptyState compact icon={Hourglass} title="이 기간에 받은 값이 없습니다" headingLevel="h2" /> : <DatabaseTrendCards db={db} history={data} target={moment} />}
        </div>}
      </> : <div role="status" className="space-y-heading">
        <span className="sr-only">DB의 값을 불러오는 중…</span>
        {db.attention.some(({ reason }) => reason === 'blocked') && <div aria-hidden="true" className="h-52 surface-card" />}
        <TrendCardsSkeleton />
      </div>}
    </div>
    {!empty && !db.missing.some(({ value, reason }) => value === 'queries' && reason !== 'notReceived') && <DatabaseQueryTable db={db} range={range} refreshKey={refreshKey} />}
    {ready && data && !empty && <div className={`space-y-section ${faded}`}>
      <BlockedHistory blocks={blocks} current={current} window={data.window} />
      <DatabaseStateCards db={db} history={data} target={moment} />
    </div>}
  </SharedTimeCursor>;
}
