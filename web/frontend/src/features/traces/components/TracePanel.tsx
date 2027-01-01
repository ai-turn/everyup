
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, CELL_SECONDARY, COPY_ACTION_SUBTLE, CopyButton, ExpandToggle, ICON_ACTION_SM, IconButton, LoadErrorBanner, ContainerName, Tooltip, Truncate, useVisibleColumnCount, type GlobalTimeRange } from '../../../components/common';
import { copyOrWarn as copy } from '../../../hooks/useClipboardCopy';
import { DEFAULT_RANGE, readRange, withRange } from '../../../components/common/timeRange';
import { useOverlay, SCRIM_PANEL, backdropDismiss } from '../../../hooks/useOverlay';
import { getErrorMessage } from '../../../utils/errors';
import { api, TraceDetail, TraceSpan, TraceSpanEvent, LogEntry } from '../../../services/api';
import { LEVEL_BASE, LEVEL_TEXT } from '../../logs/logLevelStyle';
import { rangeIncluding } from '../../incidents/incidentRange';
import { ALL_REQUESTS_HASH, statusClass } from '../../api-requests/useRequestQuery';
import { SPAN_KIND_TEXT } from '../spanKind';
import { failureCause, failureOrigins, shareLabel, slowestSpan, spanLabel, spanTree, traceBounds, traceHead, type TraceHead } from '../traceModel';
import { appPath } from '../../servers/serverPaths';
import { formatClock, formatDateTime, formatMs } from '../../../utils/incidentFormat';
import { tableRowLinkHandlers } from '../../../utils/tableRowLink';
import { withWordBreaks } from '../../../utils/wordBreaks';
import { containerPath } from '../../docker/dockerPaths';
import { CircleAlert, Globe, LoaderCircle, Lock, ScrollText, ShieldCheck, X } from 'lucide-react';

interface TracePanelProps {
  traceId: string;
  target: TraceTarget;
  /** 보던 기간. 주지 않으면 주소의 시간이다. */
  range?: GlobalTimeRange;
  onClose: () => void;
}

export type TraceTarget =
  | { kind: 'agent'; agentId: string; serviceKey: string }
  | { kind: 'direct'; observedServiceId: string };

// 직접 연결한 앱은 그 앱의 페이지(지금 주소의 서버)에서 다른 탭으로 간다.
// 서버를 모르면 옛 주소로 보낸다. LegacyTargetRedirect가 앱을 조회해 그 서버로 바꾼다.
function traceTargetPath(target: TraceTarget, tab: 'logs' | 'requests', traceId: string, range: GlobalTimeRange, serverId?: string): string {
  // API 요청 탭은 목록이 화면 아래라 거기서 시작한다. 로그 탭은 목록이 차트 바로 아래다.
  const query = `traceId=${encodeURIComponent(traceId)}`;
  const at = (path: string) => `${withRange(path, range)}${tab === 'requests' ? ALL_REQUESTS_HASH : ''}`;
  if (target.kind === 'agent') {
    return at(`${containerPath(target.agentId, target.serviceKey)}?tab=${tab}&${query}`);
  }
  if (!serverId) return at(`/${tab === 'logs' ? 'logs' : 'api'}/${encodeURIComponent(target.observedServiceId)}?${query}`);
  return at(`${appPath(serverId, target.observedServiceId, tab)}&${query}`);
}

type CopyFn = (text: string) => Promise<boolean>;

function copyButton(onCopy: () => Promise<boolean>, label: string, className = '') {
  return (
    <CopyButton
      onCopy={onCopy}
      className={`${ICON_ACTION_SM} ml-auto ${className}`}
      title={label}
    />
  );
}

function formatSpanCopy(span: TraceSpan): string {
  return [
    `kind=${span.kind}`,
    `name=${span.name || '(unnamed)'}`,
    span.serviceName ? `service=${span.serviceName}` : null,
    span.statusCode && span.statusCode !== 'UNSET' ? `status=${span.statusCode}` : null,
    `duration=${formatMs(span.durationMs)}`,
    `traceId=${span.traceId}`,
    `spanId=${span.spanId}`,
  ].filter(Boolean).join(' ');
}

