import { useCallback, useMemo, useState } from 'react';
import { CopyButton, ExpandToggle, ICON_ACTION_SM, LoadErrorBanner, ResourceTable, ResourceTableSkeleton, Section, Stat, type GlobalTimeRange, type ResourceColumn } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { isPast, rangeName, windowOf } from '../../components/common/timeRange';
import { Sparkline } from '../../components/charts/Sparkline';
import { api, type DatabaseKind, type DatabaseQuery, type DatabaseQuerySort, type DatabaseStatus } from '../../services/api';
import { copyOrWarn } from '../../hooks/useClipboardCopy';
import { useRetentionNote } from '../../hooks/useRetentionNote';
import { staleClass, useHeldQuery } from '../../hooks/useHeldQuery';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { formatTableTime, hasDatedTimes, unitGap } from '../../utils/incidentFormat';
import { expandLabel } from '../api-requests/requestInsights';
import { formatSql, indexHint, queryTrend } from './databaseQueries';
import { bytesText, formatCount, formatRate, formatResponse, workNoun } from './databaseValues';
import { SqlText } from './SqlText';

const FIRST = 8, MOST = 200;
const SORTS: Record<DatabaseQuerySort, string> = { time: '시간을 많이 쓴', avg: '평균 시간이 긴', calls: '자주 실행된' };
/** 수집기가 쿼리를 몇 번 읽은 뒤에야 보내는 DB. 수집 중인데 목록이 비어 있으면 연결한 직후다. */
const SLOW_START: DatabaseKind[] = ['mysql', 'mariadb', 'oracle'];
/** MongoDB는 실행 횟수를 세지 않고, 오래 걸린 쿼리만 하나씩 남긴다. */
const SLOW_ONLY = '느린 쿼리만(기본 100ms 이상)';
const OTHER = 0;

interface Held { range: GlobalTimeRange; window: [number, number]; step: number; total: number; queries: DatabaseQuery[]; other?: DatabaseQuery }

/**
 * 시간을 많이 쓴 쿼리: 8개 먼저, `모두 보기`로 200개까지. 정렬과 펼친 쿼리는 주소에 남긴다(링크를 받은 사람이 같은 쿼리를 본다).
 * 뒤로 가기는 시간의 앞 단계로 가야 하므로 기록은 쌓지 않는다.
 */
