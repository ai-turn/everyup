import type { ApiRequest, TraceDetail, TraceSpan } from '../../services/api';

// 트레이스 패널이 무엇을 먼저 보일지 고르는 계산. 화면은 TracePanel이 그린다.

const attr = (span: TraceSpan, ...keys: string[]): string => {
  for (const key of keys) {
    const value = span.attributes?.[key];
    if (typeof value === 'string' && value) return value;
  }
  return '';
};

/** 주소에서 호스트와 경로만 남긴다. 쿼리 문자열과 계정 정보(`user:pass@`)는 뺀다. 읽을 수 없는 주소는 빈 글자다. */
function hostAndPath(address: string): string {
  try {
    const { host, pathname } = new URL(address);
    return host && `${host}${pathname === '/' ? '' : pathname}`;
  } catch {
    return '';
  }
}

const METHOD_ONLY = /^(?:HTTP )?(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|CONNECT|TRACE)$/i;

/**
 * 화면에 쓰는 span 이름. 표준 계측의 HTTP 호출은 이름이 `POST`뿐이라 속성의 주소를 붙인다(`POST inventory.internal/v1/reservations`).
 * 받은 요청(SERVER)의 주소는 자기 자신이라 경로만 붙인다. 이름이 없으면 값 없음 표기(`-`, §2.8)다.
 */
