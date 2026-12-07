import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { Button, ButtonLink, FilterChips, Pagination, SearchInput, ListToolbar, Select, StatusLight, FOLD_ABOVE, HIDE_BELOW } from '../../../components/common';
import { ChannelIcon } from '../../../components/icons/ChannelIcons';
import { api, type AlertRule, type NotificationChannel, type NotificationHistory } from '../../../services/api';
import { getChannelStyle } from '../utils/channelMeta';
import { SeverityBadge } from './SeverityBadge';
import { historyStatus } from '../ruleDisplay';
import { formatDistanceToNow, format, isToday, isYesterday } from 'date-fns';
import { ko } from 'date-fns/locale';
import { useListView } from '../../../hooks/useListView';
import { getErrorMessage } from '../../../utils/errors';
import { LoadErrorBanner } from '../../../components/common';
import { Tooltip } from '../../../components/common/Tooltip';
import { describeDeliveryError } from '../deliveryError';
import { Inbox, LoaderCircle, Repeat } from 'lucide-react';
import { AdminOnly } from '../../../contexts/AuthContext';

// 유형 이름은 규칙 탭의 카테고리와 같은 말을 쓴다(A-11). 업타임은 저장값 두 개(endpoint·uptime)를 묶는다.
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
  { value: 'endpoint,uptime', label: '업타임' },
  { value: 'api_request', label: 'API 요청' },
  { value: 'log', label: '로그' },
  { value: 'otel_metric', label: '메트릭' },
  { value: 'resource', label: '인프라' },
  { value: 'system', label: '시스템' },
];

const PAGE_SIZE = 25;

const typeLabel = (type: string) => HISTORY_TYPE_LABELS[type] ?? type;

const dateGroupLabel = (d: Date) => {
  const dayLabel = format(d, 'M월 d일', { locale: ko });
  if (isToday(d)) return `오늘 · ${dayLabel}`;
  if (isYesterday(d)) return `어제 · ${dayLabel}`;
  return dayLabel;
};


/** 없으면(null) 모든 상태다. */
type StatusFilter = 'sent' | 'failed';
type PeriodDays = 1 | 7 | 30;



interface NotificationHistoryTabProps {
  channels: NotificationChannel[];
  /** 이력의 ruleId를 규칙 이름으로 보인다. */
  rules: AlertRule[];
  initialStatus?: StatusFilter;
  /** 채널 조회에 성공했고 0개다. 조회 실패는 여기 들지 않는다 — 채널이 없다고 말하지 않는다. */
  noChannels?: boolean;
  onAddChannel?: () => void;
}

const PERIOD_LABELS: Record<PeriodDays, string> = { 1: '최근 24시간', 7: '최근 7일', 30: '최근 30일' };

/** 빈 발송 이력(M12). 무엇이 언제 쌓이는지 말하고, 채널이 없으면 쌓이지 않는 이유와 첫 동작을 준다. */
export function HistoryEmpty({ title, noChannels, onAddChannel }: { title: string; noChannels?: boolean; onAddChannel?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-heading px-6 py-12 text-center">
      <div className="flex flex-col items-center gap-intra">
        <Inbox size={24} className="mb-1 text-text-faint" />
        <p className="type-body text-text">{title}</p>
        <p className="type-caption text-text-muted">
          {noChannels ? '알림 채널이 없어 규칙이 발동해도 보내지 않습니다.' : '규칙이 발동해 채널로 보내면 여기에 쌓입니다.'}
        </p>
      </div>
      {noChannels && onAddChannel && <AdminOnly><Button variant="secondary" size="sm" onClick={onAddChannel}>채널 추가</Button></AdminOnly>}
    </div>
  );
}