export function DatabaseQueryTable({ db, range, refreshKey }: { db: DatabaseStatus; range: GlobalTimeRange; refreshKey: number }) {
  const [params, setParams] = useLiveSearchParams();
  const sort = (Object.keys(SORTS) as DatabaseQuerySort[]).find((key) => key === params.get('sort')) ?? 'time';
  const openId = Number(params.get('query')) || undefined;
  const [expanded, setExpanded] = useState(false);
  const set = (key: string, value: string | undefined) => setParams((current) => { if (value) current.set(key, value); else current.delete(key); return current; }, { replace: true });

  const limit = expanded ? MOST : FIRST;
  const load = useCallback(async (): Promise<Held> => {
    const window = windowOf(range);
    const list = await api.getDatabaseQueries(db.id, range, sort, limit);
    // 쿼리의 추이는 기록이 있는 때부터 그린다. 보존 기간보다 긴 기간에서 앞이 0이면 그때 처음 실행된 것처럼 보인다.
    const first = Math.min(...[...(list.queries ?? []), ...(list.other ? [list.other] : [])].flatMap(({ trend }) => trend[0] ? Date.parse(trend[0].at) : []));
    if (Number.isFinite(first)) window[0] = Math.max(window[0], first);
    return { range, window, step: list.stepSeconds * 1000, total: list.total, queries: list.queries ?? [], other: list.other };
  }, [db.id, range, sort, limit]);
  const { data, stale, error, retry, retrying } = useHeldQuery(load, db.id, `${range} ${sort} ${limit}`, refreshKey);
  const noun = workNoun(db.kind);
  const title = `${SORTS[sort]} ${noun}`;

  // 주소의 쿼리가 보이는 줄에 없으면(링크, 정렬을 바꾼 뒤) 하나만 받아 맨 위에 더한다.
  const missing = openId !== undefined && data !== null && !stale && !data.queries.some(({ id }) => id === openId) ? openId : undefined;
  const loadOne = useCallback(async () => missing === undefined ? null : (await api.getDatabaseQuery(db.id, missing, range)).query, [db.id, missing, range]);
  const one = useHeldQuery(loadOne, `${db.id} ${missing ?? ''}`, range, refreshKey).data;

  const retention = useRetentionNote('databases', useMemo(() => windowOf(range), [range]));

  if (!data) return (
    <Section title={title}>{error ? <LoadErrorBanner inline title={`${noun} 목록을 불러오지 못했습니다`} message={error} onRetry={retry} retrying={retrying} /> : <ResourceTableSkeleton label={`${noun} 목록`} rows={FIRST} />}</Section>
  );

  const all = data.queries.length >= Math.min(data.total, MOST);
  const rows = [...(missing !== undefined && one ? [one] : []), ...data.queries, ...(all && data.other ? [{ ...data.other, id: OTHER }] : [])];
  const databases = new Set(data.queries.map((query) => query.database)).size > 1;
  const by = (key: DatabaseQuerySort) => ({ dir: sort === key ? 'desc' as const : null, onToggle: () => set('sort', key === 'time' ? undefined : key) });
  // 막대와 추이가 옆 칸의 글자와 같은 높이에 서도록 칸마다 20px 한 줄의 가운데에 둔다.
  const LINE = 'flex h-5 items-center justify-end type-caption text-text';
  const columns: ResourceColumn<DatabaseQuery>[] = [
    { key: 'text', label: noun, render: (query) => <div className="flex h-5 min-w-0 items-center">{query.id === OTHER ? <span className="truncate type-caption text-text-muted">그 밖의 {noun}</span> : <span className="min-w-0 flex-1"><SqlText text={query.text} /></span>}</div> },
    { key: 'calls', label: '초당 실행', align: 'right', className: 'w-28', hideBelow: '@2xl', sort: by('calls'), render: (query) => <span className={LINE}>{formatRate(query.callsPerSecond)}</span> },
    { key: 'avg', label: '평균 시간', align: 'right', className: 'w-28', hideBelow: '@lg', sort: by('avg'), render: (query) => <span className={LINE}>{formatResponse(query.avgMs)}<span className="ml-1 text-text-faint">ms</span></span> },
    { key: 'time', label: '시간 비중', align: 'right', className: 'w-28 @3xl:w-48', sort: by('time'), render: ({ sharePercent: share }) => (
      <span className={`${LINE} gap-3`}>
        <span aria-hidden="true" className="hidden h-1 w-20 shrink-0 rounded-full bg-border-strong @3xl:block"><span className="block h-1 rounded-full bg-fill-neutral" style={{ width: `${Math.min(100, share)}%` }} /></span>
        <span className="w-12 shrink-0">{share > 0 && share < 0.1 ? '<0.1' : share.toFixed(1)}<span className="text-text-faint">%</span></span>
      </span>
    ) },
    { key: 'trend', label: '추이', align: 'right', className: 'w-32', hideBelow: '@4xl', render: (query) => {
      const values = queryTrend(query.trend, data.window, data.step).map((point) => point.ms);
      // 고른 쿼리의 선이 칸의 맨 위에 붙지 않고 옆 칸의 글자 높이에 오게, 가운데 값이 칸의 절반을 넘지 않는다.
      const usual = [...values].sort((a, b) => a - b)[values.length >> 1];
      return query.trend.length > 0 && <span className={LINE}><Sparkline small values={values} yMax={2 * usual} /></span>;
    } },
    { key: 'open', label: <span className="sr-only">펼치기</span>, align: 'right', className: 'w-16', render: (query) => query.id === OTHER ? null
      : <ExpandToggle data-row-link expanded={openId === query.id} label={`${noun} 자세히`} onClick={() => set('query', openId === query.id ? undefined : String(query.id))} /> },
  ];

  return (
    <Section title={title} meta={[data.total > 0 && `${rangeName(data.range)} · ${data.total.toLocaleString()}개${data.total > data.queries.length ? ` 중 ${data.queries.length}개` : ''}`, db.kind === 'mongodb' && SLOW_ONLY, retention?.text].filter(Boolean).join(' · ') || undefined}
      actions={data.total > FIRST && <button type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)} className="inline-flex min-h-11 cursor-pointer items-center type-caption text-text-muted link-underline sm:min-h-0">
        {expanded ? `${FIRST}개만 보기` : expandLabel(Math.min(MOST, data.total), data.total)}
      </button>}>
      <div aria-busy={stale} className={`space-y-label ${staleClass(stale)}`}>
        {error && <LoadErrorBanner inline title={`최신 ${noun} 목록을 불러오지 못했습니다`} message="이전에 불러온 정보입니다." onRetry={retry} retrying={retrying} />}
        {rows.length === 0 ? <p className="py-3 type-body text-text-muted">{SLOW_START.includes(db.kind) && !isPast(data.range) ? `${noun} 목록은 연결하고 2~3분 뒤부터 표시됩니다.` : db.kind === 'mongodb' ? `이 기간에 느린 ${noun} 없음` : `이 기간에 실행된 ${noun} 없음`}</p>
          : <ResourceTable ariaLabel={title} rows={rows} columns={columns} rowKey={(query) => query.id}
              renderDetails={(query) => openId === query.id && <QueryDetail query={query} held={data} kind={db.kind} showDatabase={databases} />} />}
      </div>
    </Section>
  );
}

