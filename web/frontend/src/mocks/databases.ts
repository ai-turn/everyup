import type { Database, DatabaseBlock, DatabaseKind, DatabasePoint, DatabaseQueries, DatabaseQuery, DatabaseStatus, DatabaseTrends, DatabaseValues, FoundDatabase } from '../services/api';
import { KIND_NAME } from '../features/databases/databaseValues';
import { stepOf } from '../components/common/timeRange';
import { daily, DAY, hash, HOUR, noise, queryWindow, sampleTimes, spike, summarize, within } from './demoSignal';

// 데모의 DB 셋(db-primary-01의 orders-db, session-cache, catalog-db). 초당 쿼리, 응답 시간, 디스크 읽기를 쿼리마다의 실행 수와 시간에서
// 계산하므로 `새 쿼리 하나가 나타나 모두 느려졌다`는 이야기가 그래프, 쿼리 목록, 그 밖의 지표에서 같은 시각에 같은 크기로 보인다.

const MINUTE = 60_000, MB = 1024 ** 2, GB = 1024 ** 3;
const loadedAt = Date.now();
/** 데모 설정의 API 요청 보존 기간(14일). */
const KEPT = 14 * DAY;
/** 인덱스 없는 새 쿼리가 나타난 때. */
const SLOW_AT = Math.floor((loadedAt - 27 * MINUTE) / MINUTE) * MINUTE;
export const BLOCK_AT = loadedAt - 186_000;
const PAST_BLOCK = [loadedAt - 161 * MINUTE, loadedAt - 158 * MINUTE] as const;
const STARTED_AT = loadedAt - 32.3 * DAY;

const iso = (t: number) => new Date(t).toISOString();
/** `at`부터 `ms`쯤 걸려 0에서 1로 오른다. 그 앞은 정확히 0이다. */
const ramp = (t: number, at: number, ms: number) => t < at ? 0 : 1 - Math.exp(-(((t - at) / ms) ** 2));
/** 그 DB가 받는 일의 양(평소 1). 낮에 많고 밤에 적다. */
const load = (t: number, seed: number) => 1 + 0.24 * daily(t) + 0.07 * noise(t, seed) + 0.05 * spike(t, seed);

interface DemoQuery {
  id: number; text: string; database?: string; returned?: number; examined?: number; bytes?: number; firstSeenAt?: number;
  rate: (t: number) => number; avg: (t: number) => number;
}
const steady = (id: number, text: string, rate: number, avg: number, seed: number, rest: Partial<DemoQuery> = {}): DemoQuery => ({
  id, text, rate: (t) => rate * load(t, seed) * (1 + 0.05 * noise(t, id)), avg: (t) => avg * (1 + 0.12 * noise(t, id + 50)), ...rest,
});

const SHOP = { database: 'shop' };
const TABLES = ['orders', 'order_items', 'products', 'customers', 'carts', 'cart_items', 'coupons', 'payments', 'refunds', 'shipments', 'addresses', 'reviews', 'categories', 'brands', 'stock_moves', 'suppliers', 'invoices', 'sessions', 'wishlists', 'events', 'notifications', 'promotions', 'returns', 'price_history', 'tax_rates', 'warehouses'];
const SHAPES: ((table: string) => string)[] = [
  (table) => `SELECT * FROM ${table} WHERE id = $1`,
  (table) => `SELECT id, updated_at FROM ${table} WHERE updated_at > $1 ORDER BY updated_at LIMIT $2`,
  (table) => `UPDATE ${table} SET updated_at = now() WHERE id = $1`,
  (table) => `SELECT count(*) FROM ${table} WHERE created_at >= $1`,
  (table) => `INSERT INTO ${table} (id, created_at) VALUES ($1, now())`,
  (table) => `DELETE FROM ${table} WHERE id = $1`,
  (table) => `SELECT id FROM ${table} WHERE id = ANY($1)`,
  (table) => `SELECT max(updated_at) FROM ${table}`,
];
/** 드물게 실행되는 나머지 쿼리. 많은 DB의 목록이 어떻게 보이는지를 위한 것이다. */
const SMALL = TABLES.flatMap((table, row) => SHAPES.map((shape, column) => ({ text: shape(table), weight: 1 / (4 + ((row * 7 + column * 31) % 206)) }))).slice(0, 206);
const SMALL_WEIGHT = SMALL.reduce((sum, { weight }) => sum + weight, 0);

