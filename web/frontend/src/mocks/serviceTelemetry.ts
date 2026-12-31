import { HISTOGRAM_SPREAD, createMetricTelemetry } from './demoMetrics';
import { filterMetricPoints } from './metricQuery';
import type {
  ApiRequest, LogEntry, OtelHistogramQuantiles, OtelMetricName, OtelMetricPoint,
  TraceDetail, TraceSummary,
} from '../services/api';

// 초에 맞춘다: 같은 초에 반복된 로그의 시각을 밀리초로 정한다(burst).
const now = Math.floor(Date.now() / 1000) * 1000;
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

// Each service has its own operations, log vocabulary and metric series.
// routes are `METHOD /path/:template` so a cancel is always a POST and a lookup a GET.
// volume/failEvery: background request count and 1-in-N 500s, so the API list has a visible order
// (defaults 64 and 17; 0 = no background 500s).
// incident: the demo's live failure (attention scenario) — a dependency degrades over the last
// `minutes`, so the listed routes fail more and more often and slow down.
interface Incident { minutes: number; routes: string[]; statusCode: number }
// burst: 20분 전의 실패(trace 6)와 같은 초에 실패한 배경 요청. request번째 요청과 log번째 로그를 그 시각으로 옮기므로 건수는 그대로다.
// 로그 하나로 묶이지만 Endpoint와 트레이스가 서로 다르다.
interface Burst { request: number; log: number; offsetMs: number }
const profiles: Record<string, { routes: string[]; operation: string; dependency: string; latency: number; volume?: number; failEvery?: number; incident?: Incident; burst?: Burst[]; exception?: { type: string; stack: string } }> = {
  api: { routes: ['POST /api/v1/auth/login', 'GET /api/v1/users/:id', 'GET /api/v1/products'], operation: 'HTTP request completed', dependency: 'auth.internal', latency: 42 },
  postgres: { routes: [], operation: 'Checkpoint completed', dependency: 'replica-02', latency: 5 },
  'payment-worker': { routes: [], operation: 'Payment processed successfully', dependency: 'payments.partner.io', latency: 480 },
  'checkout-api': { routes: ['POST /checkout/sessions', 'GET /checkout/cart/:id', 'POST /checkout/confirm'], operation: 'Checkout session created', dependency: 'auth.internal', latency: 128,
    burst: [{ request: 16, log: 19, offsetMs: -412 }, { request: 33, log: 38, offsetMs: 370 }],
    exception: { type: 'ReadTimeout', stack: [
      'Traceback (most recent call last):',
      '  File "/app/checkout/confirm.py", line 88, in confirm_order',
      '    session = verify_token(request.headers["authorization"])',
      '  File "/app/checkout/auth.py", line 41, in verify_token',
      '    response = client.post(AUTH_URL, json=payload, timeout=1.5)',
      'requests.exceptions.ReadTimeout: auth.internal deadline exceeded after 1500ms',
    ].join('\n') },
  },
  'payments-api': { routes: ['POST /v1/payments', 'POST /v1/refunds', 'GET /v1/payments/:id'], operation: 'Payment authorization completed', dependency: 'payments.partner.io', latency: 214, volume: 96, failEvery: 6 },
  'orders-api': {
    routes: ['POST /v1/orders', 'GET /v1/orders/:id', 'POST /v1/orders/:id/cancel', 'GET /v1/orders'], operation: 'Order reservation completed', dependency: 'inventory.internal', latency: 86, volume: 420, failEvery: 60,
    // Checkout API's uptime outage (6 minutes ago) is the visible end of this: inventory.internal started timing out 26 minutes ago.
    incident: { minutes: 26, routes: ['POST /v1/orders', 'POST /v1/orders/:id/cancel'], statusCode: 503 },
  },
  'inventory-api': { routes: ['GET /v1/inventory/:id', 'POST /v1/reservations', 'POST /v1/stock/reconcile'], operation: 'Stock reservation committed', dependency: 'inventory-db', latency: 32, volume: 40, failEvery: 0 },
  'search-api': { routes: ['GET /v1/search', 'GET /v1/suggestions', 'GET /v1/indexes/:id'], operation: 'Search query served', dependency: 'opensearch:9200', latency: 67, volume: 140, failEvery: 45 },
  'catalog-worker': { routes: [], operation: 'Product catalog batch indexed', dependency: 'catalog-db', latency: 320 },
  'notification-worker': { routes: [], operation: 'Notification delivered', dependency: 'smtp.example.com', latency: 75 },
  'billing-worker': { routes: [], operation: 'Invoice reconciliation completed', dependency: 'billing-db', latency: 640 },
  redis: { routes: [], operation: 'Cache snapshot saved', dependency: 'redis-replica', latency: 3 },
  pgbouncer: { routes: [], operation: 'Pool stats flushed', dependency: 'postgres:5432', latency: 2 },
  'backup-runner': { routes: [], operation: 'WAL segment archived', dependency: 's3.backup.internal', latency: 1800 },
  nginx: { routes: ['GET /health', 'GET /assets/app.js', 'GET /'], operation: 'Edge request forwarded', dependency: 'upstream-api', latency: 12 },
};