function formatLogCopy(log: LogEntry): string {
  return [
    `time=${log.createdAt}`,
    `level=${log.level}`,
    `message=${log.message}`,
    log.serviceName ? `service=${log.serviceName}` : null,
    log.traceId ? `traceId=${log.traceId}` : null,
    log.spanId ? `spanId=${log.spanId}` : null,
  ].filter(Boolean).join(' ');
}

interface CapturedBody {
  id: string;
  label: string;
  body: string;
  spanName: string;
  serviceName?: string;
  size?: number;
  truncated?: boolean;
}

function attrString(attrs: Record<string, unknown> | undefined, key: string): string {
  const value = attrs?.[key];
  return typeof value === 'string' ? value : '';
}

function attrNumber(attrs: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = attrs?.[key];
  return typeof value === 'number' ? value : undefined;
}

function attrBool(attrs: Record<string, unknown> | undefined, key: string): boolean {
  return attrs?.[key] === true;
}

const isBodyEvent = (name: string) => name === 'request_body_masked' || name === 'response_body_masked';

// 바디 이벤트의 `body`는 패널 아래 `요청·응답 바디`가 보여 준다. Event 목록에서는 크기·잘림 같은 나머지만 남긴다.
function shownEventAttrs(event: TraceSpanEvent): Record<string, unknown> {
  const attrs = event.attributes ?? {};
  if (!isBodyEvent(event.name)) return attrs;
  return Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== 'body'));
}

function capturedBodyLabel(eventName: string): string {
  if (eventName === 'request_body_masked') return '요청';
  if (eventName === 'response_body_masked') return '응답';
  return '바디';
}

function extractCapturedBodies(spans: TraceSpan[]): CapturedBody[] {
  return spans.flatMap((span) =>
    (span.events ?? [])
      .filter((event) => isBodyEvent(event.name))
      .map((event) => ({
        id: `${span.traceId}-${span.spanId}-${event.name}-${event.timeUnixNano ?? 0}`,
        label: capturedBodyLabel(event.name),
        body: attrString(event.attributes, 'body'),
        spanName: span.name || '(unnamed)',
        serviceName: span.serviceName,
        size: attrNumber(event.attributes, 'body_size'),
        truncated: attrBool(event.attributes, 'body_truncated'),
      }))
      .filter((item) => item.body !== ''),
  );
}

// Every signed-in role may read captured bodies. Callers without a user session get
// them stripped server-side (body deleted, body_redacted=true). Count them so the panel can show an access notice
// instead of silently hiding the section.
function countRedactedBodies(spans: TraceSpan[]): number {
  return spans.reduce(
    (n, span) =>
      n +
      (span.events ?? []).filter(
        (event) =>
          isBodyEvent(event.name) &&
          attrBool(event.attributes, 'body_redacted'),
      ).length,
    0,
  );
}

function formatCapturedBodyCopy(item: CapturedBody): string {
  return [
    `${item.label.toLowerCase()} body`,
    item.serviceName ? `service=${item.serviceName}` : null,
    `span=${item.spanName}`,
    item.truncated ? 'truncated=true' : null,
    item.body,
  ].filter(Boolean).join('\n');
}

interface HeaderEntry {
  name: string;
  value: string;
}

interface CapturedHeaders {
  id: string;
  spanName: string;
  serviceName?: string;
  request: HeaderEntry[];
  response: HeaderEntry[];
}

// OTel captures headers as `http.request.header.<name>` / `http.response.header.<name>`
// span attributes; values are arrays of strings per semconv. Sensitive names
// arrive already masked ("***") from ingest.
function headerValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(', ');
  return String(value ?? '');
}

function extractCapturedHeaders(spans: TraceSpan[]): CapturedHeaders[] {
  const out: CapturedHeaders[] = [];
  for (const span of spans) {
    const request: HeaderEntry[] = [];
    const response: HeaderEntry[] = [];
    for (const [key, value] of Object.entries(span.attributes ?? {})) {
      if (key.startsWith('http.request.header.')) {
        request.push({ name: key.slice('http.request.header.'.length), value: headerValue(value) });
      } else if (key.startsWith('http.response.header.')) {
        response.push({ name: key.slice('http.response.header.'.length), value: headerValue(value) });
      }
    }
    if (request.length === 0 && response.length === 0) continue;
    request.sort((a, b) => a.name.localeCompare(b.name));
    response.sort((a, b) => a.name.localeCompare(b.name));
    out.push({
      id: `${span.traceId}-${span.spanId}-headers`,
      spanName: span.name || '(unnamed)',
      serviceName: span.serviceName,
      request,
      response,
    });
  }
  return out;
}