const PG_SEED = 3;
const SLOW_QUERY: DemoQuery = {
  ...SHOP, id: 812, text: 'SELECT id, status, total FROM orders WHERE customer_email = $1 ORDER BY created_at DESC LIMIT $2', returned: 12, bytes: 41.2 * MB, firstSeenAt: SLOW_AT,
  rate: (t) => 9.1 * ramp(t, SLOW_AT, 4 * MINUTE) * (1 + 0.05 * noise(t, 5)), avg: (t) => 780 * (1 + 0.04 * noise(t, 6)),
};
const PG_QUERIES: DemoQuery[] = [
  steady(101, 'SELECT id, name, price, stock FROM products WHERE category_id = $1 AND active ORDER BY rank LIMIT $2', 64, 4.2, PG_SEED, { ...SHOP, returned: 24, bytes: 0.9 * MB }),
  steady(102, 'UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1', 18, 6.1, PG_SEED, { ...SHOP, returned: 0, bytes: 0.1 * MB }),
  steady(103, 'SELECT * FROM carts WHERE session_id = $1', 142, 0.6, PG_SEED, { ...SHOP, returned: 1, bytes: 32 * 1024 }),
  steady(104, 'INSERT INTO order_items (order_id, product_id, qty, price) VALUES ($1, $2, $3, $4)', 22, 2.4, PG_SEED, { ...SHOP, returned: 0, bytes: 40 * 1024 }),
  // 정각마다 몇 분 동안 실행되는 매출 집계.
  { ...SHOP, id: 105, text: 'SELECT date_trunc($1, created_at) AS day, sum(total) FROM orders GROUP BY 1 ORDER BY 1', returned: 30, bytes: 310 * MB,
    rate: (t) => t % HOUR < 6 * MINUTE ? 0.1 : 0, avg: (t) => 3420 * (1 + 0.05 * noise(t, 155)) },
  steady(106, 'UPDATE sessions SET last_seen_at = now() WHERE id = $1', 48, 0.5, PG_SEED, { ...SHOP, returned: 0, bytes: 16 * 1024 }),
  steady(107, 'SELECT id, email, name FROM customers WHERE id = $1', 17, 0.4, PG_SEED, { ...SHOP, returned: 1, bytes: 24 * 1024 }),
  ...SMALL.map(({ text, weight }, i): DemoQuery => ({
    ...SHOP, id: 200 + i, text, returned: i % 3, bytes: 24 * 1024,
    rate: (t) => 100 * weight / SMALL_WEIGHT * load(t, PG_SEED), avg: () => 0.3 + 1.1 * hash(i, 9),
  })),
];
const REDIS_SEED = 17;
const REDIS_QUERIES: DemoQuery[] = ([
  ['keys', 0.2, 38.4], ['get', 842, 0.008], ['hgetall', 146, 0.031], ['set', 188, 0.011], ['expire', 52, 0.006], ['zrevrange', 3.1, 0.42], ['del', 4.6, 0.009], ['hset', 2.2, 0.014],
  ['ping', 1.3, 0.002], ['info', 0.03, 0.9], ['exists', 0.9, 0.004], ['ttl', 0.4, 0.003], ['incr', 0.6, 0.005],
] as const).map(([text, rate, avg], i) => steady(1 + i, text, rate, avg, REDIS_SEED));