// 컨테이너 이름은 `프로젝트/서비스`다. 앱과 같은 일을 하는 컨테이너는 그 앱의 내용을 쓴다.
profiles['search/api'] = profiles['search-api'];
profiles['inventory/api'] = profiles['inventory-api'];
const profileOf = (name: string) => profiles[name] ?? profiles[name.slice(name.indexOf('/') + 1)];

// dependency가 응답하지 않을 때 기다리는 시간. 메시지, 실패한 호출의 길이, 요청 시간이 모두 이 값에서 나온다.
const timeoutMs = (latency: number) => Math.max(100, Math.round(latency * 12 / 100) * 100);
/** 실패한 요청에서 dependency를 부르기 전후에 쓰는 시간(DB 조회 12ms, 캐시 4ms와 그 사이). */
const FAILED_OVERHEAD_MS = 32;
const REFUSED_MS = 2;

const routeMethod = (route: string) => route.split(' ')[0];
/** 로그는 요청이 끝날 때 남는다. */
const endedAt = (createdAt: string, durationMs: number) => new Date(Date.parse(createdAt) + durationMs).toISOString();
const routePath = (route: string) => route.split(' ')[1];
/** `/v1/orders/:id` → `/v1/orders/4201`: 목록에 보이는 실제 경로. */
const concretePath = (route: string, id: number) => routePath(route).replace(':id', String(id));

export interface DemoTelemetry {
  logs: LogEntry[];
  requests: ApiRequest[];
  traces: TraceDetail[];
  metricNames: OtelMetricName[];
  metricPoints: Record<string, OtelMetricPoint[]>;
}

