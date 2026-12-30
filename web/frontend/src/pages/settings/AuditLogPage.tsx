import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useKeptState } from '../../hooks/useKeptState';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { toast } from 'react-hot-toast';
import { format } from 'date-fns';
import { Button, CELL_SECONDARY, EmptyState, ExpandToggle, FOLD_ABOVE, ListToolbar, LoadErrorBanner, PageHeader, ResourceTable, ResourceTableSkeleton, dateGroupLabel, SearchInput, Select, Truncate, type ResourceColumn } from '../../components/common';
import { Tooltip } from '../../components/common/Tooltip';
import { useAuth } from '../../contexts/AuthContext';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { api, type AuditActorOption, type AuditChange, type AuditEvent, type AuditKind, type AuditPage, type AuditQuery } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatClock, formatFullDateTime } from '../../utils/incidentFormat';
import { withWordBreaks } from '../../utils/wordBreaks';
import {
  AUDIT_KIND_LABEL, AUDIT_PERIODS, auditActor, auditFieldLabel, auditPeriods, auditTerms, describeAudit, formatAuditValue, formatRuleValue, hasAuditDetails, ruleAt,
} from '../../features/audit/auditDisplay';
import { useAuditRefs, type AuditRefs } from '../../features/audit/useAuditRefs';
import { Download, ScrollText } from 'lucide-react';

const PAGE = 200;
/** 화면에서 한 번에 보는 최대 건수(서버 목록 API의 실용 상한). 더 오래된 기록은 검색하거나 CSV로 받는다. */
const MAX_SHOWN = 500;
type Period = AuditQuery['period'];

function Sentence({ event }: { event: AuditEvent }) {
  const s = describeAudit(event);
  return (
    <span className="block wrap-anywhere text-text">
      {s.subject && <>{s.subject} </>}
      {/* 기계 값(trace ID, 요청 경로)은 `/` 뒤에서만 줄을 바꾼다. 아무 글자에서나 끊으면 경로를 읽을 수 없었다. */}
      {s.target && <b className={`font-medium ${s.mono ? 'font-mono text-[0.92em] wrap-break-word' : ''}`}>{s.mono ? withWordBreaks(s.target) : s.target}</b>}
      {s.verb && <> <span className={s.tone === 'crit' ? 'text-crit-text' : undefined}>{s.verb}</span></>}
      {s.note && <span className="text-text-muted"> ({s.note})</span>}
    </span>
  );
}

