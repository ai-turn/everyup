import { DotBreaks } from '../../../components/common/DotBreaks';
import { useListSearch } from '../../../hooks/useListSearch';
import { useLoaded } from '../../../hooks/useLoaded';
import { useCallback, useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatAgo } from '../../../utils/incidentFormat';
import { Button, ButtonLink, EmptyState, FilterChips, Pagination, SearchInput, ListSkeleton, ListToolbar, Select, StatusLight, FOLD_ABOVE, HIDE_BELOW } from '../../../components/common';
import { CELL_SECONDARY, useVisibleColumnCount } from '../../../components/common/tableColumns';
import { dateGroupLabel } from '../../../components/common/tableGroups';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { api, type AlertRule, type NotificationChannel, type NotificationHistory } from '../../../services/api';
import { getChannelStyle } from '../utils/channelMeta';
import { SeverityBadge } from './SeverityBadge';
import { GROUP_HEADER_CELL, HEAD_CELL, STACKED_HEAD } from '../../../components/common/tableColumns';
import { alertStatus, groupDeliveries, type SentAlert } from '../groupDeliveries';
import { historyStatus, targetParts, useTargetNames, type TargetNames } from '../ruleDisplay';
import { deliveryPaths, sentRule } from '../deliveryPath';
import { CARD_LINK } from '../../../components/common/cardLink';
import { tableRowLinkHandlers } from '../../../utils/tableRowLink';
import { RuleTargetName } from './RuleTargetName';
import { format } from 'date-fns';
import { useListView } from '../../../hooks/useListView';
import { useIsMobile } from '../../../hooks/useMediaQuery';
import { LoadErrorBanner } from '../../../components/common';
import { StatusShape } from '../../../components/common/StatusShape';
import { Tooltip, Truncate } from '../../../components/common/Tooltip';
import { describeDeliveryError } from '../deliveryError';
import { Funnel, Inbox, Pencil, Plus, Repeat, X } from 'lucide-react';
import { AdminOnly } from '../../../contexts/AuthContext';

// 유형 이름은 규칙 탭의 유형과 같은 말을 쓴다(A-11). 업타임은 저장값 두 개(endpoint·uptime)를 묶는다.
const HISTORY_TYPE_LABELS: Record<string, string> = {
  endpoint: '업타임',
  uptime: '업타임',
  api_request: 'API 요청',
  log: '로그',
  otel_metric: '메트릭',
  resource: '인프라',
  system: '시스템',
};

const HISTORY_TYPE_FILTERS = [
  { value: 'uptime', types: 'endpoint,uptime', label: '업타임' },
  { value: 'api_request', types: 'api_request', label: 'API 요청' },
  { value: 'log', types: 'log', label: '로그' },
  { value: 'otel_metric', types: 'otel_metric', label: '메트릭' },
  { value: 'resource', types: 'resource', label: '인프라' },
  { value: 'system', types: 'system', label: '시스템' },
];

const PAGE_SIZE = 25;
const PAGE_PARAM = ['page'] as const;
const NO_HISTORY: NotificationHistory[] = [];

const typeLabel = (type: string) => HISTORY_TYPE_LABELS[type] ?? type;

/** 없으면(null) 모든 상태다. */
type StatusFilter = 'sent' | 'failed';
type PeriodDays = 1 | 7 | 30;

interface NotificationHistoryTabProps {
  channels: NotificationChannel[];
  /** 이력의 ruleId를 규칙 이름으로 보인다. */
  rules: AlertRule[];
  /** 채널 조회에 성공했고 0개다. 조회 실패는 여기 들지 않는다 — 채널이 없다고 말하지 않는다. */
  noChannels?: boolean;
  onAddChannel?: () => void;
  /** 거를 것도 없는 빈 이력인지가 바뀔 때 알린다. 부모가 보기 전환을 숨긴다. */
  onNothingSentChange?: (nothingSent: boolean) => void;
}