export function createServiceTelemetry(
  serviceId: string,
  serviceName: string,
  index: number,
  agentId?: string,
  seedLogs: LogEntry[] = [],
  seedRequests: ApiRequest[] = [],
  seedTraces: TraceDetail[] = [],
  /** attention 시나리오의 진행 중 장애를 넣을지. normal 시나리오는 넣지 않는다. */
  withIncident = true,
): DemoTelemetry {
  const profile = profileOf(serviceName);
  const baseId = (index + 1) * 10_000;
  const scope = { serviceId, serviceName, agentId };
  const logs: LogEntry[] = seedLogs.map(log => ({
    ...log, ...scope,
    ...(log.metadata?.resource ? { metadata: { ...log.metadata, resource: { ...log.metadata.resource, 'service.name': serviceName } } } : {}),
  }));
  const requests: ApiRequest[] = seedRequests.map(row => ({ ...row, ...scope }));
  const traces: TraceDetail[] = seedTraces.map(trace => ({
    ...trace,
    spans: trace.spans.map(span => ({ ...span, serviceId, serviceName })),
    logs: [], apiRequests: [],
  }));
  const timeout = timeoutMs(profile.latency);
  const timeoutError = `${profile.dependency} deadline exceeded after ${timeout}ms`;
  const refusedError = `${profile.dependency} connection refused`;
  /** 연결 거부는 바로 끝나고, 나머지 실패는 제한 시간을 다 기다린다. */
  const failedCallMs = (error: string) => error === refusedError ? REFUSED_MS : timeout;
  const hex = (id: number, length: number) => id.toString(16).padStart(length, '0');
  /** 요청 하나(워커는 작업 하나)의 트레이스: 들어온 span 하나와 그 안에서 차례로 부른 셋. 실패하면 마지막 호출(dependency)이 원인이다. */
  const addTrace = (id: number, route: string | undefined, error: string | undefined, duration: number, createdAt: string, request?: ApiRequest) => {
    const traceId = hex(id, 32), spanId = hex(id, 16);
    const start = new Date(createdAt).getTime() * 1_000_000;
    // [시작, 길이] ms. 성공한 요청은 요청 시간을 나눠 갖는다.
    const steps = error ? [[4, 12], [18, 4], [26, failedCallMs(error)]] : [[0.04, 0.15], [0.22, 0.05], [0.3, 0.6]].map(step => step.map(part => part * duration));
    traces.push({
      traceId, logs: [], apiRequests: request ? [request] : [],
      spans: [
        {
          id: id * 4, serviceId, serviceName, traceId, spanId,
          name: route ?? `${serviceName}.process`, kind: route ? 'SERVER' : 'CONSUMER',
          startUnixNano: start, endUnixNano: start + duration * 1_000_000, durationMs: duration,
          statusCode: error ? 'ERROR' : 'OK', createdAt,
          attributes: request ? { 'http.request.method': request.method, 'http.route': request.pathTemplate, 'url.path': request.path, 'http.response.status_code': request.statusCode } : { 'messaging.system': 'kafka', 'messaging.destination.name': serviceName },
          resource: { 'service.name': serviceName, 'deployment.environment': 'demo' },
        },
        ...['SELECT records', 'cache.lookup', profile.dependency].map((operation, child) => ({
          id: id * 4 + child + 1, serviceId, serviceName, traceId,
          spanId: hex(id * 4 + child + 100, 16), parentSpanId: spanId,
          name: operation, kind: 'CLIENT', startUnixNano: start + steps[child][0] * 1_000_000,
          endUnixNano: start + (steps[child][0] + steps[child][1]) * 1_000_000,
          durationMs: Math.round(steps[child][1]),
          statusCode: error && child === 2 ? 'ERROR' : 'OK',
          statusMessage: child === 2 ? error : undefined,
          attributes: child === 0 ? { 'db.system': 'postgresql', 'db.operation': 'SELECT' } : { 'server.address': child === 1 ? 'redis' : profile.dependency },
          createdAt,
        })),
      ],
    });
  };
  for (let i = 0; i < 8; i += 1) {
    // 둘 중 하나(8분 전)는 최근 10분 안이라 평소 상태의 앱에는 두지 않는다(withIncident=false면 20분 전 하나만).
    const failed = i === 6 || (i === 2 && withIncident);
    const duration = failed ? timeout + FAILED_OVERHEAD_MS : profile.latency + i * 7;
    const route = profile.routes[i % profile.routes.length];
    const createdAt = ago(2 + i * 3);
    const request: ApiRequest | undefined = route ? {
      ...scope, id: baseId + i, requestId: `${serviceId}-${i}`, method: routeMethod(route),
      path: concretePath(route, 4200 + i), pathTemplate: routePath(route),
      statusCode: failed ? 503 : 200, durationMs: duration, isError: failed,
      error: failed ? timeoutError : undefined,
      traceId: hex(baseId + i, 32), spanId: hex(baseId + i, 16), clientIp: `10.42.${index}.${10 + i}`, createdAt,
    } : undefined;
    if (request) requests.push(request);
    addTrace(baseId + i, route, failed ? timeoutError : undefined, duration, createdAt, request);
  }
  const volume = profile.volume ?? 64;
  const failEvery = profile.failEvery ?? 17;
  /** burst의 로그 번호 → 그 요청. */
  const burstRequests = new Map<number, ApiRequest>();
  for (let i = 0; profile.routes.length && i < volume; i += 1) {
    const route = profile.routes[i % profile.routes.length];
    const burst = profile.burst?.find(row => row.request === i);
    if (burst) {
      const id = baseId + 100 + i, durationMs = timeout + FAILED_OVERHEAD_MS;
      const createdAt = new Date(Date.parse(ago(20)) + burst.offsetMs).toISOString();
      const request: ApiRequest = {
        ...scope, id, requestId: `${serviceId}-request-${i}`, method: routeMethod(route), path: concretePath(route, 8000 + i), pathTemplate: routePath(route),
        statusCode: 503, durationMs, isError: true, error: timeoutError, traceId: hex(id, 32), spanId: hex(id, 16), createdAt,
      };
      requests.push(request);
      addTrace(id, route, timeoutError, durationMs, createdAt, request);
      burstRequests.set(burst.log, request);
      continue;
    }
    // 4xx는 몇 가지 뻔한 실패뿐이다: 본문 검증(POST 422), 없는 id(GET …/:id 404). GET 목록에 422는 없다.
    const post = routeMethod(route) === 'POST', byId = routePath(route).includes(':id');
    // 배경 500은 N건마다 하나이되 첫 요청(지금)은 아니다: 평소 상태의 앱이 최근 10분에 오류를 갖지 않게.
    const statusCode = failEvery && i % failEvery === failEvery - 1 ? 500 : post && i % 11 === 0 ? 422 : byId && !post && i % 23 === 0 ? 404 : 200;
    requests.push({
      ...scope, id: baseId + 100 + i, requestId: `${serviceId}-request-${i}`, method: routeMethod(route),
      path: concretePath(route, 8000 + i), pathTemplate: routePath(route), statusCode,
      durationMs: statusCode === 500 ? profile.latency * 8 : profile.latency + (i % 9) * 6,
      isError: statusCode >= 500,
      error: statusCode === 500 ? `${profile.dependency} unavailable` : statusCode === 422 ? 'validation failed: items[0].sku is required' : statusCode === 404 ? 'not found' : undefined,
      // 6시간 창을 지금까지 고르게 채운다.
      createdAt: ago(1 + i * 358 / volume),
    });
  }
  // 지난주 같은 시간의 정상 요청. 차트 비교와 최근 10분 판정도 같은 원본 요청에서 계산한다.
  requests.push(...requests.map(row => ({
    ...row, id: row.id + 100_000_000, requestId: `${row.requestId}-last-week`, traceId: undefined, spanId: undefined,
    createdAt: new Date(Date.parse(row.createdAt) - 7 * 24 * 3600_000).toISOString(),
  })));
  // 진행 중 장애: 마지막 `minutes`분 동안 요청이 촘촘히 들어오고, 장애 경로는 뒤로 갈수록 자주 실패하며 느려진다.
  // 같은 Endpoint·503에서도 다른 메시지가 나타나므로 오류 유형 선택을 데모에서도 확인할 수 있다.
  const incident = withIncident ? profile.incident : undefined;
  if (incident) {
    const perMinute = 6;
    const total = incident.minutes * perMinute;
    for (let i = 0; i < total; i += 1) {
      const route = profile.routes[i % profile.routes.length];
      const progress = i / total; // 0 = 장애 시작, 1 = 지금
      const failing = incident.routes.includes(route) && i % (progress > 0.6 ? 2 : progress > 0.3 ? 4 : 8) === 0;
      const statusCode = failing ? incident.statusCode : routeMethod(route) === 'POST' && routePath(route) === '/v1/orders' ? 201 : 200;
      const id = baseId + 5000 + i;
      const error = failing ? (i % 16 === 0 ? refusedError : timeoutError) : undefined;
      const request: ApiRequest = {
        ...scope, id, requestId: `${serviceId}-incident-${i}`, method: routeMethod(route),
        path: concretePath(route, 9000 + i), pathTemplate: routePath(route), statusCode,
        durationMs: error ? failedCallMs(error) + FAILED_OVERHEAD_MS : Math.round(profile.latency * (1 + (incident.routes.includes(route) ? 2 * progress : 0.3 * progress)) + (i % 7) * 4),
        isError: failing, error,
        ...(failing && { traceId: hex(id, 32), spanId: hex(id, 16) }),
        createdAt: ago(incident.minutes * (1 - progress)),
      };
      requests.push(request);
      // 실패한 요청은 모두 트레이스와 오류 로그 한 건이 있다: 오류 유형 → 요청 → 트레이스 → 로그를 데모에서도 따라갈 수 있다.
      if (error) {
        addTrace(id, route, error, request.durationMs, request.createdAt, request);
        logs.push({
          ...scope, id, level: 'error', message: `${serviceName}: ${error}`, source: 'otlp', traceId: request.traceId, spanId: request.spanId,
          metadata: { attributes: { 'service.name': serviceName, 'deployment.environment': 'demo', 'server.address': profile.dependency, 'http.route': request.pathTemplate } },
          createdAt: endedAt(request.createdAt, request.durationMs),
        });
      }
    }
  }
  for (let i = 0; i < 144; i += 1) {
    const trace = traces[seedTraces.length + i % 8];
    const burst = burstRequests.get(i);
    const level = (i < 8 ? trace.spans[0].statusCode === 'ERROR' : i % 19 === 0) ? 'error' : i % 13 === 0 ? 'warn' : 'info';
    const message = level === 'error' ? `${serviceName}: ${timeoutError}`
      : level === 'warn' ? `${serviceName}: retry queue above threshold — ${20 + i} pending jobs`
        : `${profile.operation} — batch ${1000 + i}`;
    logs.push({
      ...scope, id: baseId + 1000 + i, level, message, source: 'otlp',
      traceId: burst?.traceId ?? (i < 8 ? trace.traceId : undefined), spanId: burst?.spanId ?? (i < 8 ? trace.spans[0].spanId : undefined),
      metadata: { attributes: {
        'service.name': serviceName, 'deployment.environment': 'demo', 'server.address': profile.dependency,
        ...(level === 'info' && { 'batch.id': 1000 + i }),
        // 스택 트레이스는 가장 최근 실패의 로그 하나에 있다.
        ...(level === 'error' && i === 2 && profile.exception && { 'exception.type': profile.exception.type, 'exception.message': timeoutError, 'exception.stacktrace': profile.exception.stack }),
      } },
      createdAt: burst ? endedAt(burst.createdAt, burst.durationMs) : i < 8 ? endedAt(trace.spans[0].createdAt, trace.spans[0].durationMs) : ago(1 + i * 9),
    });
  }
  logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  requests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // 서버처럼 같은 트레이스에서 가장 먼저 온 요청을 로그에 붙인다.
  const byTrace = new Map(requests.map(request => [request.traceId, request]));
  for (const log of logs) {
    const request = log.traceId ? byTrace.get(log.traceId) : undefined;
    if (request) log.linkedRequest = { id: request.id, method: request.method, path: request.path, pathTemplate: request.pathTemplate || request.path, statusCode: request.statusCode, isError: request.isError };
  }
  for (const trace of traces) {
    trace.logs = logs.filter(log => log.traceId === trace.traceId);
    trace.apiRequests = requests.filter(request => request.traceId === trace.traceId);
  }
  const { metricNames, metricPoints } = createMetricTelemetry(serviceId, serviceName, index, baseId, profile.routes.map(routePath), profile.latency, withIncident);
  return { logs, requests, traces, metricNames, metricPoints };
}

