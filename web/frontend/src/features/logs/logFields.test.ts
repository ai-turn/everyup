import { expect, it } from 'vitest';
import type { LinkedRequest, LogEntry } from '../../services/api';
import { compareLogs, logFields, rowRequest } from './logFields';

const linked: LinkedRequest = { id: 1, method: 'GET', path: '/checkout/cart/4201', pathTemplate: '/checkout/cart/:id', statusCode: 503, isError: true };
let id = 0;
const log = (attributes?: Record<string, unknown>, extra: Partial<LogEntry> = {}): LogEntry => ({
  id: ++id, serviceId: 'checkout', level: 'error', message: 'timed out', createdAt: `2026-12-31T12:00:00.${100 + id}Z`,
  ...(attributes && { metadata: { attributes } }), ...extra,
});
const values = (entry: LogEntry) => logFields(entry).map(({ key, value, filter }) => [key, value, filter?.key]);

it('shows the linked request when the log has no attributes, and none of it filters', () => {
  const entry = log(undefined, { linkedRequest: linked, traceId: 't1' });
  expect(values(entry)).toEqual([['endpoint', 'GET /checkout/cart/:id', undefined], ['path', '/checkout/cart/4201', undefined], ['status', '503', undefined]]);
  expect(rowRequest([entry])).toEqual({ endpoint: 'GET /checkout/cart/:id', endpointCount: 1, status: '503', traceId: 't1' });
  // 옛 요청에는 pathTemplate이 비어 있다.
  expect(values(log(undefined, { linkedRequest: { ...linked, pathTemplate: '' } }))[0][1]).toBe('GET /checkout/cart/4201');
});

it('reads the request from attributes, old names included, in the fixed order', () => {
  expect(values(log({
    'retry.count': 2, 'http.status_code': 504, 'server.port': 8080, 'server.address': 'auth.internal', 'http.route': '/login', 'exception.type': 'ReadTimeout', 'service.name': 'checkout', 'log.source': 'docker',
  }))).toEqual([
    ['endpoint', '/login', 'http.route'], ['status', '504', 'http.status_code'], ['server', 'auth.internal:8080', 'server.address'], ['errorType', 'ReadTimeout', 'exception.type'], ['retry.count', '2', 'retry.count'],
  ]);
  expect(values(log({ 'server.address': 'auth.internal:8080', 'server.port': 8080 }))).toEqual([['server', 'auth.internal:8080', 'server.address']]);
  expect(rowRequest([log({ 'url.path': '/health' })])).toMatchObject({ endpoint: '/health', status: undefined });
});

it('keeps an attribute that disagrees with the linked request under its own name', () => {
  expect(values(log({ 'http.request.method': 'GET', 'http.route': '/checkout/cart/:id', 'http.response.status_code': 502, 'url.path': '/token' }, { linkedRequest: linked }))).toEqual([
    ['endpoint', 'GET /checkout/cart/:id', 'http.route'], ['path', '/checkout/cart/4201', undefined], ['status', '503', undefined],
    ['http.response.status_code', '502', 'http.response.status_code'], ['url.path', '/token', 'url.path'],
  ]);
});

it('has nothing to show for a log without values, and keeps app-wide ones for the raw JSON', () => {
  expect(logFields(log())).toEqual([]);
  expect(compareLogs([log()])).toMatchObject({ shared: [], blocks: [], hasTable: false, raw: undefined });
  const wide = compareLogs([log({ 'service.name': 'checkout', 'everyup.target.key': 'k', empty: '', nested: { a: 1 } })]);
  expect(wide).toMatchObject({ shared: [], hasTable: false });
  expect(wide.raw).toBeDefined();
  expect(rowRequest([log({ 'server.address': 'db' })])).toEqual({ endpoint: undefined, endpointCount: 0, status: undefined, traceId: undefined });
});