const MONGO_SEED = 29;
/** MongoDB의 목록은 100ms보다 오래 걸린 쿼리뿐이다. 초당 쿼리와 응답 시간은 모든 쿼리의 값이라 따로 만든다. */
const MONGO_QUERIES: DemoQuery[] = ([
  ['{"find":"products","filter":{"tags":"?","active":"?"},"sort":{"score":"?"},"limit":"?","$db":"catalog"}', 0.042, 318, 96_400, 24],
  ['{"aggregate":"reviews","pipeline":[{"$match":{"createdAt":{"$gte":"?"}}},{"$group":{"_id":"$productId","avg":{"$avg":"$rating"}}}],"cursor":{},"$db":"catalog"}', 0.008, 1240, 412_000, 101],
  ['{"find":"products","filter":{"$text":{"$search":"?"}},"limit":"?","$db":"catalog"}', 0.031, 164, 2_140, 20],
  ['{"update":"products","updates":[{"q":{"supplierId":"?"},"u":{"$set":{"price":"?"}},"multi":"?"}],"$db":"catalog"}', 0.002, 540, 8_200, 0],
] as const).map(([text, rate, avg, examined, returned], i) => steady(1 + i, text, rate, avg, MONGO_SEED, { database: 'catalog', examined, returned }));

interface DemoDatabase { id: string; kind: DatabaseKind; name: string; version: string; missing: DatabaseStatus['missing']; queries: (story: boolean) => DemoQuery[]; rest: (t: number, story: boolean, sums: Sums) => Partial<DatabaseValues> }
interface Sums { rate: number; ms: number; read: number }

/** 막힌 동안 기다린 UPDATE는 풀릴 때 한꺼번에 느린 쿼리로 세어진다. */
const waited = (t: number) => t >= PAST_BLOCK[0] && t <= PAST_BLOCK[1] + 2 * MINUTE ? 11 : 0;
const pgQueries = (story: boolean) => story
  ? [SLOW_QUERY, ...PG_QUERIES.map((query) => query.id === 102 ? { ...query, avg: (t: number) => query.avg(t) * (1 + waited(t)) } : query)]
  : PG_QUERIES;

/** 막힌 쿼리가 있는 DB. 그 알림(mockRouter)이 같은 DB를 가리킨다. */
export const ORDERS_DB = { id: 'db_mock_orders', name: 'orders-db', serverId: 'server_mock_db_primary_01' };
const DATABASES: DemoDatabase[] = [
  {
    id: ORDERS_DB.id, kind: 'postgresql', name: ORDERS_DB.name, version: '16.11', queries: pgQueries, missing: [],
    rest: (t, story, { read }) => {
      const up = story ? ramp(t, SLOW_AT, 5 * MINUTE) : 0;
      // 새 쿼리가 읽는 표는 메모리에 다 들어가지 않는다: 읽은 양의 일부를 디스크에서 읽는다.
      const slow = story ? SLOW_QUERY.rate(t) * SLOW_QUERY.bytes! : 0;
      const disk = (read - slow) * 0.006 + slow * 0.056;
      const blocked = story && ((t >= BLOCK_AT && 2) || (t >= PAST_BLOCK[0] && t <= PAST_BLOCK[1] && 3)) || 0;
      return {
        connections: Math.round(39 + 5 * daily(t) + 3 * noise(t, 41) + 28 * up), activeConnections: Math.round(3 + noise(t, 43) + 8 * up), maxConnections: 100,
        cacheHitPercent: 100 * (1 - disk / read), diskReadBytesPerSecond: disk, sizeBytes: 48.2 * GB * Math.exp(-0.0294 * (loadedAt - t) / (7 * DAY)), deadlocks: 0,
        replicas: 1, replicationLagSeconds: 0.4 + 0.2 * noise(t, 81) + 1.2 * spike(t, 83),
        blockedSessions: blocked, longestTransactionSeconds: blocked === 2 ? (t - BLOCK_AT) / 1000 + 66 : 1 + noise(t, 47),
      };
    },
  },
  {
    id: 'db_mock_sessions', kind: 'redis', name: 'session-cache', version: '8.0', queries: () => REDIS_QUERIES,
    missing: [{ value: 'replicationLagSeconds', reason: 'noReplication' }],
    rest: (t) => ({
      connections: Math.round(37 + 3 * noise(t, 31)), waitingClients: 0, cacheHitPercent: 97.4 + 0.6 * noise(t, 43), memoryBytes: GB * (1.2 + 0.03 * noise(t, 45)), memoryLimitBytes: 2 * GB,
      keys: Math.round(1_240_000 * (1 + 0.016 * noise(t, 47))), expiredKeysPerSecond: 41 * load(t, REDIS_SEED), evictedKeys: 0, replicas: 0,
    }),
  },
  {
    id: 'db_mock_catalog', kind: 'mongodb', name: 'catalog-db', version: '8.0.4', queries: () => MONGO_QUERIES,
    missing: [{ value: 'replicationLagSeconds', reason: 'noReplication' }, { value: 'blocks', reason: 'notProvided' }],
    rest: (t) => ({
      queriesPerSecond: 86 * load(t, MONGO_SEED), responseMs: 1.9 * (1 + 0.1 * noise(t, 61)),
      connections: Math.round(24 + 3 * noise(t, 63)), activeConnections: Math.round(2 + noise(t, 65)), maxConnections: 51_200,
      cacheHitPercent: 98.9 + 0.4 * noise(t, 67), diskReadBytesPerSecond: 1.4 * MB * load(t, 69), memoryBytes: GB * (1.9 + 0.04 * noise(t, 71)), sizeBytes: 12.6 * GB * Math.exp(-0.008 * (loadedAt - t) / (7 * DAY)),
    }),
  },
];

