import { expect, test } from 'vitest';
import type { DatabaseBlock, DatabaseWaiter } from '../../services/api';
import { blockedNow, killCommand } from './databaseBlocks';
import { formatSql, indexHint, queryTrend } from './databaseQueries';
import { peakRow, recentPair, summaryOf, thin, trendRows, type DatabaseHistory } from './databaseTrends';
import { addressError, attentionText, bytesText, connectable, formatRate, formatResponse, isHigh } from './databaseValues';

const MB = 1024 ** 2, MINUTE = 60_000, WEEK = 7 * 86_400_000;
const waiter = (id: string, waitsFor?: string): DatabaseWaiter => ({ id, seconds: 10, waitsFor });
const block = (id: number, blocker: string, waiters: DatabaseWaiter[], rest: Partial<DatabaseBlock> = {}): DatabaseBlock => ({
  id, startedAt: '2027-01-01T00:00:00Z', lastAt: '2027-01-01T00:03:00Z', active: true, blocker: { id: blocker, idle: true }, waiters, waiterCount: waiters.length, seconds: 180 - id, ...rest,
});

test('the index hint is only for a slow lookup that reads far more than it returns', () => {
  const slow = { text: 'SELECT id FROM orders WHERE customer_email = $1 ORDER BY created_at DESC LIMIT $2', avgMs: 780, bytesReadPerCall: 41 * MB, rowsReturnedPerCall: 12 };
  expect(indexHint(slow)).toBe('읽은 양에 비해 반환한 행이 적습니다. customer_email에 인덱스가 있는지 확인하세요.');
  // 행으로 재는 DB는 1,000개 이상이면서 100배 이상이다.
  const rows = { text: slow.text, avgMs: 100, rowsExaminedPerCall: 1000, rowsReturnedPerCall: 10 };
  expect(indexHint(rows)).not.toBeNull();
  expect(indexHint({ ...rows, rowsExaminedPerCall: 999, rowsReturnedPerCall: 0 })).toBeNull();
  expect(indexHint({ ...rows, rowsReturnedPerCall: 11 })).toBeNull();
  for (const change of [{ avgMs: 99 }, { bytesReadPerCall: 8 * MB - 1 }, { rowsReturnedPerCall: 101 }, { rowsReturnedPerCall: undefined }]) expect(indexHint({ ...slow, ...change })).toBeNull();
  for (const text of [
    'UPDATE orders SET total = $1 WHERE customer_email = $2', 'SELECT * FROM orders', 'SELECT count(*) FROM orders WHERE status = $1',
    'SELECT status FROM orders WHERE total > $1 GROUP BY status', 'SELECT DISTINCT status FROM orders WHERE total > $1',
  ]) expect(indexHint({ ...slow, text }), text).toBeNull();
});

test('a MongoDB lookup gets the same hint, but not its updates or a read of everything', () => {
  const slow = { text: '{"find":"products","filter":{"tags":"?"},"$db":"shop"}', avgMs: 318, rowsExaminedPerCall: 96_400, rowsReturnedPerCall: 24 };
  expect(indexHint(slow)).toBe('읽은 양에 비해 반환한 문서가 적습니다. filter의 필드에 인덱스가 있는지 확인하세요.');
  for (const text of ['{"find":"products","filter":{},"$db":"shop"}', '{"update":"products","$db":"shop"}']) expect(indexHint({ ...slow, text }), text).toBeNull();
});

test('the index hint names the column only when there is one', () => {
  const hint = (where: string) => indexHint({ text: `SELECT id FROM orders ${where}`, avgMs: 200, bytesReadPerCall: 20 * MB, rowsReturnedPerCall: 1 });
  expect(hint('WHERE o.customer_email = ? LIMIT ?')).toContain('. customer_email에');
  expect(hint('WHERE `created_at` >= ? AND `created_at` < ?')).toContain('. created_at에');
  for (const where of ['WHERE a = ? AND b = ?', 'WHERE lower(email) = ?', 'JOIN items i ON i.order_id = orders.id WHERE qty > ?', 'WHERE id IN (SELECT order_id FROM items WHERE qty > ?)']) {
    expect(hint(where), where).toContain('. WHERE 조건의 열에');
  }
});

test('a query is broken into lines by clause, not inside brackets or BETWEEN', () => {
  expect(formatSql('SELECT id, total FROM orders WHERE a = $1 ORDER BY id LIMIT $2')).toBe('SELECT id, total\n  FROM orders\n WHERE a = $1\n ORDER BY id\n LIMIT $2');
  expect(formatSql('SELECT 1 FROM t WHERE at BETWEEN ? AND ? AND id IN (SELECT id FROM u WHERE x = ?)')).toBe('SELECT 1\n  FROM t\n WHERE at BETWEEN ? AND ?\n   AND id IN (SELECT id FROM u WHERE x = ?)');
  expect(formatSql('get')).toBe('get');
  expect(formatSql('{"find":"t","filter":{"a":"?"}}')).toBe('{\n  "find": "t",\n  "filter": {\n    "a": "?"\n  }\n}');
  expect(formatSql('{"find":"t","filt…')).toBe('{"find":"t","filt…');
});

test('the edges of a query trend are divided by the time they cover', () => {
  const at = (minute: number) => new Date(minute * MINUTE).toISOString();
  const point = (minute: number, calls: number) => ({ at: at(minute), calls, callsPerSecond: calls / 600, totalMs: calls * 2, avgMs: 2 });
  // 5분부터 33분까지, 10분 구간. 마지막 구간은 3분만 걸쳐 있다.
  const trend = queryTrend([point(0, 300), point(10, 600), point(30, 180)], [5 * MINUTE, 33 * MINUTE], 10 * MINUTE);
  expect(trend.map(({ rate }) => rate)).toEqual([1, 1, 0, 1]);
  // 1분만 걸친 구간은 아직 말할 수 없다.
  expect(queryTrend([point(0, 600)], [0, 11 * MINUTE], 10 * MINUTE)).toHaveLength(1);
});

