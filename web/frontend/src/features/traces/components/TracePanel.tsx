
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, CopyButton, ExpandToggle, ICON_ACTION_SM, IconButton, LoadErrorBanner, ContainerName, Tooltip, Truncate, parseTimeRange, type GlobalTimeRange } from '../../../components/common';
import { copyOrWarn as copy } from '../../../hooks/useClipboardCopy';
import { useOverlay, SCRIM_PANEL, backdropDismiss } from '../../../hooks/useOverlay';
import { getErrorMessage } from '../../../utils/errors';
import { api, TraceDetail, TraceSpan, TraceSpanEvent, LogEntry, ApiRequest } from '../../../services/api';
import { LEVEL_BASE, LEVEL_TEXT } from '../../logs/logLevelStyle';
import { rangeIncluding } from '../../incidents/incidentRange';
import { ALL_REQUESTS_HASH, statusClass } from '../../api-requests/useRequestQuery';
import { SPAN_KIND_TEXT, spanBarColor } from '../spanKind';
import { appPath } from '../../servers/serverPaths';
import { formatClock, formatMs } from '../../../utils/incidentFormat';
import { containerPath } from '../../docker/dockerPaths';
import { Globe, LoaderCircle, Lock, ScrollText, ShieldCheck, X } from 'lucide-react';

interface TracePanelProps {
  traceId: string;
  target: TraceTarget;
  /** 보던 기간. 주지 않으면 주소의 `?range=`다. */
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
  const query = `traceId=${encodeURIComponent(traceId)}&range=${range}${tab === 'requests' ? ALL_REQUESTS_HASH : ''}`;
  if (target.kind === 'agent') {
    return `${containerPath(target.agentId, target.serviceKey)}?tab=${tab}&${query}`;
  }
  if (!serverId) return `/${tab === 'logs' ? 'logs' : 'api'}/${encodeURIComponent(target.observedServiceId)}?${query}`;
  return `${appPath(serverId, target.observedServiceId, tab)}&${query}`;
}

// span 상태는 글자색만: 오류만 빨강, 나머지는 muted. 틴트 배지는 눌린 상자(surface-sunken) 안에 두지 않고,
// OK를 정상 초록으로 칠하면 span 하나의 결과가 대상의 상태처럼 읽혔다(DESIGN §5.3).
const spanStatusText = (code: string | undefined) => (code === 'ERROR' ? 'text-crit-text' : 'text-text-muted');

/** 이름 없는 span. 화면에는 값 없음 표기(`-`, §2.8)를 쓰고, 복사 문자열은 기계가 읽는 `(unnamed)`를 둔다. */
const spanTitle = (name: string | undefined) => name || '-';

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

function formatApiRequestCopy(req: ApiRequest): string {
  return [
    `method=${req.method}`,
    `path=${req.path}`,
    `status=${req.statusCode}`,
    `duration=${formatMs(req.durationMs)}`,
    req.serviceName ? `service=${req.serviceName}` : null,
    req.traceId ? `traceId=${req.traceId}` : null,
    req.spanId ? `spanId=${req.spanId}` : null,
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
    navigate(traceTargetPath(target, tab, traceId, rangeIncluding(first, range ?? parseTimeRange(searchParams.get('range')) ?? '6h'), serverId));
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
        <div className="flex-none flex items-center gap-3 px-5 h-16 border-b border-border">
          <h3 className="type-section-title text-text shrink-0">트레이스</h3>
          <Truncate text={traceId} className="flex-1 font-mono text-xs text-text-faint" />
          <CopyButton
            onCopy={() => copy(traceId)}
            className={ICON_ACTION_SM}
            title="트레이스 ID 복사"
          />
          <IconButton icon={X} label="트레이스 상세 닫기" tone="quiet" size="sm" onClick={onClose} />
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

          {!loading && !error && (logs.length > 0 || apiRequests.length > 0) && (
            // 버튼 이름이 동작을 말한다(`로그 3건 보기`). 앞의 `탭에서 보기:` 라벨과 명사 버튼(`로그 (3)`)은 무엇이 일어나는지 말하지 않았다.
            <div className="-ms-2.5 flex flex-wrap items-center gap-2">
              {logs.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => jumpTo('logs')}>
                  <ScrollText />
                  {`로그 ${logs.length}건 보기`}
                </Button>
              )}
              {apiRequests.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => jumpTo('requests')}>
                  <Globe />
                  {`API 요청 ${apiRequests.length}건 보기`}
                </Button>
              )}
            </div>
          )}

          {!loading && !error && spans.length > 0 && (
            <SpanList spans={spans} container={target.kind === 'agent'} onCopy={copy} />
          )}
          {!loading && !error && capturedHeaders.length > 0 && (
            <CapturedHeadersList items={capturedHeaders} container={target.kind === 'agent'} onCopy={copy} />
          )}
          {!loading && !error && capturedBodies.length > 0 && (
            <CapturedBodyList items={capturedBodies} container={target.kind === 'agent'} onCopy={copy} />
          )}
          {!loading && !error && capturedBodies.length === 0 && redactedBodyCount > 0 && (
            <RestrictedBodyNotice count={redactedBodyCount} />
          )}
          {!loading && !error && apiRequests.length > 0 && (
            <ApiRequestList items={apiRequests} onCopy={copy} />
          )}
          {!loading && !error && logs.length > 0 && (
            <LogList logs={logs} onCopy={copy} />
          )}
        </div>
      </div>
    </div>
  );
}