/** 실패한 발송의 사유와 채널 수정 링크. 사유는 줄바꿈해 끝까지 보인다(A-10). */
function FailureReason({ item }: { item: NotificationHistory }) {
  if (!item.errorMessage) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {/* 원문(영어)은 툴팁으로 남긴다 — 채널 쪽에 문의할 때 쓴다(L14). */}
      <Tooltip content={describeDeliveryError(item.errorMessage) === item.errorMessage ? undefined : item.errorMessage} focusable>
        <p className="min-w-0 break-words type-caption text-crit-text">
          {describeDeliveryError(item.errorMessage)}
          {item.retryCount > 0 && ` · ${item.retryCount}회 재시도`}
        </p>
      </Tooltip>
      {item.status === 'failed' && (
        <ButtonLink variant="ghost" size="sm" to={`/alerts/channels/${item.channelId}/edit`}>채널 수정</ButtonLink>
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

type HistoryRow = { kind: 'group'; label: string; key: string } | { kind: 'item'; item: NotificationHistory };

function HistoryCards({ rows, loading, rules, empty }: { rows: HistoryRow[]; loading: boolean; rules: AlertRule[]; empty: ReactNode }) {
  if (loading) return <p className="p-6 type-body text-text-muted">로딩 중…</p>;
  if (rows.length === 0) return empty;
  return <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map(row => row.kind === 'group' ? <h2 key={`g-${row.key}`} className="col-span-full type-label text-text-muted">{row.label}</h2> : <HistoryCard key={row.item.id} item={row.item} rules={rules} />)}</div>;
}

function HistoryCard({ item, rules }: { item: NotificationHistory; rules: AlertRule[] }) {
  const rule = ruleName(item, rules);
  return <article aria-label={item.message} className="min-w-0 rounded-xl border border-border bg-surface p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><StatusLight {...historyStatus(item.status)} />{item.severity && <SeverityBadge severity={item.severity} />}</div>
    <p className="mt-3 break-words type-body text-text">{item.message}</p><div className="mt-2 space-y-label"><p className="flex flex-wrap gap-x-3 break-words type-caption text-text-muted">{rule && <span>{rule}</span>}<span>{item.channelName}</span><span>{typeLabel(item.alertType)}</span></p>
    <DeliveryNote item={item} /><FailureReason item={item} /></div>
    <p className="mt-3 type-caption text-text-muted">{formatDistanceToNow(new Date(item.createdAt), { addSuffix: true, locale: ko })} · {format(new Date(item.createdAt), 'M월 d일 HH:mm')}</p>
  </article>;
}

export function NotificationHistoryTab({ channels, rules, initialStatus, noChannels, onAddChannel }: NotificationHistoryTabProps) {
  const { view } = useListView();

  const [history, setHistory] = useState<NotificationHistory[]>([]);
  const [counts, setCounts] = useState<Record<StatusFilter, number> | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [statusFilter, setStatusFilter] = useState<StatusFilter | null>(initialStatus ?? null);
  const [typeFilter, setTypeFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [periodDays, setPeriodDays] = useState<PeriodDays>(7);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);



  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(handle);
  }, [search]);

  // Any filter change resets to page 1
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 기존 패턴. i18n 제거로 린트가 이 컴포넌트를 분석하게 되면서 드러났을 뿐, 별건으로 정리한다.
    setPage(1);
  }, [statusFilter, typeFilter, channelFilter, periodDays, debouncedSearch]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 위와 동일. 페치 시작 시 로딩 플래그를 세우는 기존 동작 유지.
    setLoading(true);
    api.getNotificationHistory({
      status: statusFilter ?? undefined,
      alert_type: typeFilter === 'all' ? undefined : typeFilter,
      channel_id: channelFilter === 'all' ? undefined : channelFilter,
      q: debouncedSearch || undefined,
      from: new Date(Date.now() - periodDays * 86400_000).toISOString(),
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    })
      .then(response => {
        if (cancelled) return;
        setHistory(response.items || []);
        setTotal(response.total || 0);
        setError(null);
      })
      // 실패를 빈 이력으로 보이지 않는다 — 그 자리에 다시 시도 배너를 띄운다(A-05).
      .catch(requestError => { if (!cancelled) setError(getErrorMessage(requestError)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [statusFilter, typeFilter, channelFilter, periodDays, debouncedSearch, page, reloadKey]);

  // 상태 칩의 개수는 다른 필터(유형, 채널, 기간, 검색)를 따르고 상태 선택은 따르지 않는다(서버 목록의 상태 칩과 같다).
  // 이력은 서버가 쪽을 나누므로 같은 조건의 건수(total)를 상태마다 한 건짜리 요청으로 받는다.
  useEffect(() => {
    let cancelled = false;
    const countOf = (status: 'sent' | 'failed') => api.getNotificationHistory({
      status,
      alert_type: typeFilter === 'all' ? undefined : typeFilter,
      channel_id: channelFilter === 'all' ? undefined : channelFilter,
      q: debouncedSearch || undefined,
      from: new Date(Date.now() - periodDays * 86400_000).toISOString(),
      limit: 1,
      offset: 0,
    }).then(response => response.total || 0);
    Promise.all([countOf('sent'), countOf('failed')])
      .then(([sent, failed]) => { if (!cancelled) setCounts({ sent, failed }); })
      // 건수를 모르면 0이라고 말하지 않는다. 목록 쪽 오류 배너가 실패를 알린다.
      .catch(() => { if (!cancelled) setCounts(null); });
    return () => { cancelled = true; };
  }, [typeFilter, channelFilter, periodDays, debouncedSearch, reloadKey]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Rows interleaved with date-group headers
  const groupedRows = useMemo(() => {
    const rows: HistoryRow[] = [];
    let prevDay = '';
    for (const item of history) {
      const d = new Date(item.createdAt);
      const day = format(d, 'yyyy-MM-dd');
      if (day !== prevDay) {
        rows.push({ kind: 'group', label: dateGroupLabel(d), key: day });
        prevDay = day;
      }
      rows.push({ kind: 'item', item });
    }
    return rows;
  }, [history]);

  const thClass = 'px-4 py-3 text-left type-label-sm text-text-muted';
  // 필터를 건 빈 결과는 "보낸 적이 없다"가 아니다. 기간만 걸렸으면 그 기간 동안 없다고 말한다.
  const filtered = statusFilter !== null || typeFilter !== 'all' || channelFilter !== 'all' || debouncedSearch !== '';
  const empty = filtered
    ? <HistoryEmpty title="조건에 맞는 발송 이력이 없습니다" />
    : <HistoryEmpty title={`${PERIOD_LABELS[periodDays]} 동안 보낸 알림이 없습니다`} noChannels={noChannels} onAddChannel={onAddChannel} />;

  return (
    // 툴바 → 이력(또는 오류) 24px(group). 이력과 오류는 하나만 보인다.
    <div className="page-stack">
      {/* Filter bar — status segments + type/channel/period + search */}
      <ListToolbar search={
        <SearchInput
          value={search}
          onChange={e => setSearch(e.target.value)}
          onClear={() => setSearch('')}
          resultCount={total}
          placeholder="메시지 검색" aria-label="알림 메시지 검색"
        />
      }>
        {counts && <FilterChips ariaLabel="상태 필터" value={statusFilter} onChange={setStatusFilter}
          options={[
            // 라벨과 점은 행의 상태(historyStatus)와 같다. 0건인 실패는 점을 중립색으로 둔다(§5.4).
            { value: 'sent', label: historyStatus('sent').label, count: counts.sent, tone: historyStatus('sent').tone },
            { value: 'failed', label: historyStatus('failed').label, count: counts.failed, tone: counts.failed === 0 ? 'idle' : historyStatus('failed').tone },
          ]} />}

        <Select
          aria-label="알림 유형"
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
          wrapperClassName="w-36"
        >
          <option value="all">전체 유형</option>
          {HISTORY_TYPE_FILTERS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select>

        <Select
          aria-label="전체 채널"
          value={channelFilter}
          onChange={e => setChannelFilter(e.target.value)}
          wrapperClassName="w-36"
        >
          <option value="all">전체 채널</option>
          {channels.map(ch => (
            <option key={ch.id} value={ch.id}>{ch.name}</option>
          ))}
        </Select>

        <Select
          aria-label="최근 7일"
          value={periodDays}
          onChange={e => setPeriodDays(Number(e.target.value) as PeriodDays)}
          wrapperClassName="w-36"
        >
          <option value={1}>최근 24시간</option>
          <option value={7}>최근 7일</option>
          <option value={30}>최근 30일</option>
        </Select>
      </ListToolbar>

      {error && <LoadErrorBanner title="발송 이력을 불러오지 못했습니다" message={error} onRetry={() => setReloadKey(key => key + 1)} />}
      {/* History Table */}
      {!error && <div>
        {view === 'card' ? <HistoryCards rows={groupedRows} loading={loading} rules={rules} empty={empty} /> : (
        // 열 역할(DESIGN.md §4.5): 규칙·메시지는 글자 열, 나머지는 고정 열. 좁아지면 채널(@4xl)은 규칙 아래 줄로, 심각도(@3xl)는 상태 아래로 접힌다.
        <div className="@container table-bleed">
          <table aria-label="발송 이력 그리드" className="w-full table-fixed">
            <thead>
              <tr className="border-b border-border">
                <th className={`${thClass} w-24`}>상태</th>
                <th className={thClass}>규칙</th>
                <th className={`${thClass} ${HIDE_BELOW['@4xl']} w-40`}>채널</th>
                <th className={thClass}>메시지</th>
                <th className={`${thClass} ${HIDE_BELOW['@3xl']} w-20`}>심각도</th>
                <th className={`${thClass} w-40 text-right`}>시간</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-text-muted">
                    <LoaderCircle size={20} className="animate-spin mx-auto mb-2" />
                    <p>로딩 중…</p>
                  </td>
                </tr>
              ) : history.length === 0 ? (
                <tr>
                  <td colSpan={6}>{empty}</td>
                </tr>
              ) : (
                groupedRows.map(row => {
                  if (row.kind === 'group') {
                    return (
                      <tr key={`g-${row.key}`}>
                        <td colSpan={6} className="px-4 pt-4 pb-1.5 type-caption text-text-muted">
                          {row.label}
                        </td>
                      </tr>
                    );
                  }
                  const { item } = row;
                  const rule = ruleName(item, rules);
                  const channelStyle = getChannelStyle(item.channelType);
                  const created = new Date(item.createdAt);
                  return (
                    <tr
                      key={item.id}
                      // 실패는 상태 칸의 점·문구가 말한다 — 행 전체를 붉게 칠하지 않는다(DESIGN §9.3).
                      className="transition-colors hover:bg-surface-hover"
                    >
                      <td className="px-4 cell">
                        <StatusLight {...historyStatus(item.status)} />
                        {item.severity && <div className={`${FOLD_ABOVE['@3xl']} mt-intra`}><SeverityBadge severity={item.severity} /></div>}
                      </td>
                      <td className="px-4 cell">
                        <p className="truncate type-body text-text">{rule ?? typeLabel(item.alertType)}</p>
                        <p className="truncate type-caption text-text-muted">
                          {rule && typeLabel(item.alertType)}
                          <span className={FOLD_ABOVE['@4xl']}>{`${rule ? ' · ' : ''}${item.channelName}`}</span>
                        </p>
                      </td>
                      <td className={`${HIDE_BELOW['@4xl']} px-4 cell`}>
                        <div className="flex min-w-0 items-center gap-2">
                          <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${channelStyle.bg}`}>
                            <ChannelIcon type={item.channelType} size={13} className={channelStyle.text} />
                          </div>
                          <span className="truncate type-control text-text">{item.channelName}</span>
                        </div>
                      </td>
                      <td className="space-y-intra px-4 cell">
                        <p className="truncate type-body text-text">{item.message}</p>
                        <DeliveryNote item={item} />
                        <FailureReason item={item} />
                      </td>
                      <td className={`${HIDE_BELOW['@3xl']} px-4 cell`}>
                        {item.severity && (
                          <SeverityBadge severity={item.severity} />
                        )}
                      </td>
                      <td className="px-4 cell text-right type-control tabular-nums text-text-muted whitespace-nowrap">
                        {formatDistanceToNow(created, { addSuffix: true, locale: ko })}
                        <span className="text-text-faint"> · {format(created, 'HH:mm')}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        )}

        {/* Pagination */}
        {!loading && total > 0 && (
          <div className="flex items-center justify-between px-4 py-2.5">
            <p className="type-caption tabular-nums text-text-muted">
              {`총 ${total}건 중 ${(page - 1) * PAGE_SIZE + 1}~${Math.min(page * PAGE_SIZE, total)}`}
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
      </div>}
    </div>
  );
}
