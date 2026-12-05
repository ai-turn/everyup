import { useCallback, useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Button, EmptyState, FOLD_ABOVE, LoadErrorBanner, PageHeader, ResourceTable, SearchInput, SegmentedControl, Select, type ResourceColumn } from '../../components/common';
import { Tooltip } from '../../components/common/Tooltip';
import { useAuth } from '../../contexts/AuthContext';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { api, type AuditEvent, type AuditPage, type AuditQuery } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatDateTime, formatFullDateTime } from '../../utils/incidentFormat';
import {
  AUDIT_KIND_LABEL, AUDIT_PERIODS, auditActor, auditFieldLabel, describeAudit, formatAuditValue, hasAuditDetails,
} from '../../features/audit/auditDisplay';
import { ChevronDown, Download, ListFilter, ScrollText } from 'lucide-react';

const PAGE = 200;
type Period = AuditQuery['period'];

function Sentence({ event }: { event: AuditEvent }) {
  const s = describeAudit(event);
  return (
    <span className="block wrap-anywhere text-text">
      {s.subject && <>{s.subject} </>}
      {s.target && <b className={`font-medium ${s.mono ? 'font-mono text-[0.92em]' : ''}`}>{s.target}</b>}
      {s.verb && <> <span className={s.tone === 'crit' ? 'text-crit-text' : undefined}>{s.verb}</span></>}
      {s.note && <span className="text-text-muted"> ({s.note})</span>}
    </span>
  );
}