/** 머리말의 갱신 상태와 이력 탭을 잇는다. 이력은 조건이 이 탭에 있어 스스로 불러온다. */
export interface HistoryRefreshProps {
  /** 바뀔 때마다 지금 조건으로 다시 불러온다. */
  refreshToken: number;
  onRefreshState: (state: { updatedAt: Date | null; failed: boolean }) => void;
}

const PERIOD_LABELS: Record<PeriodDays, string> = { 1: '최근 24시간', 7: '최근 7일', 30: '최근 30일' };

/** 빈 발송 이력(M12). 무엇이 언제 쌓이는지 말하고, 채널이 없으면 쌓이지 않는 이유와 첫 동작을 준다. 공용 EmptyState 하나로 그린다(alerts#44). */
export function HistoryEmpty({ title, noChannels, onAddChannel }: { title: string; noChannels?: boolean; onAddChannel?: () => void }) {
  return (
    <EmptyState
      icon={Inbox}
      title={title}
      headingLevel="h2"
      description={noChannels ? '알림 채널이 없어 규칙이 발동해도 알림을 보내지 않습니다.' : '알림을 보내면 이력이 여기에 표시됩니다.'}
    >
      {noChannels && onAddChannel && <AdminOnly><Button variant="secondary" onClick={onAddChannel}><Plus />채널 추가</Button></AdminOnly>}
    </EmptyState>
  );
}

/** 채널이 여럿인 알림에서 이 발송만 실패했다. 모두 실패했으면 상태 칸의 `실패`가 말한다. */
const failedAlone = (sent: NotificationHistory, { deliveries }: SentAlert) => sent.status === 'failed' && deliveries.some(({ status }) => status !== 'failed');

/** 글자 줄 안의 채널 이름들(채널 열이 없는 폭, 카드, 1열). 부모가 flex-wrap이다. */
function ChannelNames({ item }: { item: SentAlert }) {
  return item.deliveries.map(sent => (
    <span key={sent.id} className="wrap-anywhere">{sent.channelName}{failedAlone(sent, item) && <span className="ms-1 inline-flex"><StatusShape tone="error" size={8} label="실패" /></span>}</span>
  ));
}

/** 실패한 발송의 사유와 채널 수정 링크. 채널이 둘 이상이면 채널마다 이름을 앞에 적는다. 사유는 줄바꿈해 끝까지 보인다(A-10). 표와 카드가 같이 쓴다. */
function FailureReasons({ item }: { item: SentAlert }) {
  return item.deliveries.map(sent => <FailureReason key={sent.id} item={sent} named={item.deliveries.length > 1} />);
}

function FailureReason({ item, named }: { item: NotificationHistory; named: boolean }) {
  const mobile = useIsMobile();
  if (!item.errorMessage) return null;
  const reason = describeDeliveryError(item.errorMessage);
  return (
    <div className="relative flex w-fit flex-wrap items-center gap-2">
      {/* 원문(영어)은 툴팁으로 남긴다 — 채널 쪽에 문의할 때 쓴다(L14). */}
      <Tooltip content={reason === item.errorMessage ? undefined : item.errorMessage} focusable>
        <p className="min-w-0 break-words type-caption text-crit-text">
          <DotBreaks text={`${named ? `${item.channelName}: ` : ''}${reason}${item.retryCount > 0 ? ` · ${item.retryCount}회 재시도` : ''}`} />
        </p>
      </Tooltip>
      {item.status === 'failed' && (
        // 넓은 화면은 채널 탭의 수정과 같은 밀기 패널을 연다(`?tab=channels&edit=`). 전체 페이지로 열면 같은 폼이 두 틀이었다(2026-12-18).
        // 고스트 버튼의 왼쪽 패딩만큼 당겨 아이콘이 위 사유 글자와 같은 선에 선다.
        <AdminOnly><ButtonLink variant="ghost" size="sm" className="-ms-2.5" aria-label={named ? `${item.channelName} 채널 수정` : undefined}
          to={mobile ? `/alerts/channels/${item.channelId}/edit` : `/alerts?tab=channels&edit=${item.channelId}`}><Pencil />채널 수정</ButtonLink></AdminOnly>
      )}
    </div>
  );
}