export function spanLabel(span: TraceSpan): string {
  const method = METHOD_ONLY.exec(span.name)?.[1];
  if (!method) return span.name || '-';
  const target = span.kind === 'SERVER'
    ? attr(span, 'http.route', 'url.path', 'http.target').split(/[?#]/)[0]
    : hostAndPath(attr(span, 'url.full')) || hostAndPath(attr(span, 'http.url'))
      || attr(span, 'server.address', 'net.peer.name').split(/[/?#]/)[0].replace(/^.*@/, '');
  return target ? `${method} ${target}` : span.name;
}

/** parentSpanId로 부모 → 자식(같은 부모는 시작 순)으로 펼치고 깊이를 붙인다. 부모가 이 트레이스에 없으면 뿌리로 둔다. */
export function spanTree(spans: TraceSpan[]): { span: TraceSpan; depth: number }[] {
  const children = childrenOf(spans);
  const out: { span: TraceSpan; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string, depth: number) => {
    for (const span of children.get(parent) ?? []) {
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

/** 부모 spanId → 시작 순 자식. 뿌리(부모가 없거나 이 트레이스에 없는 span)는 빈 글자 아래에 있다. */
function childrenOf(spans: TraceSpan[]): Map<string, TraceSpan[]> {
  const ids = new Set(spans.map((span) => span.spanId));
  const children = new Map<string, TraceSpan[]>();
  for (const span of [...spans].sort((a, b) => a.startUnixNano - b.startUnixNano)) {
    const parent = span.parentSpanId && span.parentSpanId !== span.spanId && ids.has(span.parentSpanId) ? span.parentSpanId : '';
    const siblings = children.get(parent);
    if (siblings) siblings.push(span); else children.set(parent, [span]);
  }
  return children;
}

/** 실패가 시작된 span: 안쪽에 오류 span이 없는 오류 span, 시작 순. 바깥의 오류 span은 그 때문에 실패한 것이다. */
export function failureOrigins(spans: TraceSpan[]): TraceSpan[] {
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const errors = spans.filter((span) => span.statusCode === 'ERROR').sort((a, b) => a.startUnixNano - b.startUnixNano);
  const outer = new Set<string>();
  for (const error of errors) {
    // 이미 표시한 바깥 span에서 멈춘다: 그 위는 표시돼 있고, 서로를 가리키는 부모에서도 끝난다.
    for (let id = error.parentSpanId; id && id !== error.spanId && !outer.has(id); id = byId.get(id)?.parentSpanId) outer.add(id);
  }
  const origins = errors.filter((span) => !outer.has(span.spanId));
  return origins.length > 0 ? origins : errors;
}

/** 원인 한 문장. 메시지에 이어 붙은 스택은 뺀다(펼친 상세에 있다). */
export function failureCause(span: TraceSpan | undefined, request: ApiRequest | undefined): string {
  const exception = span?.events?.filter((event) => event.name === 'exception').slice(-1)[0]?.attributes;
  const type = typeof exception?.['exception.type'] === 'string' ? exception['exception.type'] : '';
  const message = typeof exception?.['exception.message'] === 'string' ? exception['exception.message'] : '';
  const raised = type && message && !message.startsWith(type) ? `${type}: ${message}` : message || type;
  return (span?.statusMessage || raised || request?.error || '').split(/\n\s*at /)[0].trim();
}

/** 가장 오래 걸린 span. 안쪽 호출과 겹치는 시간을 뺀 길이(self)로 고른다. span이 하나뿐이면 고를 것이 없다. */
export function slowestSpan(spans: TraceSpan[]): { span: TraceSpan; selfNano: number; selfMs: number; hasChildren: boolean } | undefined {
  if (spans.length < 2) return undefined;
  const children = childrenOf(spans);
  const measured = spans.map((span) => {
    const inner = children.get(span.spanId) ?? [];
    let covered = 0;
    let reached = span.startUnixNano;
    for (const child of inner) {
      const from = Math.max(child.startUnixNano, reached);
      const to = Math.min(child.endUnixNano, span.endUnixNano);
      if (to > from) { covered += to - from; reached = to; }
    }
    return {
      span, hasChildren: inner.length > 0,
      selfNano: Math.max(span.endUnixNano - span.startUnixNano - covered, 0),
      // 안쪽 호출이 없으면 표의 걸린 시간과 같은 숫자다.
      selfMs: Math.max(span.durationMs - Math.round(covered / 1_000_000), 0),
    };
  });
  return measured.reduce((a, b) => (b.selfNano > a.selfNano ? b : a));
}

/** 시간축: 가장 이른 시작부터 가장 늦은 끝까지. */
export function traceBounds(spans: TraceSpan[]): { start: number; total: number } {
  const start = spans.reduce((min, span) => Math.min(min, span.startUnixNano), Infinity);
  const end = spans.reduce((max, span) => Math.max(max, span.endUnixNano), -Infinity);
  return { start, total: Math.max(end - start, 1) };
}

/** 전체에서 차지하는 비율. 조금이라도 모자라면 100%라고 하지 않는다. */
export function shareLabel(part: number, total: number): string {
  const percent = Math.min((part / total) * 100, 100);
  return percent < 1 ? '1% 미만' : `${percent < 100 ? Math.min(Math.round(percent), 99) : 100}%`;
}

export interface TraceHead {
  /** 메서드와 경로, 뿌리 span의 이름. 둘 다 없으면 없다. */
  title?: string;
  request?: ApiRequest;
  root?: TraceSpan;
  durationMs?: number;
  serviceName?: string;
  startedAt?: string | number;
}

/** 머리에 보일 것. 요청이 여럿이면(서비스를 건너간 호출) 뿌리 span의 요청이고, 없으면 가장 이른 요청이다. */
export function traceHead({ spans, logs, apiRequests }: TraceDetail): TraceHead {
  const root = spanTree(spans)[0]?.span;
  const earliest = <T extends { createdAt: string }>(rows: T[]): T | undefined =>
    rows.reduce<T | undefined>((a, b) => (a && Date.parse(a.createdAt) <= Date.parse(b.createdAt) ? a : b), undefined);
  const request = apiRequests.find((row) => row.spanId && row.spanId === root?.spanId) ?? earliest(apiRequests);
  const log = earliest(logs);
  const bounds = spans.length > 0 ? traceBounds(spans) : undefined;
  return {
    title: request ? `${request.method} ${request.path}` : root && spanLabel(root),
    request, root,
    // 서버의 durationMs처럼 내림한다. 나노초는 number에서 256ns까지 어긋나 1ms가 줄지 않게 조금 더한다.
    durationMs: bounds ? Math.floor(bounds.total / 1_000_000 + 0.001) : request?.durationMs,
    serviceName: request?.serviceName || root?.serviceName || log?.serviceName,
    startedAt: bounds ? bounds.start / 1_000_000 : request?.createdAt ?? log?.createdAt,
  };
}