// 패널 안의 절. 머리 → 내용 8px(label)은 절이 갖는다(DESIGN.md §3.7 부모가 간격을 정한다).
function PanelSection({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="space-y-label">
      <PanelSectionHeader title={title} count={count} />
      {children}
    </section>
  );
}

function PanelSectionHeader({ title, count }: { title: string; count: number }) {
  return (
    <div className="flex items-center gap-2">
      <h4 className="type-label text-text">{title}</h4>
      <span className="type-label-sm tabular-nums text-text bg-border px-2 py-0.5 rounded-full">
        {count}
      </span>
    </div>
  );
}

/** parentSpanId로 부모 → 자식(같은 부모는 시작 순)으로 펼치고 깊이를 붙인다. 부모가 이 트레이스에 없으면 루트로 둔다. */
function spanTree(spans: TraceSpan[]): { span: TraceSpan; depth: number }[] {
  const ids = new Set(spans.map((span) => span.spanId));
  const children = new Map<string, TraceSpan[]>();
  for (const span of spans) {
    const parent = span.parentSpanId && span.parentSpanId !== span.spanId && ids.has(span.parentSpanId) ? span.parentSpanId : '';
    children.set(parent, [...(children.get(parent) ?? []), span]);
  }
  const out: { span: TraceSpan; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string, depth: number) => {
    for (const span of [...(children.get(parent) ?? [])].sort((a, b) => a.startUnixNano - b.startUnixNano)) {
      if (seen.has(span.spanId)) continue;
      seen.add(span.spanId);
      out.push({ span, depth });
      walk(span.spanId, depth + 1);
    }
  };
  walk('', 0);
  // 부모가 서로를 가리키는 깨진 데이터도 span을 잃지 않는다.
  for (const span of spans) if (!seen.has(span.spanId)) out.push({ span, depth: 0 });
  return out;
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

function SpanDetail({ span }: { span: TraceSpan }) {
  const attrs = span.attributes ?? {};
  const events = span.events ?? [];
  return (
    <div className="space-y-label">
      {span.statusMessage && (
        <div>
          <p className="mb-1 type-label-sm text-text-faint">실패 원인</p>
          <p className="wrap-anywhere font-mono type-caption-stack text-crit-text">{span.statusMessage}</p>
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

const hasDetail = (span: TraceSpan) => Boolean(span.statusMessage) || Object.keys(span.attributes ?? {}).length > 0 || (span.events?.length ?? 0) > 0;

function SpanList({ spans, container, onCopy }: { spans: TraceSpan[]; container: boolean; onCopy: CopyFn }) {
  // 실패 원인이 있는 span은 펼친 채로 연다. 패널을 열자마자 "왜 실패했는지"가 보이게.
  const [open, setOpen] = useState(() => new Set(spans.filter((span) => span.statusCode === 'ERROR' && span.statusMessage).map((span) => span.spanId)));
  const toggle = (id: string) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // Waterfall bounds: earliest start → latest end across the trace.
  const traceStart = Math.min(...spans.map((s) => s.startUnixNano));
  const traceEnd = Math.max(...spans.map((s) => s.endUnixNano));
  const total = Math.max(traceEnd - traceStart, 1);

  return (
    <PanelSection title="Span" count={spans.length}>
      <ul className="space-y-label">
        {spanTree(spans).map(({ span, depth }) => {
          const leftPct = Math.min(Math.max(((span.startUnixNano - traceStart) / total) * 100, 0), 100);
          const widthPct = Math.min(Math.max(((span.endUnixNano - span.startUnixNano) / total) * 100, 0.75), 100 - leftPct);
          const expanded = open.has(span.spanId);
          return (
            <li
              key={`${span.traceId}-${span.spanId}`}
              className="surface-sunken px-3 py-2 type-control"
            >
              {/* 이름 줄 → 막대 4px(intra), 막대 → 상세 8px(label). */}
              <div className="space-y-label">
              <div className="space-y-intra">
              {/* 들여쓰기는 깊이 8까지만(더 깊으면 이름 자리가 남지 않는다). 막대는 들여쓰지 않아 시간축이 맞는다.
                  좁으면(휴대폰) 서비스·상태·시간·복사가 이름 아래 줄로 내려간다. 한 줄이면 이름이 몇 px로 줄었다. */}
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap" style={{ paddingLeft: `${Math.min(depth, 8) * 12}px` }}>
                {/* 휴대폰의 펼침·복사는 44px다(IconButton sm). 위아래를 당겨 이름 줄이 32px 때보다 높아지지 않게 한다. */}
                {hasDetail(span)
                  ? <ExpandToggle expanded={expanded} label={`${spanTitle(span.name)} 상세`} onClick={() => toggle(span.spanId)} className="-ml-2 max-sm:-my-1.5" />
                  : <span className="-ml-2 w-8 shrink-0 max-sm:w-11" aria-hidden="true" />}
                <span className={`shrink-0 ${SPAN_KIND_TEXT}`}>
                  {span.kind}
                </span>
                <Truncate text={spanTitle(span.name)} className="flex-1 font-mono text-text" />
                <div className="flex items-center gap-2 max-sm:basis-full max-sm:ps-8 sm:contents">
                  {span.serviceName && (
                    <Tooltip content={span.serviceName} overflow><span data-overflow className="max-w-40 min-w-0 truncate text-text-muted">{container ? <ContainerName name={span.serviceName} /> : span.serviceName}</span></Tooltip>
                  )}
                  {span.statusCode && span.statusCode !== 'UNSET' && (
                    <span className={`shrink-0 type-label-sm ${spanStatusText(span.statusCode)}`}>
                      {span.statusCode}
                    </span>
                  )}
                  <span className="text-text-muted shrink-0 tabular-nums">
                    {formatMs(span.durationMs)}
                  </span>
                  {copyButton(() => onCopy(formatSpanCopy(span)), `${spanTitle(span.name)} 복사`, 'max-sm:-my-1.5')}
                </div>
              </div>
              {/* Waterfall track: bar positioned/sized by the span's time window */}
              {/* 강제 색상 모드: 트랙은 외곽선, 오류가 아닌 막대(fill-neutral)는 CanvasText로 남긴다. 오류 막대(bg-crit)는 index.css가 지킨다. */}
              <div className="relative h-1.5 w-full rounded bg-border forced-colors:outline">
                <div
                  className={`absolute top-0 h-full rounded ${spanBarColor(span.statusCode)} ${span.statusCode === 'ERROR' ? '' : 'forced-colors:bg-[CanvasText]'}`}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                />
              </div>
              </div>
              {expanded && <SpanDetail span={span} />}
              </div>
            </li>
          );
        })}
      </ul>
    </PanelSection>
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

function ApiRequestList({ items, onCopy }: { items: ApiRequest[]; onCopy: CopyFn }) {

  return (
    <PanelSection title="API 요청" count={items.length}>
      <ul className="space-y-label">
        {items.map((req) => (
          <li
            key={req.id}
            className="surface-sunken px-3 py-2 type-control"
          >
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <span className="shrink-0 font-mono text-text-muted">
                {req.method}
              </span>
              <Truncate text={req.path} className="flex-1 font-mono text-text" />
              {/* 요청 목록과 같은 색. isError 기준이면 422가 초록이었다. */}
              <span className={`shrink-0 font-medium tabular-nums ${statusClass(req.statusCode)}`}>
                {req.statusCode}
              </span>
              <span className="text-text-muted shrink-0 tabular-nums">
                {formatMs(req.durationMs)}
              </span>
              {copyButton(() => onCopy(formatApiRequestCopy(req)), 'API 요청 복사')}
            </div>
            {req.error && <p className="mt-1 wrap-anywhere font-mono type-caption-stack text-text">{req.error}</p>}
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

function LogList({ logs, onCopy }: { logs: LogEntry[]; onCopy: CopyFn }) {

  return (
    <PanelSection title="로그" count={logs.length}>
      <ul className="space-y-label">
        {logs.map((log) => (
          <li
            key={log.id}
            className="flex items-start gap-2 surface-sunken px-3 py-2 type-control"
          >
            <span className={`${LEVEL_BASE} icon-lead ${LEVEL_TEXT[log.level] ?? LEVEL_TEXT.info}`}>
              {log.level}
            </span>
            <span className="icon-lead shrink-0 font-mono type-caption-stack tabular-nums text-text-muted">
              {formatClock(log.createdAt, true)}
            </span>
            <span className="font-mono type-caption-stack text-text wrap-anywhere flex-1 min-w-0">
              {log.message}
            </span>
            {/* 첫 줄 높이만큼만 자리를 차지한다(-my-1.5). 위 맞춤 행에서 버튼이 행을 키웠다. */}
            {copyButton(() => onCopy(formatLogCopy(log)), '로그 복사', '-my-1.5 max-sm:-my-3')}
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}