/** 반복 알림의 비고: `최초`, `반복 2/6`, `확인 알림`, `확인으로 중지 (반복 1/6 뒤)`. 반복이 꺼진 규칙의 알림은 없다. */
function DeliveryNote({ item }: { item: NotificationHistory }) {
  if (!item.note) return null;
  return (
    <p className="flex items-center gap-1 type-caption text-text-muted">
      {item.note.startsWith('반복') && <Repeat aria-hidden />}
      {item.note}
    </p>
  );
}

function ruleName(item: NotificationHistory, rules: AlertRule[]): string | null {
  if (!item.ruleId) return null;
  return rules.find(rule => rule.id === item.ruleId)?.name ?? '삭제된 규칙';
}

/**
 * 발송 한 건이 무엇에 대한 것인가(DESIGN.md §4.5 발송 기록): 규칙이 있으면 그 대상(규칙 표와 같은 이름), 없으면 응답의 호스트·서비스 이름.
 * 전체 대상 규칙은 실제로 알린 대상 하나를 보인다. 알림 문장에는 대상 이름이 없다.
 * 대상이 곧 어디를 봐야 하는지라 유형(`인프라`) 자리를 대신한다. 둘 다 없으면 유형이다.
 */
function targetName(item: NotificationHistory, rules: AlertRule[], names: TargetNames): ReactNode {
  const rule = item.ruleId ? rules.find(row => row.id === item.ruleId) : undefined;
  const name = item.hostName ?? item.serviceName;
  if (!rule) return name ?? typeLabel(item.alertType);
  const sent = sentRule(rule, item, names);
  if (sent && (rule.serviceId || rule.agentId || !targetParts(sent, names).missingId)) return <RuleTargetName rule={sent} names={names} />;
  return name ?? <RuleTargetName rule={rule} names={names} />;
}

/** 대상의 이름. 행이 장애 화면으로 가면 대상은 알린 시각을 연 그 화면으로 가는 링크다(deliveryPaths). */
function HistoryTarget({ to, children }: { to: string | null; children: ReactNode }) {
  return to ? <Link to={to} className="relative link-underline">{children}</Link> : children;
}

type Paths = ReturnType<typeof deliveryPaths>;
/** 발송 하나가 가는 곳. 기간은 목록을 받은 시각에서 잰다. */
type PathsOf = (item: NotificationHistory) => Paths;

type HistoryGroup = { key: string; label: string; items: SentAlert[] };

function HistoryCards({ groups, rules, names, pathsOf }: { groups: HistoryGroup[]; rules: AlertRule[]; names: TargetNames; pathsOf: PathsOf }) {
  // 날짜 제목은 자기 묶음에 붙고(8px) 묶음끼리는 24px 떨어진다. 같은 간격이면 제목이 위아래 어느 묶음의 것인지 읽히지 않았다(alerts#54).
  return <div className="space-y-group">{groups.map(group => (
    <section key={group.key} aria-label={group.label} className="space-y-label">
      <h2 className="type-label text-text-muted">{group.label}</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{group.items.map(item => <HistoryCard key={item.id} item={item} rules={rules} names={names} paths={pathsOf(item)} />)}</div>
    </section>
  ))}</div>;
}