export function telemetryTraces(data: DemoTelemetry): TraceSummary[] {
  return data.traces.map(trace => {
    const root = trace.spans[0];
    return { traceId: trace.traceId, name: root.name, kind: root.kind, serviceName: root.serviceName, startTime: root.createdAt, durationMs: root.durationMs, spanCount: trace.spans.length, errorCount: trace.spans.filter(span => span.statusCode === 'ERROR').length };
  });
}

export function telemetryQuantiles(data: DemoTelemetry, name: string, query = new URLSearchParams()): OtelHistogramQuantiles | null {
  const metric = data.metricNames.find(row => row.metricName === name);
  if (metric?.metricType !== 'histogram') return null;
  // Demo histograms represent 20 known observations per point (HISTOGRAM_SPREAD), with a mean
  // equal to the point's value — the same observations its buckets count. Filtering must also filter the distribution.
  const points = filterMetricPoints(data.metricPoints[name] ?? [], query);
  const values = points.flatMap(point => HISTOGRAM_SPREAD.map(m => point.value * m)).sort((a, b) => a - b);
  if (!values.length) return null;
  const percentile = (p: number) => values[Math.max(0, Math.ceil(values.length * p) - 1)];
  return {
    metricName: name, unit: metric.unit, count: values.length,
    p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99),
  };
}