function QueryDetail({ query, held: { range, window, step }, kind, showDatabase }: { query: DatabaseQuery; held: Held; kind: DatabaseStatus['kind']; showDatabase: boolean }) {
  const past = isPast(range);
  const noun = workNoun(kind);
  const hint = indexHint(query);
  const trend = queryTrend(query.trend, window, step);
  const last = trend[trend.length - 1];
  const text = formatSql(query.text);
  const row = kind === 'mongodb' ? '문서' : '행';
  const facts = ([
    ['실행당 읽은 양', query.bytesReadPerCall !== undefined && bytesText(query.bytesReadPerCall)],
    [`실행당 읽은 ${row}`, query.rowsExaminedPerCall !== undefined && formatCount(query.rowsExaminedPerCall)],
    [`실행당 반환 ${row}`, query.rowsReturnedPerCall !== undefined && formatCount(query.rowsReturnedPerCall)],
    ['첫 실행', query.firstSeenAt && formatTableTime(query.firstSeenAt, hasDatedTimes([query.firstSeenAt]))],
    ['데이터베이스', showDatabase && query.database],
  ] as const).filter((fact): fact is readonly [typeof fact[0], string] => Boolean(fact[1]));
  const mini = (title: string, field: 'rate' | 'avg', value: string, unit: string) => {
    const top = Math.max(0, ...trend.map((point) => point[field]));
    return (
      <div className="min-w-0 space-y-label">
        <Stat label={title} value={<span className="type-stat">{value}<span className={`${unitGap(unit)} type-control text-text-faint`}>{unit}</span></span>} />
        <Sparkline trend={{ points: trend.map((point) => ({ t: Math.min(window[1], Math.max(window[0], point.t + step / 2)), v: point[field] })), window, yMax: top * 1.1 || 1 }} />
      </div>
    );
  };
  return (
    <div className="grid grid-cols-1 gap-group @4xl:grid-cols-2">
      <div className="min-w-0 space-y-item">
        <div className="flex items-start gap-2 surface-sunken py-2 pr-1 pl-3">
          <div data-scroll-y className="max-h-80 min-w-0 flex-1 overflow-y-auto py-1.5"><SqlText text={text} wrap /></div>
          <CopyButton onCopy={() => copyOrWarn(query.text)} title={`${noun} 복사`} className={ICON_ACTION_SM} />
        </div>
        {hint && <p className="flex items-start gap-1.5 type-caption text-text"><span className="flex h-4.5 shrink-0 items-center"><StatusShape tone="warn" size={8} /></span><span className="min-w-0 wrap-anywhere">{hint}</span></p>}
      </div>
      <div className="min-w-0 space-y-group">
        {trend.length > 1 && <div className="grid grid-cols-2 gap-group">
          {mini(past ? '초당 실행 · 평균' : '현재 초당 실행', 'rate', formatRate(past ? query.callsPerSecond : last?.rate ?? 0), '회')}
          {mini(past ? '평균 시간' : '현재 평균 시간', 'avg', formatResponse(past ? query.avgMs : last?.avg ?? 0), 'ms')}
        </div>}
        {facts.length > 0 && <dl className="grid grid-cols-2 gap-group sm:grid-cols-3">{facts.map(([label, value]) => <div key={label} className="min-w-0">
          <dt className="type-caption text-text-muted">{label}</dt><dd className="mt-intra wrap-anywhere type-label tabular-nums text-text">{value}</dd>
        </div>)}</dl>}
      </div>
    </div>
  );
}