test('blocked queries are grouped under the session that started it', () => {
  // 1이 2와 3을, 2가 4를 막는다. 9는 따로 막는다.
  const blocks = [block(3, '9', [waiter('10')], { waiterCount: 25, seconds: 5 }), block(1, '1', [waiter('2'), waiter('3'), waiter('4', '2')]), block(4, '7', [waiter('8')], { active: false })];
  const now = blockedNow(blocks);
  expect(now.groups.map(({ block: { blocker }, waiting }) => [blocker.id, waiting.map(({ id, behind }) => `${id}:${behind}`)])).toEqual([['1', ['2:1', '3:0', '4:0']], ['9', ['10:0']]]);
  expect([now.count, now.seconds]).toEqual([28, 179]);
  expect(blockedNow([]).groups).toEqual([]);
  expect([killCommand('postgresql', '5'), killCommand('mysql', '5'), killCommand('oracle', '5,71'), killCommand('redis', '5')])
    .toEqual(['SELECT pg_terminate_backend(5);', 'KILL 5;', "ALTER SYSTEM KILL SESSION '5,71' IMMEDIATE;", undefined]);
});

test('last week is laid on the times of this week, and missing values stay missing', () => {
  const to = WEEK * 3, step = MINUTE;
  const points = Array.from({ length: 30 }, (_, i) => ({ at: '', t: to - (29 - i) * MINUTE, queriesPerSecond: 100, responseMs: i < 20 ? 2 : 6, connections: i === 5 ? undefined : 10 }));
  const lastWeek = points.slice(10).map((point) => ({ ...point, t: point.t - WEEK + 30_000, responseMs: 2 }));
  const history: DatabaseHistory = { range: '30m', window: [to - 30 * MINUTE, to], step, points, lastWeek, blocks: [] };
  const { rows, lastWeek: has } = trendRows(history, 'responseMs');
  expect(has).toBe(true);
  expect([rows[0].w, rows[15].w]).toEqual([undefined, 2]);
  const { recent, baseline } = recentPair(history, 'responseMs');
  expect([recent, baseline, isHigh(recent, baseline)]).toEqual([6, 2, true]);
  expect([isHigh(3.9, 2), isHigh(4, undefined), isHigh(1, 0)]).toEqual([false, false, false]);
  expect(peakRow(rows)?.v).toBe(6);
  expect(peakRow(trendRows(history, 'connections').rows)).toBeUndefined();
  expect(summaryOf(points, 'sizeBytes')).toBeNull();
  // 쿼리가 많은 때의 응답 시간이 더 무겁다.
  expect(summaryOf([{ at: '', t: 0, queriesPerSecond: 9, responseMs: 1 }, { at: '', t: 1, queriesPerSecond: 1, responseMs: 11 }], 'responseMs')).toMatchObject({ avg: 2, max: 11 });
});

test('small values do not read as zero', () => {
  expect([0, 0.0004, 0.008, 0.0184, 0.42, 4.24, 780.4, 3420].map(formatResponse)).toEqual(['0', '<0.001', '0.008', '0.018', '0.4', '4.2', '780', '3,420']);
  expect([0, 0.004, 0.02, 0.7, 64, 1240.4].map(formatRate)).toEqual(['0', '<0.01', '0.02', '0.7', '64.0', '1,240']);
  expect([512, 41.2 * MB, 1023.96 * MB].map(bytesText)).toEqual(['512\u00a0B', '41.2\u00a0MB', '1.0\u00a0GB']);
  expect(attentionText({ reason: 'connections', value: 85, limit: 100 })).toBe('접속 수 85개(한도 100개)');
  expect(attentionText({ reason: 'blocked', value: 186, count: 2 })).toBe('막힌 쿼리 2개, 3분째');
  expect(attentionText({ reason: 'unreachable', problem: 'stopped' })).toBe('DB에 연결할 수 없음: 컨테이너가 중지됨');
  expect(attentionText({ reason: 'unreachable', problem: 'other' })).toBe('DB에 연결할 수 없음');
});

test('a chart keeps the lowest and the highest point of each step, in order', () => {
  const points = [3, 9, 1, 5, undefined, 4].map((connections, i) => ({ at: '', t: i * MINUTE, connections }));
  expect(thin(points, 'connections', 4 * MINUTE).map(({ t, connections }) => [t / MINUTE, connections])).toEqual([[1, 9], [2, 1], [5, 4]]);
  expect(thin(points, 'responseMs', 4 * MINUTE)).toEqual([]);
});

test('an address is a host and a port only, so a password never leaves the browser', () => {
  for (const ok of ['10.0.0.5:5432', 'db.example.com', '[fd00::5]:6379', ' db.example.com ']) expect(addressError(ok)).toBeUndefined();
  for (const bad of ['', '  ', 'postgres://db.example.com', 'app:secret@db.example.com', 'db.example.com?password=x', "db'; id", 'db name']) expect(addressError(bad)).toBeTruthy();
});

test('only a DB with a connect command is offered', () => {
  const found = [{ kind: 'redis', name: 'Redis' }, { kind: 'sqlserver', name: 'SQL Server' }, { kind: 'mongodb', name: 'shop/log', container: 'shop:log' }] as const;
  expect(connectable([...found, { kind: 'cassandra' as never, name: 'Cassandra' }]).map(({ name }) => name)).toEqual(['Redis', 'SQL Server', 'shop/log']);
});