function formatCapturedHeadersCopy(item: CapturedHeaders): string {
  const lines = [item.serviceName ? `service=${item.serviceName}` : null, `span=${item.spanName}`];
  if (item.request.length > 0) {
    lines.push('[request headers]', ...item.request.map((h) => `${h.name}: ${h.value}`));
  }
  if (item.response.length > 0) {
    lines.push('[response headers]', ...item.response.map((h) => `${h.name}: ${h.value}`));
  }
  return lines.filter(Boolean).join('\n');
}

export function TracePanel({ traceId, target, range, onClose }: TracePanelProps) {

  const navigate = useNavigate();
  const { serverId } = useParams<{ serverId?: string }>();
  const [searchParams] = useSearchParams();
  const [data, setData] = useState<TraceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const jumpTo = (tab: 'logs' | 'requests') => {
    // 버튼이 말한 건수가 목록에 다 나오도록 가장 이른 것까지 들어가는 기간으로 연다.
    const first = [...apiRequests, ...logs].map((row) => row.createdAt).reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
    onClose();
    navigate(traceTargetPath(target, tab, traceId, rangeIncluding(first, range ?? readRange(searchParams) ?? DEFAULT_RANGE), serverId));
  };

  const panelRef = useRef<HTMLDivElement>(null);
  useOverlay(true, onClose, panelRef);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const trace = await api.getTrace(traceId);
        if (!cancelled) setData(trace);
      } catch (error) {
        if (!cancelled) setError(getErrorMessage(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [traceId, attempt]);

  const spans = data?.spans ?? [];
  const logs = data?.logs ?? [];
  const apiRequests = data?.apiRequests ?? [];
  const capturedBodies = extractCapturedBodies(spans);
  const redactedBodyCount = countRedactedBodies(spans);
  const capturedHeaders = extractCapturedHeaders(spans);
  const head: TraceHead = data ? traceHead(data) : {};
  const container = target.kind === 'agent';
  const isEmpty = !loading && !error && spans.length === 0 && logs.length === 0 && apiRequests.length === 0;

  return (
    <div
      className={`fixed inset-0 z-overlay ${SCRIM_PANEL}`}
      role="dialog"
      aria-modal="true"
      aria-label="트레이스 상세"
      // 누르기와 클릭이 모두 배경일 때만 닫는다(패널 안에서 끌어 바깥에서 놓은 것은 닫지 않는다).
      {...backdropDismiss(onClose)}
    >
      <div
        ref={panelRef}
        data-modal-panel
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="fixed inset-y-0 right-0 w-full sm:w-[560px] lg:w-[720px] 2xl:w-[min(960px,50vw)] surface-float sm:rounded-l-card flex flex-col animate-slide-in-right"
      >
        {/* 불러오는 동안에도 두 줄의 높이를 지킨다. 긴 경로는 줄을 바꾸지 않고 자른다. */}
        <div className="flex-none space-y-intra border-b border-border py-3 ps-5 pe-3">
          <div className="flex items-center gap-2">
            <h3 className="min-w-0 flex-1 type-section-title text-text">
              {head.title ? <Truncate text={head.title} className="font-mono" /> : '트레이스'}
            </h3>
            <CopyButton onCopy={() => copy(traceId)} className={COPY_ACTION_SUBTLE} title="트레이스 ID 복사" hint={traceId}>
              <span className="max-sm:hidden">트레이스 ID 복사</span>
            </CopyButton>
            <IconButton icon={X} label="트레이스 상세 닫기" tone="quiet" size="sm" onClick={onClose} />
          </div>
          <div className="flex min-h-4 items-center gap-x-3 pe-2 type-caption tabular-nums text-text-muted">
            {head.request && <span className={`shrink-0 font-medium ${statusClass(head.request.statusCode)}`}><span className="sr-only">상태 코드 </span>{head.request.statusCode}</span>}
            {head.durationMs !== undefined && <span className="shrink-0 text-text">{formatMs(head.durationMs)}</span>}
            {head.serviceName && <Truncate text={head.serviceName} />}
            {head.startedAt !== undefined && <span className="shrink-0">{formatDateTime(head.startedAt)}</span>}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-item">
          {loading && (
            <div role="status" className="flex items-center justify-center py-10 type-control text-text-muted">
              <LoaderCircle className="mr-2 animate-spin" />
              트레이스를 불러오는 중…
            </div>
          )}

          {error && (
            <LoadErrorBanner inline title="트레이스를 불러오지 못했습니다" message={error} onRetry={() => setAttempt((n) => n + 1)} />
          )}

          {isEmpty && (
            <div className="text-center py-10 type-control text-text-muted">
              이 트레이스에 연결된 span·로그·API 요청이 없습니다.
            </div>
          )}

          {!loading && !error && (
            <>
              <LeadSection spans={spans} head={head} />
              {spans.length > 0 && <SpanTable spans={spans} container={container} onCopy={copy} />}
              {logs.length > 0 && <LogList logs={logs} onOpenAll={() => jumpTo('logs')} onCopy={copy} />}
              {capturedHeaders.length > 0 && <CapturedHeadersList items={capturedHeaders} container={container} onCopy={copy} />}
              {capturedBodies.length > 0 && <CapturedBodyList items={capturedBodies} container={container} onCopy={copy} />}
              {capturedBodies.length === 0 && redactedBodyCount > 0 && <RestrictedBodyNotice count={redactedBodyCount} />}
              {apiRequests.length > 0 && (
                <Button variant="ghost" size="sm" className="-ms-2.5" onClick={() => jumpTo('requests')}>
                  <Globe />
                  API 요청 목록에서 보기
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// 패널 안의 절. 머리 → 내용 8px(label)은 절이 갖는다(DESIGN.md §3.7 부모가 간격을 정한다).
function PanelSection({ title, count, action, children }: { title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-label">
      <div className="flex items-center gap-2">
        <h4 className="type-card-title text-text-muted">{title}</h4>
        {count !== undefined && (
          <span className="type-label-sm tabular-nums text-text bg-border px-2 py-0.5 rounded-full">
            {count}
          </span>
        )}
        {action && <div className="-my-1.5 -me-3 ml-auto">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** 첫 구역: 실패가 시작된 곳과 원인, 실패가 없으면 가장 오래 걸린 곳. 머리 다음에 바로 볼 하나만 보인다. */
function LeadSection({ spans, head }: { spans: TraceSpan[]; head: TraceHead }) {
  const { total } = traceBounds(spans);
  const [origin, ...others] = failureOrigins(spans);
  const cause = failureCause(origin, head.request);
  if (origin) {
    // 뿌리에서만 실패했으면 이름이 머리의 제목과 같으므로 어느 서비스인지를 말한다.
    const name = (origin === head.root && origin.serviceName) || spanLabel(origin);
    return (
      <PanelSection title="실패한 곳">
        <div className="flex items-start gap-2">
          <CircleAlert className="mt-1 text-crit-text" />
          <div className="min-w-0 flex-1 space-y-intra">
            <LeadLine name={name} tone="text-crit-text" note={others.length > 0 ? `외 ${others.length}곳` : undefined}
              ms={origin.durationMs} share={shareLabel(origin.endUnixNano - origin.startUnixNano, total)} />
            {cause && <Truncate as="p" lines={3} text={cause} className="font-mono type-body text-text" />}
          </div>
        </div>
      </PanelSection>
    );
  }
  if (cause) {
    return (
      <PanelSection title="실패 원인">
        <Truncate as="p" lines={3} text={cause} className="font-mono type-body text-text" />
      </PanelSection>
    );
  }
  const slowest = slowestSpan(spans);
  if (!slowest) return null;
  return (
    <PanelSection title="가장 오래 걸린 곳">
      <LeadLine name={spanLabel(slowest.span)} tone="text-text" timeNote={slowest.hasChildren ? '자체 처리' : undefined}
        ms={slowest.selfMs} share={shareLabel(slowest.selfNano, total)} />
    </PanelSection>
  );
}

function LeadLine({ name, tone, note, timeNote, ms, share }: { name: string; tone: string; note?: string; timeNote?: string; ms: number; share: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <span className={`min-w-0 wrap-anywhere font-mono type-section-title ${tone}`}>{withWordBreaks(name)}</span>
        {note && <span className="shrink-0 type-caption text-text-muted">{note}</span>}
      </p>
      <p className="flex shrink-0 items-baseline gap-x-2 type-caption tabular-nums text-text-muted">
        {timeNote && <span>{timeNote}</span>}
        <span className="type-section-title text-text">{formatMs(ms)}</span>
        <span>{`전체의 ${share}`}</span>
      </p>
    </div>
  );
}

function AttributeRows({ attrs }: { attrs: Record<string, unknown> }) {
  return (
    <dl className="space-y-intra">
      {Object.entries(attrs).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => (
        <div key={key} className="flex flex-wrap gap-x-2 font-mono type-caption-stack">
          <dt className="max-w-full wrap-anywhere text-text-muted">{key}:</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-all text-text">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function SpanDetail({ span, failed, container, onCopy }: { span: TraceSpan; failed: boolean; container: boolean; onCopy: CopyFn }) {
  const attrs = span.attributes ?? {};
  const events = span.events ?? [];
  return (
    <div className="space-y-label">
      <div className="flex flex-wrap items-center gap-x-3">
        <span className={SPAN_KIND_TEXT}>{span.kind}</span>
        {/* 상태도 실패가 시작된 span만 빨강이다. OK를 초록으로 칠하면 대상의 상태처럼 읽혔다(DESIGN §5.3). */}
        {span.statusCode && span.statusCode !== 'UNSET' && <span className={`type-label-sm ${failed ? 'text-crit-text' : 'text-text-muted'}`}>{span.statusCode}</span>}
        {span.serviceName && <span className="min-w-0 type-caption text-text-muted">{container ? <ContainerName name={span.serviceName} wrap /> : span.serviceName}</span>}
        {copyButton(() => onCopy(formatSpanCopy(span)), `${spanLabel(span)} 복사`)}
      </div>
      {span.statusMessage && (
        <div>
          <p className="mb-1 type-label-sm text-text-faint">실패 원인</p>
          <p className="wrap-anywhere font-mono type-caption-stack text-text">{span.statusMessage}</p>
        </div>
      )}
      {Object.keys(attrs).length > 0 && (
        <div>
          <p className="mb-1 type-label-sm text-text-faint">Attribute</p>
          <AttributeRows attrs={attrs} />
        </div>
      )}
      {events.length > 0 && (
        <div>
          <p className="mb-1 type-label-sm text-text-faint">Event</p>
          <ul className="space-y-label">
            {events.map((event, index) => (
              // span event에는 id가 없고 이름·시각이 겹칠 수 있다. 목록은 span에 고정돼 순서가 바뀌거나 걸러지지 않는다.
              // react-doctor-disable-next-line no-array-index-as-key
              <li key={`${event.name}-${event.timeUnixNano ?? index}`} className="space-y-intra">
                <p className="wrap-anywhere font-mono type-caption-stack text-text">
                  {event.name}
                  {event.timeUnixNano ? <span className="ml-2 text-text-muted">+{formatMs(Math.max(0, Math.round((event.timeUnixNano - span.startUnixNano) / 1_000_000)))}</span> : null}
                </p>
                {Object.keys(shownEventAttrs(event)).length > 0 && <div className="pl-3"><AttributeRows attrs={shownEventAttrs(event)} /></div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** 시간축의 막대. 아주 짧은 span도 4px은 보이고, 끝에서 시작해도 축을 넘지 않는다. */
function SpanBar({ left, width, failed, className }: { left: number; width: number; failed: boolean; className: string }) {
  return (
    <span aria-hidden="true" className={`absolute h-2.5 min-w-1 rounded-sm ${failed ? 'bg-crit' : 'bg-fill-neutral'} ${className}`}
      style={{ left: `min(${left}%, 100% - 0.25rem)`, width: `${width}%` }} />
  );
}

/** 축의 세로선: 0, 가운데, 끝. */
const AXIS_LINES = <span aria-hidden="true" className="absolute inset-0 border-x border-border"><span className="absolute inset-y-0 left-1/2 border-l border-border" /></span>;

function SpanTable({ spans, container, onCopy }: { spans: TraceSpan[]; container: boolean; onCopy: CopyFn }) {
  // 원인은 첫 구역이 말하므로 모두 접어 둔다.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const tableRef = useRef<HTMLTableElement>(null);
  const columns = useVisibleColumnCount(tableRef, 3);
  const headingId = useId();
  const { start, total } = traceBounds(spans);
  const totalMs = Math.floor(total / 1_000_000 + 0.001);
  const origins = new Set(failureOrigins(spans));
  const showService = new Set(spans.map((span) => span.serviceName).filter(Boolean)).size > 1;

  return (
    <table ref={tableRef} aria-labelledby={headingId} className="w-full table-fixed border-b border-border">
      <thead>
        <tr className="align-baseline">
          <th scope="col" className="pb-1.5 text-left sm:w-2/5"><h4 id={headingId} className="type-card-title text-text-muted">처리 과정</h4></th>
          <th scope="col" className="pb-1.5 max-sm:hidden">
            <span className="sr-only">시간축</span>
            <span aria-hidden="true" className="relative flex justify-between type-caption tabular-nums text-text-faint">
              <span>0</span>
              {/* 2 ms보다 짧으면 가운데와 끝이 같은 글자가 된다. */}
              {totalMs >= 2 && <span className="absolute left-1/2 -translate-x-1/2">{formatMs(Math.round(totalMs / 2))}</span>}
              <span>{formatMs(totalMs)}</span>
            </span>
          </th>
          <th scope="col" className="w-20"><span className="sr-only">걸린 시간</span></th>
        </tr>
      </thead>
      <tbody>
        {spanTree(spans).map(({ span, depth }) => {
          const failed = origins.has(span);
          const expanded = open.has(span.spanId);
          const label = spanLabel(span);
          const detailId = `${headingId}-${span.spanId}`;
          const bar = { left: ((span.startUnixNano - start) / total) * 100, width: (Math.max(span.endUnixNano - span.startUnixNano, 0) / total) * 100, failed };
          const text = failed ? 'type-label text-crit-text' : 'type-control text-text';
          return (
            <Fragment key={span.spanId}>
              <tr {...tableRowLinkHandlers} className="table-row-link border-t border-border align-top transition-colors hover:bg-surface-hover">
                <td className="py-1 pe-3">
                  {/* 들여쓰기는 깊이 8까지만(더 깊으면 이름 자리가 남지 않는다). */}
                  <div className="flex items-start gap-1" style={{ paddingLeft: `${Math.min(depth, 8) * 12}px` }}>
                    <ExpandToggle expanded={expanded} label={`${label} 상세`} data-row-link aria-controls={detailId} onClick={() => toggle(span.spanId)} />
                    <div className="min-w-0 flex-1 py-1.5 max-sm:py-3">
                      <div className="flex items-start gap-1.5">
                        <Tooltip content={label} overflow><span className={`line-clamp-3 min-w-0 wrap-anywhere font-mono ${text}`}>{withWordBreaks(label)}</span></Tooltip>
                        {failed && <><CircleAlert className="icon-lead shrink-0 text-crit-text" /><span className="sr-only">실패</span></>}
                      </div>
                      {showService && span.serviceName && <p className={`${CELL_SECONDARY} text-text-muted`}>{container ? <ContainerName name={span.serviceName} wrap /> : span.serviceName}</p>}
                    </div>
                  </div>
                </td>
                <td className="relative max-sm:hidden">
                  {AXIS_LINES}
                  <SpanBar {...bar} className="top-3.75" />
                  <span className="sr-only">{`${formatMs(Math.floor((span.startUnixNano - start) / 1_000_000 + 0.001))} 뒤 시작`}</span>
                </td>
                <td className={`py-2.5 pe-2 text-right tabular-nums max-sm:py-4 ${text}`}>{formatMs(span.durationMs)}</td>
              </tr>
              {/* 휴대폰: 막대가 이름 아래 한 줄이다. */}
              <tr aria-hidden="true" className="sm:hidden"><td colSpan={columns} className="relative h-4"><SpanBar {...bar} className="top-0" /></td></tr>
              {expanded && (
                <tr id={detailId}><td colSpan={columns} className="pb-4 ps-9 pe-2"><SpanDetail span={span} failed={failed} container={container} onCopy={onCopy} /></td></tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

function HeaderRows({ label, headers }: { label: string; headers: HeaderEntry[] }) {
  if (headers.length === 0) return null;
  return (
    <div>
      <p className="mb-1 type-label-sm text-text-faint">{label}</p>
      <dl className="space-y-intra">
        {headers.map((h) => (
          <div key={h.name} className="flex flex-wrap gap-x-2 font-mono type-caption-stack">
            <dt className="max-w-full wrap-anywhere text-text-muted">{h.name}:</dt>
            <dd className={`min-w-0 break-all ${h.value === '***' ? 'text-attn-text' : 'text-text'}`}>
              {h.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function CapturedHeadersList({ items, container, onCopy }: { items: CapturedHeaders[]; container: boolean; onCopy: CopyFn }) {

  return (
    <PanelSection title="헤더" count={items.length}>
      <ul className="space-y-label">
        {items.map((item) => (
          <li
            key={item.id}
            className="surface-sunken px-3 py-2 type-control"
          >
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {item.serviceName && (
                <span className="text-text-muted">{container ? <ContainerName name={item.serviceName} wrap /> : item.serviceName}</span>
              )}
              <Truncate text={item.spanName} className="flex-1 font-mono text-text-muted" />
              {copyButton(() => onCopy(formatCapturedHeadersCopy(item)), '헤더 복사')}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <HeaderRows label="요청" headers={item.request} />
              <HeaderRows label="응답" headers={item.response} />
            </div>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

// Shown when the backend stripped the bodies (see countRedactedBodies). It audit-logs
// every view it does allow, viewers included.
function RestrictedBodyNotice({ count }: { count: number }) {

  return (
    <PanelSection title="요청·응답 바디" count={count}>
      <div className="flex items-center gap-3 surface-sunken px-4 py-3 type-control">
        <Lock className="text-attn-text" />
        <p className="text-text-muted">
          요청·응답 바디를 볼 권한이 없습니다.
        </p>
      </div>
    </PanelSection>
  );
}

function CapturedBodyList({ items, container, onCopy }: { items: CapturedBody[]; container: boolean; onCopy: CopyFn }) {

  return (
    <PanelSection title="요청·응답 바디" count={items.length}>
      <p className="mb-2 flex items-center gap-1.5 type-caption text-text-faint">
        <ShieldCheck className="size-3.5" />
        모든 열람은 감사 로그에 기록됩니다
      </p>
      <ul className="space-y-label">
        {items.map((item) => (
          <li
            key={item.id}
            className="surface-sunken px-3 py-2 type-control"
          >
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="shrink-0 type-label-sm text-text">
                {item.label}
              </span>
              {item.serviceName && (
                <span className="text-text-muted">{container ? <ContainerName name={item.serviceName} wrap /> : item.serviceName}</span>
              )}
              <Truncate text={item.spanName} className="flex-1 font-mono text-text-muted" />
              {typeof item.size === 'number' && (
                <span className="type-caption text-text-faint">
                  {item.size}B
                </span>
              )}
              {item.truncated && (
                <span className="type-caption text-attn-text">
                  일부만 저장
                </span>
              )}
              {copyButton(() => onCopy(formatCapturedBodyCopy(item)), '바디 복사')}
            </div>
            <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all border-t border-border pt-2 font-mono text-xs text-text">{item.body}</pre>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

function LogList({ logs, onOpenAll, onCopy }: { logs: LogEntry[]; onOpenAll: () => void; onCopy: CopyFn }) {

  return (
    <PanelSection title="로그" action={<Button variant="ghost" size="sm" onClick={onOpenAll}><ScrollText />{`로그 ${logs.length}건 보기`}</Button>}>
      <ul className="space-y-label">
        {logs.map((log) => (
          <li
            key={log.id}
            className="flex items-baseline gap-2 surface-sunken px-3 py-2 type-control"
          >
            <span className={`${LEVEL_BASE} ${LEVEL_TEXT[log.level] ?? LEVEL_TEXT.info}`}>
              {log.level}
            </span>
            <span className="shrink-0 font-mono type-caption-stack tabular-nums text-text-muted">
              {formatClock(log.createdAt, true)}
            </span>
            <span className="font-mono type-caption-stack text-text wrap-anywhere flex-1 min-w-0">
              {log.message}
            </span>
            {/* 첫 줄 높이만큼만 자리를 차지한다(-my-1.5). 위 맞춤 행에서 버튼이 행을 키웠다. */}
            {copyButton(() => onCopy(formatLogCopy(log)), '로그 복사', 'self-start -my-1.5 max-sm:-my-3')}
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}