function HistoryCard({ item, rules, names, paths }: { item: SentAlert; rules: AlertRule[]; names: TargetNames; paths: Paths }) {
  const title = ruleName(item, rules) ?? typeLabel(item.alertType);
  return <article data-layout-card aria-label={item.message} className={`min-w-0 surface-card p-5 ${paths.row ? 'card-interactive relative' : ''}`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><DeliveryStatus item={item} />{item.severity && <SeverityBadge severity={item.severity} />}</div>
    {/* 카드가 표의 행과 같은 곳으로 간다. 안의 다른 링크와 사유 힌트는 카드 링크 위에 있다(relative). */}
    <p className="mt-3 wrap-anywhere type-body text-text">{item.message}</p><div className="mt-2 space-y-label"><p className="flex flex-wrap gap-x-3 break-words type-caption text-text-muted">{paths.row ? <Link to={paths.row} className={CARD_LINK}>{title}</Link> : <span>{title}</span>}<span><HistoryTarget to={paths.target}>{targetName(item, rules, names)}</HistoryTarget></span><ChannelNames item={item} /></p>
    <DeliveryNote item={item} /><FailureReasons item={item} /></div>
    <p className="mt-3 type-caption tabular-nums text-text-muted">{formatAgo(item.createdAt)} · {format(new Date(item.createdAt), 'M월 d일 HH:mm')}</p>
  </article>;
}

export function NotificationHistoryTab({ channels, rules, noChannels, onAddChannel, onNothingSentChange, refreshToken, onRefreshState }: NotificationHistoryTabProps & HistoryRefreshProps) {
  const { view } = useListView();
  // 행의 대상 이름과 링크는 규칙 표와 같은 이름 목록에서 만든다.
  const names = useTargetNames();
  const pathsOf: PathsOf = (item) => deliveryPaths(item, rules, names, updatedAt?.getTime() ?? Date.parse(item.createdAt));

  const { params, query: search, setQuery: setSearch, setParam, setValues, clearFilters: clearListFilters } = useListSearch(PAGE_PARAM);
  const status = params.get('status');
  const statusFilter: StatusFilter | null = status === 'sent' || status === 'failed' ? status : null;
  const typeFilter = HISTORY_TYPE_FILTERS.find(({ value }) => value === params.get('type'));
  const channelFilter = params.get('channel') ?? undefined;
  const periodDays: PeriodDays = params.get('period') === '1' ? 1 : params.get('period') === '30' ? 30 : 7;
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  // 쪽을 뺀 조건을 바꾸면 useListSearch가 쪽을 지워 첫 쪽부터 본다.
  const setPage = (value: number) => setValues({ page: value > 1 ? String(value) : null });
  const [debouncedSearch, setDebouncedSearch] = useState(search.trim());

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(handle);
  }, [search]);

  const alertType = typeFilter?.types;
  const query = useCallback((status: StatusFilter | null, limit: number, offset: number) => api.getNotificationHistory({
    status: status ?? undefined,
    alert_type: alertType,
    channel_id: channelFilter,
    q: debouncedSearch || undefined,
    from: new Date(Date.now() - periodDays * 86400_000).toISOString(),
    limit,
    offset,
  }), [alertType, channelFilter, debouncedSearch, periodDays]);
  // 받은 목록에 그 조건을 함께 둔다. 다른 조건의 목록은 불러오는 동안 흐리게만 남고, 실패하면 보이지 않는다.
  const conditions = JSON.stringify([statusFilter, alertType, channelFilter, debouncedSearch, periodDays, page]);
  const list = useLoaded(useCallback(async () => {
    const response = await query(statusFilter, PAGE_SIZE, (page - 1) * PAGE_SIZE);
    return { conditions, items: response.items ?? [], total: response.total || 0 };
  }, [query, statusFilter, page, conditions]));
  // 상태 칩의 개수는 다른 필터(유형, 채널, 기간, 검색)를 따르고 상태 선택은 따르지 않는다(서버 목록의 상태 칩과 같다).
  // 이력은 서버가 쪽을 나누므로 같은 조건의 건수(total)를 상태마다 한 건짜리 요청으로 받는다.
  const countsLoad = useLoaded(useCallback(async () => {
    const [sent, failed] = await Promise.all((['sent', 'failed'] as const).map(async (status) => (await query(status, 1, 0)).total || 0));
    return { query, sent, failed };
  }, [query]));
  // 건수를 모르면 0이라고 말하지 않는다. 목록 쪽 오류 배너가 실패를 알린다. undefined는 아직 모르는 것, null은 받지 못한 것이다.
  const counts = countsLoad.data && (!countsLoad.error || countsLoad.data.query === query) ? countsLoad.data : countsLoad.error ? null : undefined;

  const { reload: reloadList, updatedAt, error } = list, { reload: reloadCounts } = countsLoad;
  const seenToken = useRef(refreshToken);
  useEffect(() => {
    if (seenToken.current === refreshToken) return;
    seenToken.current = refreshToken;
    void reloadList();
    void reloadCounts();
  }, [refreshToken, reloadList, reloadCounts]);
  useEffect(() => { onRefreshState({ updatedAt, failed: error !== null }); }, [updatedAt, error, onRefreshState]);

  const stale = list.data !== undefined && list.data.conditions !== conditions;
  const shown = stale && error ? undefined : list.data;
  const history = shown?.items ?? NO_HISTORY;
  const total = shown?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // 보던 쪽이 없어졌으면(이력 정리, 주소를 직접 고침) 마지막 쪽을 본다.
  const beyond = !stale && !error && page > totalPages;
  useEffect(() => { if (beyond) setPage(totalPages); });

  // 발송 행을 알림 단위로 묶은 다음 날짜별로 나눈다. 표는 묶음마다 <tbody>와 그 머리 칸(scope=rowgroup)이고, 카드는 묶음마다 <section>이다.
  const groups = useMemo(() => {
    const out: HistoryGroup[] = [];
    for (const item of groupDeliveries(history, channels)) {
      const d = new Date(item.createdAt);
      const day = format(d, 'yyyy-MM-dd');
      const last = out[out.length - 1];
      if (last?.key === day) last.items.push(item);
      else out.push({ key: day, label: dateGroupLabel(d), items: [item] });
    }
    return out;
  }, [history, channels]);

  // 날짜 머리 칸이 보이는 열에만 걸친다. 숨은 열까지 걸치면 table-fixed가 폭을 숨은 열에 나눠 줬다(alerts#36).
  const tableRef = useRef<HTMLTableElement>(null);
  const span = useVisibleColumnCount(tableRef, 6, view !== 'card' && history.length > 0);

  // 필터를 건 빈 결과는 "보낸 적이 없다"가 아니다. 기간만 걸렸으면 그 기간 동안 없다고 말한다.
  const filtered = statusFilter !== null || typeFilter !== undefined || channelFilter !== undefined || debouncedSearch !== '';
  // 채널이 하나도 없고 기본 조건(최근 7일, 거르기 없음)에서 보낸 것도 없으면 거를 것이 없다: 검색·선택 줄을 두지 않는다(alerts#14).
  // 채널이 있으면 남긴다: 7일 동안 없어도 기간을 30일로 넓혀 볼 길이 있어야 한다. 보기 전환도 같은 조건으로 숨는다(AlertsDesktopView).
  const nothingSent = Boolean(noChannels && counts && counts.sent + counts.failed === 0 && !filtered && periodDays === 7);
  useEffect(() => { onNothingSentChange?.(nothingSent); }, [nothingSent, onNothingSentChange]);
  const clearFilters = () => {
    clearListFilters(['status', 'channel', 'type']);
    setDebouncedSearch('');
  };
  const empty = filtered
    ? <EmptyState icon={Funnel} title="조건에 맞는 발송 이력이 없습니다" headingLevel="h2" action={{ label: '필터 해제', icon: X, onClick: clearFilters }} />
    : <HistoryEmpty title={`${PERIOD_LABELS[periodDays]} 동안 보낸 알림이 없습니다`} noChannels={noChannels} onAddChannel={onAddChannel} />;

  // 상태 칩의 건수까지 온 뒤에 바꾼다. 칩이 없는 빈 이력에서 목록이 한 번 더 움직이지 않는다.
  const body = shown === undefined ? (error ? null : <ListSkeleton label="발송 이력" view={view} />)
    : history.length === 0 && (counts === undefined || stale || beyond) ? <ListSkeleton label="발송 이력" view={view} />
    : history.length === 0 ? empty
    : view === 'card' ? <HistoryCards groups={groups} rules={rules} names={names} pathsOf={pathsOf} /> : (
      // 열 역할(DESIGN.md §4.5): 규칙·메시지는 글자 열, 나머지는 고정 열. 좁아지면 채널(@4xl)은 규칙 아래 줄로, 심각도(@3xl)는 상태 아래로 접힌다.
      // 휴대폰(@lg 미만)은 1열이다: 상태·심각도·시각이 메시지 위 한 줄, 메시지, 규칙·채널 줄. 상태 열(96px)을 두면 메시지가 x=112부터 시작했다(2026-12-18).
      <div className="@container table-bleed">
        <table ref={tableRef} aria-label="발송 이력 표" className="w-full table-fixed border-b border-border">
          <thead className={STACKED_HEAD}>
            <tr className="border-b border-border">
              <th scope="col" className={`${HEAD_CELL} ${HIDE_BELOW['@lg']} w-32`}><span>시각</span></th>
              <th scope="col" className={`${HEAD_CELL} ${HIDE_BELOW['@lg']} w-24`}><span>상태</span></th>
              <th scope="col" className={`${HEAD_CELL} ${HIDE_BELOW['@lg']}`}><span>규칙</span></th>
              <th scope="col" className={`${HEAD_CELL} ${HIDE_BELOW['@4xl']} w-40 @5xl:w-52`}><span>채널</span></th>
              <th scope="col" className={HEAD_CELL}><span>메시지</span></th>
              <th scope="col" className={`${HEAD_CELL} ${HIDE_BELOW['@3xl']} w-20`}><span>심각도</span></th>
            </tr>
          </thead>
          {groups.map(group => (
            <tbody key={group.key}>
              <tr>
                {/* 날짜 머리는 자기 행들에 붙는다: 위 24px, 아래 6px(alerts#54). 1열에서는 위 16px: 행이 촘촘해 24px이면 날짜 줄이 행보다 넓게 떴다. */}
                <th scope="rowgroup" data-sticky-head colSpan={span} className={GROUP_HEADER_CELL}>
                  {group.label}
                </th>
              </tr>
              {group.items.map(item => <HistoryRow key={item.id} item={item} rules={rules} names={names} paths={pathsOf(item)} />)}
            </tbody>
          ))}
        </table>
      </div>
    );

  return (
    // 툴바 → 이력(또는 오류) 24px(group). 이력과 오류는 하나만 보인다.
    <div className="page-stack">
      {/* 검색과 선택이 한 줄, 상태 칩은 그 아래 줄이다(규칙 탭과 같음). 칩이 선택 사이에 끼면 넘칠 때 어색하게 접혔다(alerts#53). */}
      {!nothingSent && <div className="space-y-lead">
        {/* 휴대폰(목록 폭 @xl 미만)에서는 유형·채널·기간이 검색 옆 `필터` 버튼 아래로 접힌다(감사 로그와 같다). */}
        <ListToolbar foldActiveCount={[typeFilter !== undefined, channelFilter !== undefined, periodDays !== 7].filter(Boolean).length} search={
          <SearchInput
            value={search}
            onChange={e => setSearch(e.target.value)}
            onClear={() => setSearch('')}
            // 건수는 줄(알림)이 아니라 발송 단위다. 거른 결과 수를 검색창이 말한다(화면 낭독기에도, alerts#102).
            resultCount={shown === undefined || stale ? undefined : `발송 ${total.toLocaleString('ko-KR')}건`}
            placeholder="메시지 검색" aria-label="알림 메시지 검색"
          />
        }>
          {/* 선택 상자의 이름은 지금 값이 아니라 무엇을 고르는지다(alerts#17). */}
          <Select
            aria-label="유형"
            value={typeFilter?.value ?? ''}
            onChange={e => setParam('type', e.target.value || null)}
            wrapperClassName="w-full @xl:w-36"
          >
            <option value="">전체 유형</option>
            {HISTORY_TYPE_FILTERS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>

          <Select
            aria-label="채널"
            value={channelFilter ?? ''}
            onChange={e => setParam('channel', e.target.value || null)}
            wrapperClassName="w-full @xl:w-36"
          >
            <option value="">전체 채널</option>
            {channels.map(ch => (
              <option key={ch.id} value={ch.id}>{ch.name}</option>
            ))}
          </Select>

          <Select
            aria-label="기간"
            value={periodDays}
            onChange={e => setParam('period', e.target.value === '7' ? null : e.target.value)}
            wrapperClassName="col-span-2 w-full @xl:w-36"
          >
            <option value={1}>최근 24시간</option>
            <option value={7}>최근 7일</option>
            <option value={30}>최근 30일</option>
          </Select>
        </ListToolbar>
        {/* 거를 것이 없으면(성공·실패 모두 0, 상태를 고르지 않음) 칩을 두지 않는다: `성공 0 · 실패 0`만 남았다. */}
        {(counts === undefined || (counts && (counts.sent + counts.failed > 0 || statusFilter))) && <FilterChips ariaLabel="상태 필터" value={statusFilter} onChange={(value) => setParam('status', value)}
          options={[
            // 라벨과 모양은 행의 상태(historyStatus)와 같고, 개수는 발송 단위다. 0건이면 FilterChips가 같은 모양을 흐리게 그린다(§5.4).
            { value: 'failed', label: historyStatus('failed').label, count: counts?.failed, tone: historyStatus('failed').tone },
            { value: 'sent', label: historyStatus('sent').label, count: counts?.sent, tone: historyStatus('sent').tone },
          ]} />}
      </div>}

      {error && <LoadErrorBanner title="발송 이력을 불러오지 못했습니다" message={error} onRetry={() => { void reloadList(); void reloadCounts(); }} retrying={list.pending} />}
      {/* 쪽·필터를 바꾸는 동안 앞 목록을 흐리게 남긴다(API 요청과 같다). 같은 조건의 자동 갱신은 흐리게 하지 않는다. 지우면 누른 쪽 버튼이 사라져 포커스를 잃고 화면이 위로 튀었다. */}
      <div aria-busy={list.pending} className={`transition-opacity ${stale && history.length > 0 ? 'opacity-60' : ''}`}>
        {body}

        {/* 쪽은 발송 단위로 나눈다. 줄은 알림 단위라 줄 수와 다르므로 무엇을 센 것인지 적는다. 글자는 표의 칸처럼 16px 안에 선다. */}
        {total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
            <p className="type-caption tabular-nums text-text-muted">
              {`발송 ${total.toLocaleString('ko-KR')}건 중 ${((page - 1) * PAGE_SIZE + 1).toLocaleString('ko-KR')}~${Math.min(page * PAGE_SIZE, total).toLocaleString('ko-KR')}`}
            </p>
            <Pagination
              page={page}
              totalPages={totalPages}
              onChange={setPage}
              previousLabel="이전"
              nextLabel="다음"
            />
          </div>
        )}
      </div>
    </div>
  );
}