function Changes({ event }: { event: AuditEvent & { changes: NonNullable<AuditEvent['changes']> } }) {
  return (
    <table aria-label="바뀐 항목" className="w-full max-w-3xl table-fixed type-body">
      <thead className="type-label-sm text-text-faint">
        <tr><th scope="col" className="w-1/4 pb-1.5 text-left font-medium">항목</th><th scope="col" className="pb-1.5 text-left font-medium">이전</th><th scope="col" className="pb-1.5 text-left font-medium">이후</th></tr>
      </thead>
      <tbody>{event.changes.map((c) => (
        <tr key={c.field} className="align-top">
          <td className="py-1 pr-4 text-text-muted">{auditFieldLabel(c.field)}</td>
          <td className="py-1 pr-4 wrap-anywhere tabular-nums text-text-muted line-through decoration-text-faint">{formatAuditValue(c.field, c.before)}</td>
          <td className="py-1 wrap-anywhere tabular-nums text-text">{formatAuditValue(c.field, c.after)}</td>
        </tr>
      ))}</tbody>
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
  const [params, setParams] = useSearchParams();
  const period = (AUDIT_PERIODS.some((p) => p.value === params.get('period')) ? params.get('period') : '7d') as Period;
  const kind = params.get('kind') ?? '';
  const actor = params.get('actor') ?? '';
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [q, setQ] = useState(query);
  const [limit, setLimit] = useState(PAGE);
  const [page, setPage] = useState<AuditPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [retentionDays, setRetentionDays] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  // 휴대폰에서 누가·종류·기간을 접어 두는지. 넓은 화면에서는 늘 펼쳐 있다.
  const [filtersOpen, setFiltersOpen] = useState(false);

  const setParam = (key: string, value: string) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });

  // 검색은 입력이 멈춘 뒤 한 번 묻는다.
  useEffect(() => {
    const id = setTimeout(() => { setQ(query); setParam('q', query.trim()); }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setParam은 매 렌더 새로 만들어지지만 하는 일은 같다
  }, [query]);

  const filter: AuditQuery = { period, kind: kind || undefined, actor: actor || undefined, q: q || undefined };
  const load = useCallback(async (next: AuditQuery) => {
    setLoading(true);
    try {
      setPage(await api.getAuditLog(next));
      setError(null);
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  const key = `${period}|${kind}|${actor}|${q}|${limit}`;
  useEffect(() => {
    if (isAdmin) void load({ period, kind: kind || undefined, actor: actor || undefined, q: q || undefined, limit });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key가 거르기 전체다
  }, [key, isAdmin, load]);
  useEffect(() => { setLimit(PAGE); setOpen(new Set()); }, [period, kind, actor, q]);
  useEffect(() => {
    if (!isAdmin) return;
    api.getSettings().then((s) => setRetentionDays(s.retention.auditDays ?? 90)).catch(() => setRetentionDays(null));
  }, [isAdmin]);

  if (!isAdmin) return <Navigate to="/settings" replace />;

  const exportCsv = async () => {
    setExporting(true);
    try {
      download(await api.exportAuditCsv(filter), `everyup-audit-${new Date().toISOString().slice(0, 10)}.csv`);
      toast.success('CSV를 내려받았습니다');
      void load({ ...filter, limit });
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

  const columns: ResourceColumn<AuditEvent>[] = [
    {
      key: 'time', label: '시각', className: 'w-40', hideBelow: '@2xl', render: (e) => (
        <Tooltip content={formatFullDateTime(e.createdAt)}><span className="tabular-nums text-text-muted">{formatDateTime(e.createdAt)}</span></Tooltip>
      ),
    },
    {
      key: 'actor', label: '누가', className: 'w-40', hideBelow: '@2xl', render: (e) => {
        const a = auditActor(e);
        return (
          <div className="min-w-0">
            <Tooltip content={a.name} overflow><p className={`truncate ${a.faint ? 'text-text-faint' : 'text-text'}`}>{a.name}</p></Tooltip>
            {a.sub && <Tooltip content={a.sub} overflow><p className="truncate type-caption text-text-faint">{a.sub}</p></Tooltip>}
          </div>
        );
      },
    },
    {
      key: 'what', label: '무엇을', render: (e) => {
        const a = auditActor(e);
        return (
          <div className="min-w-0">
            <Sentence event={e} />
            {/* 좁으면 시각·누가 열이 숨으므로 문장 아래로 접는다(DESIGN.md §4.5). */}
            <p className={`${FOLD_ABOVE['@2xl']} wrap-anywhere type-caption text-text-faint`}>
              <span className="tabular-nums">{formatDateTime(e.createdAt)}</span> · {a.name}{e.ip && ` · ${e.ip}`}
            </p>
          </div>
        );
      },
    },
    { key: 'ip', label: '출처', className: 'w-32', hideBelow: '@3xl', render: (e) => <Tooltip content={e.ip} overflow><span className="block truncate tabular-nums text-text-muted">{e.ip || '-'}</span></Tooltip> },
    {
      key: 'open', label: <span className="sr-only">펼치기</span>, className: 'w-12', align: 'right', render: (e) => hasAuditDetails(e) && (
        <button type="button" data-row-link aria-expanded={open.has(e.id)} aria-label={open.has(e.id) ? '바뀐 항목 접기' : '바뀐 항목 보기'} onClick={() => toggle(e.id)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-faint hover:bg-surface-hover hover:text-text">
          <ChevronDown className={`transition-transform ${open.has(e.id) ? 'rotate-180' : ''}`} />
        </button>
      ),
    },
  ];

  const events = page?.events ?? null;
  const periodLabel = AUDIT_PERIODS.find((p) => p.value === period)?.label ?? '7일';
  const shown = events?.length ?? 0;
  const filtered = Boolean(q || actor || kind);
  const activeFilters = [actor, kind, period !== '7d'].filter(Boolean).length;
  // 검색어·누가·종류를 한 번에 지운다. setParams를 여러 번 부르면 마지막 호출만 남는다.
  const clearFilters = () => {
    setQuery('');
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      ['q', 'actor', 'kind'].forEach((key) => next.delete(key));
      return next;
    }, { replace: true });
  };
  return (
    <div>
      <PageHeader title="감사 로그" subtitle="누가 무엇을 바꿨는지 한 줄씩 남습니다. 관리자만 볼 수 있고, 화면에서 지울 수 없습니다.">
        <Button variant="secondary" onClick={() => void exportCsv()} disabled={exporting || !page || page.total === 0}><Download />CSV 내보내기</Button>
      </PageHeader>
      <div className="page-stack">
        {/* 휴대폰에서는 검색과 `필터` 버튼 한 줄이고, 누가·종류·기간은 버튼 아래로 접힌다. 다 펼쳐 두면 첫 화면의 60%가 필터였다.
            버튼의 숫자는 기본값이 아닌 필터 수다(접혀 있어도 걸러진 목록임을 안다). */}
        <div className="flex flex-col gap-label sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 sm:w-64 sm:flex-none">
              <SearchInput size="sm" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery('')}
                placeholder="사용자, 대상, 내용" aria-label="감사 로그 검색" />
            </div>
            <Button variant="secondary" className="h-11 shrink-0 sm:hidden" aria-expanded={filtersOpen} aria-controls="audit-filters" onClick={() => setFiltersOpen((v) => !v)}>
              <ListFilter />필터{activeFilters > 0 && <span className="tabular-nums text-text-muted">{activeFilters}</span>}
            </Button>
          </div>
          <div id="audit-filters" className={`${filtersOpen ? 'grid' : 'hidden'} grid-cols-2 gap-2 sm:contents`}>
          <Select size="sm" className="max-sm:h-11" aria-label="누가" wrapperClassName="w-full sm:w-40" value={actor} onChange={(event) => setParam('actor', event.target.value)}>
            <option value="">모든 사용자</option>
            {(page?.actors ?? []).map((a) => <option key={a.value} value={a.value}>{a.kind === 'token' ? `토큰 ${a.name}` : a.kind === 'system' ? '시스템' : a.name}</option>)}
          </Select>
          <Select size="sm" className="max-sm:h-11" aria-label="종류" wrapperClassName="w-full sm:w-40" value={kind} onChange={(event) => setParam('kind', event.target.value)}>
            <option value="">모든 종류</option>
            {Object.entries(AUDIT_KIND_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
          <div className="col-span-2 sm:ml-auto">
            <SegmentedControl size="sm" ariaLabel="기간" options={AUDIT_PERIODS} value={period} onChange={(next) => setParam('period', next === '7d' ? '' : next)} />
          </div>
          </div>
        </div>

        <div className="space-y-heading">
          {error && <LoadErrorBanner title="감사 로그를 불러오지 못했습니다" message={error} onRetry={() => void load({ ...filter, limit })} retrying={loading} />}
          {events ? (
            events.length === 0
              ? filtered
                ? <EmptyState icon={ScrollText} headingLevel="h2" title={`지난 ${periodLabel} 동안 맞는 기록이 없습니다`} description="검색어나 필터를 지우거나 기간을 늘려 보세요."
                  action={{ label: '필터 해제', onClick: clearFilters }} />
                : <EmptyState icon={ScrollText} headingLevel="h2" title={`지난 ${periodLabel} 동안 기록이 없습니다`} description={period === '90d' ? undefined : '기간을 늘려 보세요.'} />
              : <ResourceTable ariaLabel="감사 로그" rows={events} rowKey={(e) => e.id} columns={columns}
                renderDetails={(e) => hasAuditDetails(e) && open.has(e.id) ? <Changes event={e} /> : null} />
          ) : !error && <div className="h-40 animate-pulse rounded-lg bg-surface-hover" />}
          {page && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="type-caption text-text-faint">
                {page.total > shown ? `지난 ${periodLabel} ${page.total}건 중 최근 ${shown}건` : `지난 ${periodLabel} ${page.total}건`}
              </span>
              {page.total > shown && limit < 500 && (
                <Button size="sm" variant="quiet" onClick={() => setLimit(500)} disabled={loading}>더 보기</Button>
              )}
              {retentionDays !== null && <span className="ml-auto type-caption text-text-faint">{`보존 ${retentionDays}일, 그 전 기록은 지워집니다`}</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
