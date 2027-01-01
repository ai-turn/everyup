import { expect, test } from 'vitest';
import { databasesMock } from './databases';
import type { DatabaseBlock, DatabaseQueries, DatabaseStatus, DatabaseTrends } from '../services/api';
import { indexHint } from '../features/databases/databaseQueries';

const get = <T,>(path: string, story = true) => databasesMock(path, story, false) as T;
const PG = '/databases/db_mock_orders';

test('the new slow query explains every change of the demo database', () => {
  const db = get<DatabaseStatus[]>('/databases').find(({ kind }) => kind === 'postgresql')!;
  const { points } = get<DatabaseTrends>(`${PG}/trends?range=6h`);
  const { queries, total } = get<DatabaseQueries>(`${PG}/queries?range=6h&sort=time&limit=8`);
  expect([queries.length, total]).toEqual([8, 214]);
  const [slow] = queries;
  expect(slow.text).toContain('customer_email');
  expect(slow.sharePercent).toBeGreaterThan(30);
  expect(indexHint(slow)).toContain('customer_email');
  // 처음 실행된 뒤에야 응답 시간과 디스크 읽기가 오른다.
  const before = points.filter(({ at }) => at < slow.firstSeenAt!).map((point) => point.responseMs!);
  expect(Math.max(...before.slice(-10))).toBeLessThan(6);
  expect(db.now!.responseMs).toBeGreaterThan(15);
  expect(db.now!.diskReadBytesPerSecond! / points[0].diskReadBytesPerSecond!).toBeGreaterThan(5);
  // 초당 쿼리는 목록의 합과 같다.
  const all = get<DatabaseQueries>(`${PG}/queries?range=1h&limit=500`).queries.reduce((sum, query) => sum + query.callsPerSecond, 0);
  const line = get<DatabaseTrends>(`${PG}/trends?range=1h`).points;
  const mean = line.reduce((sum, point) => sum + point.queriesPerSecond!, 0) / line.length;
  expect(Math.abs(all / mean - 1)).toBeLessThan(0.05);
  expect(get<DatabaseBlock[]>(`${PG}/blocks?range=6h`).map(({ active }) => active)).toEqual([true, false]);
});

test('without the story the same database has no problem', () => {
  expect(get<DatabaseStatus[]>('/databases', false).flatMap(({ attention }) => attention)).toEqual([]);
  expect(get(`${PG}/blocks?range=7d`, false)).toEqual([]);
  expect(get<DatabaseQueries>(`${PG}/queries?range=6h&limit=200`, false).queries.some((query) => indexHint(query) || query.firstSeenAt)).toBe(false);
  expect(Math.max(...get<DatabaseTrends>(`${PG}/trends?range=6h`, false).points.map((point) => point.responseMs!))).toBeLessThan(6);
});

test('a time older than the minute records has hourly averages with their peaks', () => {
  const { stepSeconds, points } = get<DatabaseTrends>(`${PG}/trends?range=30d`);
  expect(stepSeconds).toBeGreaterThanOrEqual(3600);
  expect(points.every((point) => point.max!.responseMs! >= point.responseMs! && point.diskReadBytesPerSecond === undefined)).toBe(true);
});

test('a DB added in the demo waits for its value, can be renamed and is gone after removal', () => {
  const call = <T,>(path: string, method = 'GET', body?: object) => databasesMock(path, true, false, method, body && JSON.stringify(body)) as T;
  const serverId = 'server_mock_edge_host_01', found = `/databases/found?serverId=${serverId}`;
  expect(call<unknown[]>(found)).toHaveLength(1);
  const { id } = call<DatabaseStatus>('/databases', 'POST', { serverId, kind: 'redis' });
  expect(call<unknown[]>(found)).toHaveLength(0);
  call(`/databases/${id}`, 'PUT', { name: 'cache' });
  expect(call<DatabaseStatus>(`/databases/${id}`)).toMatchObject({ name: 'cache', status: 'waiting', serverId });
  call(`/databases/${id}`, 'DELETE');
  expect(call<DatabaseStatus[]>('/databases').some((db) => db.id === id)).toBe(false);
});

test('queries and blocks end at the retention period, however long the range is', () => {
  const { queries } = get<DatabaseQueries>(`${PG}/queries?range=365d&limit=8`);
  expect(Date.now() - Date.parse(queries[0].trend[0].at)).toBeLessThan(15 * 86_400_000);
  // 초당 실행은 기록이 있는 동안으로 나눈다.
  expect(queries[0].callsPerSecond).toBeGreaterThan(50);
  const old = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  expect(get<DatabaseQueries>(`${PG}/queries?from=${old(40)}&to=${old(30)}`).total).toBe(0);
});