function Changes({ event, actors, refs }: { event: AuditEvent & { changes: NonNullable<AuditEvent['changes']> }; actors: AuditActorOption[]; refs: AuditRefs | null }) {
  const rule = event.action.startsWith('alert_rule.') ? refs?.rules.get(event.targetId ?? '') : undefined;
  const value = (c: AuditChange, side: 'before' | 'after') =>
    formatRuleValue(c.field, c[side], ruleAt(rule, event.changes, side), event.changes.some((one) => one.field === 'metric')) ?? formatAuditValue(c.field, c[side], { actors, names: refs?.names });
  return (
    // 항목 열을 위 행의 시각·사용자 두 열(320px, @4xl부터 352px)과 같은 폭으로 둬, 넓은 화면에서 이전 값이 `동작` 열과 같은 선에서 시작한다.
    <table aria-label="바뀐 항목" className="w-full max-w-3xl table-fixed type-body">
      <thead className="type-label-sm text-text-faint">
        <tr><th scope="col" className="w-1/4 pb-1.5 text-left font-medium @2xl:w-80 @4xl:w-88">항목</th><th scope="col" className="pb-1.5 text-left font-medium">이전</th><th scope="col" className="pb-1.5 text-left font-medium">이후</th></tr>
      </thead>
      <tbody>{event.changes.map((c) => {
        const before = value(c, 'before');
        return <tr key={c.field} className="align-top">
          <td className="py-1 pr-4 text-text-muted">{auditFieldLabel(c.field)}</td>
          <td className="py-1 pr-4 wrap-anywhere tabular-nums text-text-muted">{before === '-' ? before : <s className="decoration-text-faint">{before}</s>}</td>
          {/* 지금 값은 500이다: 이전 값과 굵기가 같아 취소선만으로 갈렸다. */}
          <td className="py-1 wrap-anywhere tabular-nums font-medium text-text">{value(c, 'after')}</td>
        </tr>;
      })}</tbody>
    </table>
  );
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** 환경 설정 › 감사 로그(목업 §3). 관리자만 들어온다(서버도 막는다). 화면에서 지우는 길은 없다. */
export function AuditLogPage() {
  useBreadcrumb([{ label: '감사 로그' }]);
  const { isAdmin } = useAuth();
  const [params, setParams] = useLiveSearchParams();
  const period = (AUDIT_PERIODS.some((p) => p.value === params.get('period')) ? params.get('period') : '7d') as Period;
  const kind = params.get('kind') ?? '';
  const actor = params.get('actor') ?? '';
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(query);
  // `더 보기`는 누른 그 조건에서만 이어진다.
  const scope = `${period}|${kind}|${actor}|${q}`;
  const [expandedScope, setExpandedScope] = useKeptState<string | undefined>('audit', undefined);
  const limit = expandedScope === scope ? MAX_SHOWN : PAGE;
  const [page, setPage] = useState<AuditPage | null>(null);
  // 사용자 선택지는 마지막으로 받은 목록의 것이다. 조회가 실패해 목록을 비워도 고른 사람이 선택 상자에서 사라지지 않는다.
  const [actors, setActors] = useState<AuditActorOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [retentionDays, setRetentionDays] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const refs = useAuditRefs(isAdmin && (open.size > 0 || q.trim() !== ''));
  const searchRef = useRef<HTMLInputElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);

  const setParam = (key: string, value: string) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });

  // 검색은 입력이 멈춘 뒤 한 번 묻는다.
  useEffect(() => {
    const id = setTimeout(() => setQ(query), 300);
    return () => clearTimeout(id);
  }, [query]);
  // 주소는 타이머 안에서 바꾸지 않는다: 타이머가 든 옛 주소로 그사이 고른 기간·종류를 되돌렸다.
  useEffect(() => {
    if (q.trim() !== (params.get('q') ?? '')) setParam('q', q.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 검색어가 바뀔 때만 주소에 적는다
  }, [q]);

  const filter: AuditQuery = { period, kind: kind || undefined, actor: actor || undefined, terms: auditTerms(q, refs?.names) };
  // 다시 시도와 CSV 내보내기(내보낸 기록이 목록에 생긴다)는 같은 조건을 다시 조회한다.
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((n) => n + 1);
  // 이름을 받은 뒤에도 검색 조건이 그대로면 다시 묻지 않는다.
  const key = `${period}|${kind}|${actor}|${JSON.stringify(filter.terms)}|${limit}`;
  useEffect(() => {
    if (!isAdmin) return;
    // 조건을 빨리 바꾸면 먼저 보낸 조회가 늦게 올 수 있다. 이전 조건의 결과는 버린다.
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const result = await api.getAuditLog({ ...filter, limit });
        if (!active) return;
        setPage(result);
        setActors(result.actors ?? []);
        setError(null);
      } catch (cause) {
        if (!active) return;
        // 이전 조건의 목록을 새 기간 문구 아래 남기지 않는다(DESIGN.md §2.8). 배너와 다시 시도만 남는다.
        setPage(null);
        setError(getErrorMessage(cause));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key가 거르기 전체다
  }, [key, isAdmin, reloadKey]);
  useEffect(() => { setOpen(new Set()); }, [scope]);
  useEffect(() => {
    if (!isAdmin) return;
    api.getSettings().then((s) => setRetentionDays(s.retention.auditDays ?? 90)).catch(() => setRetentionDays(null));
  }, [isAdmin]);

  if (!isAdmin) return <Navigate to="/settings" replace />;

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { blob, count } = await api.exportAuditCsv(filter);
      download(blob, `everyup-audit-${format(new Date(), 'yyyy-MM-dd')}.csv`);
      // 몇 건이 파일에 들었는지 말한다.
      toast.success(count === null ? 'CSV를 내려받았습니다' : `감사 로그 ${count.toLocaleString()}건을 CSV로 내보냈습니다`);
      reload();
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    } finally {
      setExporting(false);
    }
  };

  const toggle = (id: number) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // 출처를 누르면 그 주소로 찾는다. 이미 그 주소로 찾는 중이면 글자만 둔다. 버튼이 글자로 바뀌므로 포커스는 검색창으로 간다.
  const ipSearch = (ip: string, className: string, content: ReactNode = ip) => query.trim() === ip
    ? <span className={`inline-block align-top tabular-nums text-text-muted ${className}`}>{content}</span>
    : <button type="button" aria-label={`${ip} 검색`} onClick={() => { setQuery(ip); searchRef.current?.focus(); }}
      className={`cursor-pointer align-top tabular-nums text-text-muted link-underline ${className}`}>{content}</button>;

  const columns: ResourceColumn<AuditEvent>[] = [
    {
      key: 'time', label: '시각', className: 'w-40', hideBelow: '@2xl', render: (e) => (
        // 날짜는 묶음 머리 행(`오늘 · 12월 19일`, 발송 이력과 같다)이 말하고 열은 시:분:초만 쓴다: 오늘 8자와 지난날 15자가 섞여 날짜 경계가 안 보였다.
        // 연도까지 쓴 시각은 툴팁(마우스)과 화면 낭독기(sr-only)가 같이 받는다. 툴팁만 두면 키보드·낭독으로는 닿지 않았다.
        <Tooltip content={formatFullDateTime(e.createdAt)}>
          <span className="tabular-nums text-text-muted"><span aria-hidden="true">{formatClock(e.createdAt, true)}</span><span className="sr-only">{formatFullDateTime(e.createdAt)}</span></span>
        </Tooltip>
      ),
    },
    {
      key: 'actor', label: '사용자', className: 'w-40 @4xl:w-48', hideBelow: '@2xl', render: (e) => {
        const a = auditActor(e);
        return (
          <div className="min-w-0">
            <Truncate as="p" text={a.name} className={a.faint ? 'text-text-faint' : 'text-text'} />
            {a.sub && <Truncate as="p" text={a.sub} className={`${CELL_SECONDARY} text-text-faint`} />}
          </div>
        );
      },
    },
    {
      key: 'what', label: '동작', render: (e) => {
        const a = auditActor(e);
        return (
          <div className="min-w-0">
            <Sentence event={e} />
            {/* 좁으면 숨은 열을 문장 아래로 접는다(DESIGN.md §4.5): 시각·사용자는 @2xl, 출처(IP)는 @3xl부터 열로 보인다.
                둘 사이 폭에서는 IP만 남는다. 사실이 셋이라 가운뎃점 대신 간격으로 나눈다(§2.5). */}
            <p className={`${e.ip ? FOLD_ABOVE['@3xl'] : FOLD_ABOVE['@2xl']} ${CELL_SECONDARY} flex flex-wrap gap-x-3 text-text-faint`}>
              <span className={`${FOLD_ABOVE['@2xl']} whitespace-nowrap tabular-nums`}>{formatClock(e.createdAt, true)}</span>
              <span className={`${FOLD_ABOVE['@2xl']} wrap-anywhere`}>{a.name}</span>
              {/* 토큰이면 만든 사람도 접는다. 넓은 화면의 `사용자` 열은 둘째 줄에 보이는데, 접힌 줄에는 없어 화면에서 확인할 길이 없었다. */}
              {a.sub && <span className={`${FOLD_ABOVE['@2xl']} wrap-anywhere`}>{a.sub}</span>}
              {e.ip && ipSearch(e.ip, 'wrap-break-word text-left', withWordBreaks(e.ip))}
            </p>
          </div>
        );
      },
    },
    { key: 'ip', label: 'IP', className: 'w-32 @4xl:w-44', hideBelow: '@3xl', render: (e) => (e.ip ? <Tooltip content={e.ip} overflow>{ipSearch(e.ip, 'max-w-full truncate')}</Tooltip> : <span className="text-text-muted">-</span>) },
    {
      key: 'open', label: <span className="sr-only">펼치기</span>, className: 'w-16 max-sm:w-19', align: 'right', render: (e) => hasAuditDetails(e) && (
        <ExpandToggle data-row-link expanded={open.has(e.id)} label={`${describeAudit(e).target ?? '이 기록'} 바뀐 항목`} onClick={() => toggle(e.id)} className="-my-1.5 max-sm:-my-3" />
      ),
    },
  ];

  const events = page?.events ?? null;
  const periods = auditPeriods(retentionDays, period);
  // 24h는 시간이라 날 수와 견주지 않는다. 목록은 짧은 기간부터라 지금 것 뒤의 마지막이 가장 길다.
  const longerPeriod = periods.slice(periods.findIndex((p) => p.value === period) + 1).pop();
  const periodLabel = AUDIT_PERIODS.find((p) => p.value === period)?.label ?? '7일';
  const shown = events?.length ?? 0;
  const total = page?.total ?? 0;
  const more = Math.min(total, MAX_SHOWN) - shown;
  const filtered = Boolean(q || actor || kind);
  // 기간도 접힌 필터 안에 있어 기본값(7일)이 아니면 센다(DESIGN.md §4.12).
  const activeFilters = [actor, kind, period !== '7d'].filter(Boolean).length;
  const conditions = [q && `‘${q}’`, actor && formatAuditValue('actor', actor, { actors }), kind && AUDIT_KIND_LABEL[kind as AuditKind]].filter(Boolean).join(', ');
  // 검색어·사용자·종류를 한 번에 지운다. 버튼이 사라지므로 포커스는 검색창으로 간다.
  const clearFilters = () => {
    setQuery('');
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      ['q', 'actor', 'kind'].forEach((key) => next.delete(key));
      return next;
    }, { replace: true });
    searchRef.current?.focus();
  };
  // 누르면 버튼이 사라지므로 포커스는 검색창으로 간다(필터 해제와 같다).
  const widen = longerPeriod && { label: `${longerPeriod.label} 보기`, onClick: () => { setParam('period', longerPeriod.value); searchRef.current?.focus(); } };
  const countText = !page || total === 0 ? ''
    : total > shown
      ? `최근 ${periodLabel} ${total.toLocaleString()}건 중 ${shown.toLocaleString()}건 표시${more <= 0 ? '. 더 오래된 기록은 검색하거나 CSV로 내보내세요.' : ''}`
      : `최근 ${periodLabel} ${total.toLocaleString()}건`;
  return (
    <div>
      <PageHeader title="감사 로그" compactActions>
        <Button variant="secondary" onClick={() => void exportCsv()} loading={exporting} disabled={!page || page.total === 0}><Download />CSV 내보내기</Button>
      </PageHeader>
      <div className="page-stack">
        {/* 툴바는 발송 이력과 같은 ListToolbar다: 휴대폰에서는 검색과 `필터` 버튼 한 줄이고 사용자·종류·기간은 버튼 아래로 접힌다.
            넓으면 조작 사이가 모두 12px이다. 기간을 오른쪽 끝(ml-auto)에 두었을 때는 선택 상자와 사이가 294px 비었다(2026-12 디자인 점검). */}
        <ListToolbar foldActiveCount={activeFilters} search={
          <SearchInput ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery('')}
            placeholder="사용자, 동작, 대상, IP 검색" aria-label="감사 로그 검색" />
        }>
          <Select aria-label="사용자" wrapperClassName="w-full @xl:w-44" value={actor} onChange={(event) => setParam('actor', event.target.value)}>
            <option value="">전체 사용자·토큰</option>
            {actors.map((a) => <option key={a.value} value={a.value}>{formatAuditValue('actor', a.value, { actors })}</option>)}
          </Select>
          <Select aria-label="종류" wrapperClassName="w-full @xl:w-36" value={kind} onChange={(event) => setParam('kind', event.target.value)}>
            <option value="">전체 종류</option>
            {Object.entries(AUDIT_KIND_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
          <Select aria-label="기간" wrapperClassName="w-full @xl:w-32" value={period} onChange={(event) => setParam('period', event.target.value === '7d' ? '' : event.target.value)}>
            {periods.map((p) => <option key={p.value} value={p.value}>최근 {p.label}</option>)}
          </Select>
        </ListToolbar>

        <div className="space-y-heading" aria-busy={loading || undefined}>
          {error && <LoadErrorBanner title="감사 로그를 불러오지 못했습니다" message={error} onRetry={reload} retrying={loading} />}
          {events ? (
            events.length === 0
              ? filtered
                ? <EmptyState icon={ScrollText} headingLevel="h2" compact title={`최근 ${periodLabel} 동안 ${conditions}에 맞는 기록이 없습니다`}>
                  <div className="flex flex-wrap justify-center gap-2">
                    {/* 조건을 지우기 전에, 같은 조건으로 더 긴 기간을 먼저 권한다. */}
                    {widen && <Button variant="secondary" onClick={widen.onClick}>{widen.label}</Button>}
                    <Button variant="secondary" onClick={clearFilters}>필터 해제</Button>
                  </div>
                </EmptyState>
                : <EmptyState icon={ScrollText} headingLevel="h2" title={`최근 ${periodLabel} 동안 기록이 없습니다`} action={widen} />
              : <ResourceTable ariaLabel="감사 로그" rows={events} rowKey={(e) => e.id} columns={columns} groupLabel={(e) => dateGroupLabel(new Date(e.createdAt))}
                renderDetails={(e) => hasAuditDetails(e) && open.has(e.id) ? <Changes event={e} actors={actors} refs={refs} /> : null} />
          ) : !error && <ResourceTableSkeleton label="감사 로그" />}
          {/* 건수 줄은 늘 있는 상태 영역이다: 거르기를 바꿔 결과 수가 바뀌면 화면 낭독기가 읽는다. 빈 상태 아래에는 `0건`을 되풀이하지 않는다.
              `더 보기`를 누르면 버튼이 사라지므로 포커스를 이 줄로 옮긴다. */}
          <div className="flex flex-wrap items-center gap-3">
            <span ref={countRef} tabIndex={-1} role="status" className="type-caption text-text-faint outline-none">{countText}</span>
            {page && more > 0 && limit < MAX_SHOWN && (
              <Button size="sm" variant="quiet" onClick={() => { setExpandedScope(scope); countRef.current?.focus(); }} disabled={loading}>{more.toLocaleString()}건 더 보기</Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