function DeliveryStatus({ item }: { item: SentAlert }) {
  const display = alertStatus(item.deliveries);
  return display.tone === 'error' ? <StatusLight {...display} /> : <span className="type-label-sm text-text-muted">{display.label}</span>;
}

function HistoryRow({ item, rules, names, paths }: { item: SentAlert; rules: AlertRule[]; names: TargetNames; paths: Paths }) {
  const created = new Date(item.createdAt);
  const title = ruleName(item, rules) ?? typeLabel(item.alertType);
  const target = <HistoryTarget to={paths.target}>{targetName(item, rules, names)}</HistoryTarget>;
  // 행의 주 링크는 규칙 이름이다(§4.5 상세로 이동하는 행). 좁은 표에서는 접힌 줄의 이름이 같은 링크다.
  const titleLink = paths.row && <Link to={paths.row} data-row-link className="wrap-anywhere text-text">{title}</Link>;
  return (
    <tr
      // 실패는 상태 칸의 점·문구가 말한다 — 행 전체를 붉게 칠하지 않는다(DESIGN §9.3).
      // 칸은 위쪽 맞춤이다(§4.5): 메시지가 여러 줄이면 상태가 세로 가운데로 내려앉았다.
      // 갈 곳이 있는 행만 hover 채움과 행 링크가 있다. 시스템 알림과, 규칙이나 대상이 지워진 알림은 갈 곳이 없다.
      {...(paths.row ? tableRowLinkHandlers : {})}
      className={`border-t border-border align-top transition-colors ${paths.row ? 'table-row-link hover:bg-surface-hover' : ''}`}
    >
      <td className={`${HIDE_BELOW['@lg']} px-4 cell type-control tabular-nums text-text-muted`}>
        <time dateTime={item.createdAt}>{format(created, 'HH:mm')}</time>
      </td>
      {/* 상태·심각도·채널은 행의 첫 줄(20px)에 선다: 12px 글자와 24px 배지가 각자 줄 높이를 만들면 첫 줄이 3px씩 내려앉았다. */}
      <td className={`${HIDE_BELOW['@lg']} px-4 cell type-control`}>
        <DeliveryStatus item={item} />
        {item.severity && <div className={`${FOLD_ABOVE['@3xl']} mt-intra`}><SeverityBadge severity={item.severity} /></div>}
      </td>
      <td className={`${HIDE_BELOW['@lg']} px-4 cell`}>
        {/* 잘린 이름·보조 줄은 잘렸을 때만 힌트가 생기고 키보드로도 열린다(alerts#1). */}
        {titleLink ? <p className="type-body">{titleLink}</p> : <Truncate as="p" text={title} className="type-body text-text" />}
        {/* 둘째 줄은 유형 대신 대상이다: 어느 서버·앱의 알림인지(유형은 유형 필터와 규칙 탭이 말한다).
            위 링크와 8px 띄운다: 4px이면 두 링크의 가운데가 24px보다 가까워 손가락으로 잘못 눌렀다(WCAG 2.5.8). */}
        <p className="mt-2 type-caption-stack wrap-anywhere text-text-muted">{target}</p>
        <p className={`${FOLD_ABOVE['@4xl']} flex flex-wrap gap-x-3 ${CELL_SECONDARY} text-text-muted`}><ChannelNames item={item} /></p>
      </td>
      <td className={`${HIDE_BELOW['@4xl']} px-4 cell`}>
        {/* 아이콘 24px이 20px 줄 밖으로 2px씩 나가므로 줄 사이는 8px이다. */}
        <ul className="space-y-label">
          {item.deliveries.map(sent => {
            const style = getChannelStyle(sent.channelType);
            return <li key={sent.id} className="flex h-5 min-w-0 items-center gap-2">
              <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${style.bg}`}>
                <ChannelIcon type={sent.channelType} size={13} className={style.text} />
              </div>
              <Truncate text={sent.channelName} className="type-control text-text" />
              {failedAlone(sent, item) && <StatusShape tone="error" size={8} label="실패" />}
            </li>;
          })}
        </ul>
      </td>
      <td className="space-y-intra px-4 cell">
        {/* 1열: 상태·심각도는 메시지 위 한 줄이고 시각은 그 줄 오른쪽이다. */}
        <div className={`${FOLD_ABOVE['@lg']} flex items-center gap-2`}>
          <DeliveryStatus item={item} />
          {item.severity && <SeverityBadge severity={item.severity} />}
          <span className="ml-auto whitespace-nowrap type-caption tabular-nums text-text-muted">{formatAgo(created)} · {format(created, 'HH:mm')}</span>
        </div>
        {/* 메시지는 행의 주인공이라 두 줄까지 보이고, 더 길면 힌트로 끝까지 읽힌다. */}
        <Truncate as="p" lines={2} text={item.message} className="type-body text-text" />
        <DeliveryNote item={item} />
        <FailureReasons item={item} />
        <p className={`${FOLD_ABOVE['@lg']} flex flex-wrap gap-x-3 gap-y-2 ${CELL_SECONDARY} text-text-muted`}>
          <span className="wrap-anywhere">{titleLink || title}</span>
          <span className="wrap-anywhere">{target}</span>
          <ChannelNames item={item} />
        </p>
      </td>
      <td className={`${HIDE_BELOW['@3xl']} px-4 cell`}>
        {item.severity && <div className="flex h-5 items-center"><SeverityBadge severity={item.severity} /></div>}
      </td>
    </tr>
  );
}
