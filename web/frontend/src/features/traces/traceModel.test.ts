import { expect, test } from 'vitest';
import type { ApiRequest, LogEntry, TraceSpan } from '../../services/api';
import { failureCause, failureOrigins, shareLabel, slowestSpan, spanLabel, spanTree, traceHead } from './traceModel';

/** [시작, 끝] ms. */
const span = (spanId: string, [from, to]: [number, number], over: Partial<TraceSpan> = {}): TraceSpan => ({
  id: 1, traceId: 't', spanId, name: spanId, kind: 'INTERNAL', serviceName: 'orders-api', statusCode: 'OK',
  startUnixNano: from * 1_000_000, endUnixNano: to * 1_000_000, durationMs: to - from, createdAt: '2026-12-31T00:00:00Z', ...over,
});
const request = (over: Partial<ApiRequest> = {}): ApiRequest => ({
  id: 1, serviceId: 's', requestId: 'r', method: 'POST', path: '/v1/orders', pathTemplate: '/v1/orders',
  statusCode: 503, durationMs: 100, isError: true, createdAt: '2026-12-31T00:00:00Z', ...over,
});
const error = { statusCode: 'ERROR' };
const ids = (spans: TraceSpan[]) => spans.map((item) => item.spanId);

test('the failure starts at the innermost error spans, earliest first, even through a span without an error', () => {
  const spans = [
    span('root', [0, 100], error),
    span('retry-2', [50, 90], { ...error, parentSpanId: 'handler' }),
    span('handler', [5, 95], { parentSpanId: 'root' }),
    span('retry-1', [10, 40], { ...error, parentSpanId: 'handler' }),
  ];
  expect(ids(failureOrigins(spans))).toEqual(['retry-1', 'retry-2']);
});

test('a failure only in the root starts there, and no error means no origin', () => {
  expect(ids(failureOrigins([span('root', [0, 100], error), span('db', [1, 5], { parentSpanId: 'root' })]))).toEqual(['root']);
  expect(failureOrigins([span('root', [0, 100])])).toEqual([]);
});

test('spans without a collected parent or with looping parents are kept', () => {
  const orphan = [span('late', [50, 60], { ...error, parentSpanId: 'missing' }), span('root', [0, 100])];
  expect(spanTree(orphan).map(({ span: item, depth }) => [item.spanId, depth])).toEqual([['root', 0], ['late', 0]]);
  expect(ids(failureOrigins(orphan))).toEqual(['late']);
  const loop = [span('a', [0, 10], { ...error, parentSpanId: 'b' }), span('b', [0, 10], { ...error, parentSpanId: 'a' })];
  expect(spanTree(loop)).toHaveLength(2);
  expect(failureOrigins(loop).length).toBeGreaterThan(0);
});

test('the cause is the status message, then the exception, then the request error, without the stack', () => {
  const exception = { name: 'exception', attributes: { 'exception.type': 'TimeoutError', 'exception.message': 'gave up\n    at call (a.js:1)', 'exception.stacktrace': 'long' } };
  const failed = request({ error: 'validation failed' });
  expect(failureCause(span('a', [0, 1], { statusMessage: 'deadline exceeded', events: [exception] }), failed)).toBe('deadline exceeded');
  expect(failureCause(span('a', [0, 1], { events: [exception] }), failed)).toBe('TimeoutError: gave up');
  expect(failureCause(span('a', [0, 1]), failed)).toBe('validation failed');
  // 4xx: 오류 span이 없다.
  expect(failureCause(undefined, failed)).toBe('validation failed');
  expect(failureCause(span('a', [0, 1]), undefined)).toBe('');
});

test('the slowest place is chosen by its own time, without counting overlapping children twice', () => {
  const root = span('root', [0, 100]);
  const parallel = [span('a', [10, 40], { parentSpanId: 'root' }), span('b', [20, 50], { parentSpanId: 'root' })];
  // 자기 시간 60 = 100 - (10~50). 끝난 뒤까지 이어진 자식은 부모 안의 부분만 뺀다.
  expect(slowestSpan([root, ...parallel])).toMatchObject({ span: { spanId: 'root' }, selfMs: 60, hasChildren: true });
  expect(slowestSpan([root, span('db', [5, 150], { parentSpanId: 'root' })])).toMatchObject({ span: { spanId: 'db' }, selfMs: 145, hasChildren: false });
  expect(slowestSpan([root])).toBeUndefined();
});

test('a method-only HTTP call is named by its address without the query or credentials', () => {
  const call = (attributes: Record<string, unknown>, over: Partial<TraceSpan> = {}) => spanLabel(span('c', [0, 1], { name: 'POST', kind: 'CLIENT', attributes, ...over }));
  expect(call({ 'server.address': 'inventory.internal', 'url.full': 'http://user:pass@inventory.internal/v1/reservations?token=x#y' })).toBe('POST inventory.internal/v1/reservations');
  expect(call({ 'http.url': 'http://localhost:3001/?a=1' }, { name: 'HTTP POST' })).toBe('POST localhost:3001');
  expect(call({ 'server.address': 'inventory.internal' })).toBe('POST inventory.internal');
  expect(call({ 'net.peer.name': 'inventory.internal' })).toBe('POST inventory.internal');
  expect(call({ 'url.full': 'http://user:pa/ss@host/x' })).toBe('POST');
  expect(call({ 'server.address': 'me', 'url.path': '/v1/orders' }, { kind: 'SERVER' })).toBe('POST /v1/orders');
  expect(call({ 'server.address': 'db' }, { name: 'SELECT records' })).toBe('SELECT records');
  expect(call({}, { name: '' })).toBe('-');
});

test('the head falls back from the request to the root span to the logs', () => {
  const spans = [span('inner', [10, 20], { parentSpanId: 'root', serviceName: 'inventory' }), span('root', [0, 100], { name: 'orders.process' })];
  const inner = request({ path: '/inner', spanId: 'inner', serviceName: 'inventory', createdAt: '2026-12-30T00:00:00Z' });
  const outer = request({ spanId: 'root' });
  expect(traceHead({ traceId: 't', spans, logs: [], apiRequests: [inner, outer] })).toMatchObject({ title: 'POST /v1/orders', durationMs: 100, serviceName: 'orders-api' });
  expect(traceHead({ traceId: 't', spans, logs: [], apiRequests: [] })).toMatchObject({ title: 'orders.process', durationMs: 100, serviceName: 'orders-api', startedAt: 0 });
  const logs = [{ id: 1, level: 'info', message: 'm', serviceName: 'worker', createdAt: '2026-12-31T00:00:05Z' }, { id: 2, level: 'info', message: 'm', serviceName: 'worker', createdAt: '2026-12-31T00:00:01Z' }] as LogEntry[];
  const head = traceHead({ traceId: 't', spans: [], logs, apiRequests: [] });
  expect(head).toMatchObject({ serviceName: 'worker', startedAt: '2026-12-31T00:00:01Z' });
  expect(head.title).toBeUndefined();
  expect(head.durationMs).toBeUndefined();
});

test('a share is not rounded to zero or to the whole', () => {
  expect(shareLabel(1000, 1032)).toBe('97%');
  expect(shareLabel(1, 1000)).toBe('1% 미만');
  expect(shareLabel(5000, 5018)).toBe('99%');
  expect(shareLabel(300, 300)).toBe('100%');
});
