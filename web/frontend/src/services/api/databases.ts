import { rangeParams, type GlobalTimeRange } from '../../components/common/timeRange';
import { request } from './base';

export type DatabaseKind = 'mysql' | 'mariadb' | 'postgresql' | 'sqlserver' | 'redis' | 'oracle' | 'mongodb' | 'elasticsearch';

/** 한 시각의 값. 없는 필드는 그 DB가 주지 않거나 아직 받지 못한 값이다(0과 다르다). */
export interface DatabaseValues {
  at: string;
  queriesPerSecond?: number; responseMs?: number;
  connections?: number; activeConnections?: number; maxConnections?: number; waitingClients?: number;
  cacheHitPercent?: number; diskReadBytesPerSecond?: number; sizeBytes?: number;
  memoryBytes?: number; memoryLimitBytes?: number;
  keys?: number; expiredKeysPerSecond?: number;
  /** 추이의 점에만 있다. 앞 점 뒤로 생긴 수라 기간의 합은 모두 더한 값이다. */
  evictedKeys?: number; deadlocks?: number;
  replicas?: number; replicationLagSeconds?: number;
  uptimeSeconds?: number; blockedSessions?: number; longestTransactionSeconds?: number;
}
export type DatabaseAttentionReason = 'connections' | 'blocked' | 'replicationLag' | 'replicationStopped' | 'unreachable' | 'collectorSilent';
/** Docker Collector가 컨테이너의 DB를 읽지 못하는 이유. */
export type DatabaseProblem = 'password' | 'unreachable' | 'permission' | 'stopped' | 'network' | 'networkDenied' | 'other';
export interface DatabaseAttention { reason: DatabaseAttentionReason; value?: number; limit?: number; count?: number; since?: string; problem?: DatabaseProblem }
export type DatabaseMissingReason = 'notProvided' | 'noReplication' | 'performanceSchemaOff' | 'pgStatStatementsOff' | 'notReceived';

/** 서버에 등록한 DB 하나와 지금 상태. */
export interface DatabaseStatus {
  id: string; serverId: string; kind: DatabaseKind; name: string; address?: string; container?: string;
  createdAt: string; updatedAt: string;
  status: 'waiting' | 'collecting' | 'stopped';
  lastSeenAt?: string; version?: string;
  /** DB의 값을 보내는 서버의 운영체제. 서버의 프로그램 목록을 받지 못했으면 없다. */
  os?: 'linux' | 'windows';
  /** 수집 중일 때만 있다. */
  now?: DatabaseValues;
  sizeGrowth?: { bytes: number; since: string };
  attention: DatabaseAttention[];
  missing: { value: string; reason: DatabaseMissingReason }[];
}

/** 추이의 점. 시간 단위로 묶은 오래된 기록은 평균이고 `max`에 최댓값이 있다. */
export type DatabasePoint = DatabaseValues & { max?: Partial<DatabaseValues> };
export interface DatabaseTrends { stepSeconds: number; points: DatabasePoint[] }

export interface DatabaseQuery {
  id: number; database?: string; text: string;
  calls: number; callsPerSecond: number; totalMs: number; avgMs: number; sharePercent: number;
  rowsExaminedPerCall?: number; rowsReturnedPerCall?: number; bytesReadPerCall?: number;
  /** 수집을 시작한 뒤에 새로 나타난 쿼리에만 있다. */
  firstSeenAt?: string;
  trend: { at: string; calls: number; callsPerSecond: number; totalMs: number; avgMs: number }[];
}
export type DatabaseQuerySort = 'time' | 'avg' | 'calls';
export interface DatabaseQueries { stepSeconds: number; total: number; queries: DatabaseQuery[]; other?: DatabaseQuery }

export interface DatabaseSession { id: string; user?: string; client?: string; app?: string; database?: string; query?: string; }
/** 사슬의 맨 앞 세션. `idle`이면 커밋하지 않은 채 쉬고 있다. */
export interface DatabaseBlocker extends DatabaseSession { idle: boolean; transactionSeconds?: number }
/** `waitsFor`: 사슬의 맨 앞이 아닌 다른 대기 세션을 기다릴 때 그 세션이다. */
export interface DatabaseWaiter extends DatabaseSession { seconds: number; waitsFor?: string }
/** 다른 쿼리를 막은 세션 하나와, 바로든 사슬로든 그것을 기다리는 세션. */
export interface DatabaseBlock {
  id: number; startedAt: string; lastAt: string; active: boolean;
  blocker: DatabaseBlocker; waiters: DatabaseWaiter[]; waiterCount: number; seconds: number; table?: string; lockMode?: string;
}

/** 등록한 DB. 상태는 DatabaseStatus에 있다. */
export type Database = Pick<DatabaseStatus, 'id' | 'serverId' | 'kind' | 'name' | 'address' | 'container' | 'os' | 'createdAt' | 'updatedAt'>;
/** 서버에서 찾았고 아직 등록하지 않은 DB. `container`가 있으면 컨테이너다. */
export interface FoundDatabase { kind: DatabaseKind; name: string; version?: string; container?: string }

/** 기간의 조건. 지난주처럼 시각을 직접 정할 때는 `[시작, 끝]`이다. */
const periodQuery = (range: GlobalTimeRange | readonly [number, number], extra: Record<string, string> = {}) =>
  new URLSearchParams({ ...(typeof range === 'string' ? rangeParams(range) : { from: new Date(range[0]).toISOString(), to: new Date(range[1]).toISOString() }), ...extra });

export const databasesApi = {
  getFoundDatabases: (serverId: string) => request<FoundDatabase[]>(`/databases/found?${new URLSearchParams({ serverId })}`),
  /** `address`가 없으면 그 서버에 설치한 DB다. */
  createDatabase: (input: { serverId: string; kind: DatabaseKind; address?: string; container?: string }) => request<Database>('/databases', { method: 'POST', body: JSON.stringify(input) }),
  renameDatabase: (id: string, name: string) => request<Database>(`/databases/${id}`, { method: 'PUT', body: JSON.stringify({ name }) }),
  deleteDatabase: (id: string) => request<void>(`/databases/${id}`, { method: 'DELETE' }),
  getDatabases: () => request<DatabaseStatus[]>('/databases'),
  getDatabaseTrends: (id: string, range: GlobalTimeRange | readonly [number, number]) => request<DatabaseTrends>(`/databases/${id}/trends?${periodQuery(range)}`),
  getDatabaseQueries: (id: string, range: GlobalTimeRange, sort: DatabaseQuerySort, limit: number) =>
    request<DatabaseQueries>(`/databases/${id}/queries?${periodQuery(range, { sort, limit: String(limit) })}`),
  getDatabaseQuery: (id: string, queryId: number, range: GlobalTimeRange) =>
    request<{ stepSeconds: number; query: DatabaseQuery | null }>(`/databases/${id}/queries/${queryId}?${periodQuery(range)}`),
  getDatabaseBlocks: (id: string, range: GlobalTimeRange) => request<DatabaseBlock[]>(`/databases/${id}/blocks?${periodQuery(range)}`),
};