const valuesAt = (db: DemoDatabase, queries: DemoQuery[], story: boolean, t: number): DatabaseValues => {
  const sums = queries.reduce<Sums>((sum, query) => {
    const rate = query.rate(t);
    return rate === 0 ? sum : { rate: sum.rate + rate, ms: sum.ms + rate * query.avg(t), read: sum.read + rate * (query.bytes ?? 0) };
  }, { rate: 0, ms: 0, read: 0 });
  return { at: iso(t), queriesPerSecond: sums.rate, responseMs: sums.ms / sums.rate, ...db.rest(t, story, sums) };
};

// 데모에서 바꾼 것은 이 창 안에서만 남는다. 추가한 DB에는 값을 보내는 서버가 없어 계속 첫 값을 기다린다.
const added: DatabaseStatus[] = [], removed = new Set<string>(), renamed = new Map<string, string>();
/** 서버에서 찾았고 아직 추가하지 않은 DB(mocks/versions.ts의 프로그램과 같다). */
const FOUND: Record<string, FoundDatabase[]> = {
  server_mock_edge_host_01: [{ kind: 'redis', name: 'Redis', version: '7.0.15' }],
  server_mock_batch_host_01: [{ kind: 'sqlserver', name: 'SQL Server', version: '16.0.4215.2' }],
  agent_demo_03: [{ kind: 'redis', name: 'redis', version: '7.4.7', container: 'redis' }],
};
const osOf = (serverId: string) => serverId === 'server_mock_batch_host_01' ? 'windows' : 'linux';

function write(id: string | undefined, method: string, body: unknown): Database | null {
  const input = JSON.parse(typeof body === 'string' ? body : '{}') as Partial<Database>;
  const now = iso(Date.now());
  if (!id) {
    const kind = input.kind ?? 'postgresql', serverId = input.serverId ?? '';
    const same = added.filter((db) => db.serverId === serverId && db.kind === kind).length;
    const db: DatabaseStatus = { id: `db_mock_added_${added.length + 1}`, serverId, kind, name: same ? `${KIND_NAME[kind]} ${same + 1}` : KIND_NAME[kind], ...(input.address && { address: input.address }), ...(input.container && { container: input.container }),
      os: osOf(serverId), status: 'waiting', createdAt: now, updatedAt: now, missing: [], attention: [] };
    added.push(db);
    return db;
  }
  if (method === 'DELETE') { removed.add(id); return null; }
  renamed.set(id, input.name ?? '');
  return { id, serverId: '', kind: 'postgresql', name: input.name ?? '', createdAt: now, updatedAt: now };
}