it('puts multi-line values in blocks and drops what the message already says', () => {
  const stack = 'Traceback\n  File "a.py"';
  const { shared, blocks } = compareLogs([log({ 'exception.stacktrace': stack, 'exception.message': 'timed out', query: 'SELECT 1\nFROM a' })]);
  expect(shared).toEqual([]);
  expect(blocks.map(({ field, at }) => [field.key, at])).toEqual([['exception.stacktrace', undefined], ['query', undefined]]);
  expect(logFields(log({ 'exception.message': 'connection reset' }))[0]).toMatchObject({ key: 'errorMessage', value: 'connection reset' });
  expect(logFields(log({ 'exception.stacktrace': stack }, { message: `failed\n${stack}` }))).toEqual([]);
  // 로그마다 다른 스택 트레이스는 표에 들어가지 않고, 어느 로그의 것인지 함께 온다.
  const first = log({ 'exception.stacktrace': stack });
  expect(compareLogs([first, log({ 'exception.stacktrace': `${stack}\n  b` })])).toMatchObject({ hasTable: false, blocks: [{ at: first.createdAt }] });
});

it('counts a number and the same text as one value and splits the rest into columns', () => {
  const group = [
    log({ 'http.status_code': 503, 'server.address': 'auth' }, { linkedRequest: linked, traceId: 't1' }),
    log({ 'http.status_code': '503', 'server.address': 'auth', 'http.route': '/login' }),
  ];
  const { shared, columns, manyTraces, raw } = compareLogs(group);
  expect(shared).toEqual([
    { key: 'status', value: '503', filter: { key: 'http.status_code', value: '503' } }, { key: 'server', value: 'auth', filter: { key: 'server.address', value: 'auth' } },
  ]);
  expect(columns).toEqual(['request']);
  expect(manyTraces).toBe(false);
  expect(raw).toEqual(group.map(({ createdAt, metadata }) => ({ time: createdAt, ...metadata })));
  expect(rowRequest(group)).toEqual({ endpoint: undefined, endpointCount: 2, status: '503', traceId: 't1' });
});

it('merges differing endpoints into one request column, and keeps the endpoint above when only the path differs', () => {
  const sessions: LinkedRequest = { ...linked, method: 'POST', path: '/checkout/sessions', pathTemplate: '/checkout/sessions' };
  const mixed = compareLogs([
    log({ 'url.path': '/checkout/cart/4201' }, { linkedRequest: linked }), log(undefined, { linkedRequest: sessions }), log({ 'http.request.method': 'GET', 'http.route': '/login' }),
  ]);
  expect(mixed.columns[0]).toBe('request');
  expect(mixed.columns).not.toContain('path');
  expect(mixed.rows.map(row => row.fields.get('request'))).toEqual([
    { key: 'request', value: 'GET /checkout/cart/4201', filter: { key: 'url.path', value: '/checkout/cart/4201' } },
    { key: 'request', value: 'POST /checkout/sessions', filter: undefined },
    { key: 'request', value: 'GET /login', filter: { key: 'http.route', value: '/login' } },
  ]);
  const same = compareLogs([log(undefined, { linkedRequest: linked }), log(undefined, { linkedRequest: { ...linked, path: '/checkout/cart/7' } })]);
  expect(same.shared.map(field => field.key)).toEqual(['endpoint', 'status']);
  expect(same.columns).toEqual(['path']);
});

it('shows one copy of an identical repeat, a table when only the traces differ, and at most four columns', () => {
  const same = compareLogs([log({ a: 1 }), log({ a: 1 }, { traceId: 't1' })]);
  expect(same).toMatchObject({ hasTable: false, raw: { attributes: { a: 1 } }, shared: [{ key: 'a' }] });
  expect(compareLogs([log({ a: 1 }, { traceId: 't1' }), log({ a: 1 }, { traceId: 't2' })])).toMatchObject({ hasTable: true, columns: [], manyTraces: true });
  const many = compareLogs([1, 2].map(n => log({ a: n, b: n, c: n, d: n, e: n, f: n, 'http.route': `/${n}` })));
  expect(many.columns).toEqual(['request', 'a', 'b', 'c']);
  expect(many.raw).toHaveLength(2);
});