function statusOf(db: DemoDatabase, story: boolean): DatabaseStatus {
  const now = Date.now(), at = now - 12_000;
  const values: DatabaseValues = { ...valuesAt(db, db.queries(story), story, at), uptimeSeconds: Math.round((now - STARTED_AT) / 1000) };
  delete values.deadlocks;
  delete values.evictedKeys;
  const weekAgo = now - 7 * DAY;
  return {
    id: db.id, serverId: ORDERS_DB.serverId, os: 'linux', kind: db.kind, name: renamed.get(db.id) ?? db.name, version: db.version, status: 'collecting', lastSeenAt: iso(at), createdAt: iso(loadedAt - 40 * DAY), updatedAt: iso(loadedAt - 40 * DAY),
    now: values, missing: db.missing,
    ...(values.sizeBytes !== undefined && { sizeGrowth: { bytes: values.sizeBytes - db.rest(weekAgo, story, { rate: 1, ms: 1, read: 1 }).sizeBytes!, since: iso(weekAgo) } }),
    attention: story && db.kind === 'postgresql' ? [{ reason: 'blocked', value: Math.round((now - BLOCK_AT) / 1000), limit: 30, count: 2, since: iso(BLOCK_AT) }] : [],
  };
}

function trendsOf(db: DemoDatabase, story: boolean, [from, to]: [number, number]): DatabaseTrends {
  const queries = db.queries(story);
  const { step, times } = sampleTimes(from, to);
  // 14일보다 오래된 시작은 시간 단위 기록의 평균과 최댓값이다(백엔드와 같다).
  if (from >= Date.now() - 14 * DAY - HOUR) return { stepSeconds: step / 1000, points: times.map((t) => valuesAt(db, queries, story, t)) };
  const hour = Math.max(step, HOUR);
  const points: DatabasePoint[] = [];
  for (let t = Math.ceil(from / hour) * hour; t < to; t += hour) {
    const samples = within(t, hour, to).filter((_, i) => i % 6 === 0).map((at) => valuesAt(db, queries, story, at));
    const point: DatabasePoint = { at: iso(t), max: {} };
    for (const key of ['queriesPerSecond', 'responseMs', 'connections', 'sizeBytes'] as const) {
      const known = samples.flatMap((sample) => sample[key] ?? []);
      if (known.length) ({ avg: point[key], max: point.max![key] } = summarize(known));
    }
    points.push(point);
  }
  return { stepSeconds: hour / 1000, points };
}

function queriesOf(db: DemoDatabase, story: boolean, [from, to]: [number, number], sort: string | null, limit: number, only?: number): DatabaseQueries {
  const step = Math.max(stepOf([from, to]), to - from > DAY ? HOUR / 2 : MINUTE);
  const slots: [start: number, samples: number[], seconds: number][] = [];
  for (let t = Math.floor(from / step) * step; t < to; t += step) {
    const [start, end] = [Math.max(t, from), Math.min(t + step, to)];
    slots.push([t, Array.from({ length: 5 }, (_, i) => start + (end - start) * (i + 0.5) / 5), (end - start) / 1000]);
  }
  const rows = db.queries(story).map((query): DatabaseQuery => {
    const trend = slots.flatMap(([t, samples, seconds]) => {
      const rates = samples.map(query.rate);
      const calls = Math.round(summarize(rates).avg * seconds);
      if (calls === 0) return [];
      const avgMs = samples.reduce((sum, at, i) => sum + rates[i] * query.avg(at), 0) / rates.reduce((sum, rate) => sum + rate, 0);
      return [{ at: iso(t), calls, callsPerSecond: calls / (step / 1000), totalMs: calls * avgMs, avgMs }];
    });
    const calls = trend.reduce((sum, point) => sum + point.calls, 0);
    const totalMs = trend.reduce((sum, point) => sum + point.totalMs, 0);
    return {
      id: query.id, database: query.database, text: query.text, calls, callsPerSecond: calls / ((to - from) / 1000), totalMs, avgMs: totalMs / Math.max(1, calls), sharePercent: 0, trend,
      rowsExaminedPerCall: query.examined, rowsReturnedPerCall: query.returned, bytesReadPerCall: query.bytes, firstSeenAt: query.firstSeenAt ? iso(query.firstSeenAt) : undefined,
    };
  }).filter((row) => row.calls > 0);
  const all = rows.reduce((sum, row) => sum + row.totalMs, 0);
  for (const row of rows) row.sharePercent = 100 * row.totalMs / all;
  const by = sort === 'avg' ? 'avgMs' : sort === 'calls' ? 'calls' : 'totalMs';
  return {
    stepSeconds: step / 1000, total: rows.length,
    queries: rows.filter((row) => only === undefined || row.id === only).sort((a, b) => b[by] - a[by]).slice(0, limit),
  };
}

const STOCK = 'UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1';
const waiter = (id: string, query: string, seconds: number) => ({ id, user: 'orders-api', client: '10.0.2.11', app: 'orders-api', database: 'shop', query, seconds });
function blocksOf([from, to]: [number, number]): DatabaseBlock[] {
  const now = Date.now(), seconds = Math.round((now - BLOCK_AT) / 1000);
  const price = 'UPDATE products SET price = $1 WHERE id = $2';
  const blocks: DatabaseBlock[] = [
    { id: 31, startedAt: iso(BLOCK_AT), lastAt: iso(now), active: true, blocker: { id: '30812', user: 'admin', client: '10.0.2.5', database: 'shop', query: price, idle: true, transactionSeconds: seconds + 66 },
      waiters: [waiter('30840', STOCK, seconds), waiter('30857', 'SELECT id, price FROM products WHERE id = $1 FOR UPDATE', Math.max(1, seconds - 145))], waiterCount: 2, seconds, table: 'products' },
    { id: 27, startedAt: iso(PAST_BLOCK[0]), lastAt: iso(PAST_BLOCK[1]), active: false, blocker: { id: '30127', user: 'admin', client: '10.0.2.5', database: 'shop', query: price, idle: true, transactionSeconds: 204 },
      waiters: [waiter('30131', STOCK, 180), waiter('30138', STOCK, 122), waiter('30144', STOCK, 64)], waiterCount: 3, seconds: 180, table: 'products' },
  ];
  return blocks.filter((block) => Date.parse(block.startedAt) < to && Date.parse(block.lastAt) >= from);
}

/** `/databases`의 데모 응답. `story`가 아니면(정상 운영) 느린 쿼리도 막힌 쿼리도 없다. */
export function databasesMock(endpoint: string, story: boolean, empty: boolean, method = 'GET', body?: unknown): unknown {
  const [path, search] = endpoint.split('?');
  const query = new URLSearchParams(search);
  const [, , id, part, item] = path.split('/');
  if (method !== 'GET') return write(id, method, body);
  const databases = empty ? [] : DATABASES.filter((row) => !removed.has(row.id));
  const waiting = added.filter((row) => !removed.has(row.id)).map((row) => ({ ...row, name: renamed.get(row.id) ?? row.name }));
  const serverId = query.get('serverId');
  if (id === 'found') return (FOUND[serverId ?? ''] ?? []).filter(({ kind }) => !waiting.some((row) => row.serverId === serverId && row.kind === kind && !row.address));
  if (!id) return [...databases.map((db) => statusOf(db, story)), ...waiting].filter((db) => !serverId || db.serverId === serverId);
  const fresh = waiting.find((row) => row.id === id);
  if (fresh) return fresh;
  const db = databases.find((row) => row.id === id);
  if (!db) throw new Error('DB를 찾을 수 없습니다');
  const window = queryWindow(query, Date.now(), '1h');
  if (!part) return statusOf(db, story);
  if (part === 'trends') return trendsOf(db, story, window);
  // 쿼리와 막힌 쿼리는 보존 기간까지만 남는다(그보다 오래된 그래프는 시간 단위 기록이다).
  window[0] = Math.max(window[0], Date.now() - KEPT);
  if (window[1] <= window[0]) return part === 'blocks' ? [] : { stepSeconds: 1800, queries: [], total: 0, query: null };
  if (part === 'blocks') return story && db.kind === 'postgresql' ? blocksOf(window) : [];
  if (!item) return queriesOf(db, story, window, query.get('sort'), Number(query.get('limit') ?? 50));
  const list = queriesOf(db, story, window, null, 1, Number(item));
  return { stepSeconds: list.stepSeconds, query: list.queries[0] ?? null };
}
