import type { StatusTone } from '../../components/common';
import { MIN_RANGE, pastRange, readRange, withRange, writeRange, type GlobalTimeRange } from '../../components/common/timeRange';
import type { AgentServiceFlat, ObservedService, OtelMetricHealth, OtelMetricName } from '../../services/api';
import { appPath } from '../servers/serverPaths';
import { containerPath } from '../docker/dockerPaths';
import type { MetricSource } from './useMetricRead';

/** recharts는 다시 그릴 때 선의 요소를 바꾼다. 누르는 동안 바뀌면 click이 생기지 않으므로, 누르기는 그림이 아니라 감싼 상자가 받는다. */
export const QUIET_PLOT = '[&_.recharts-responsive-container]:pointer-events-none';

/** 메트릭 탭에서 고정할 수 있는 메트릭 수. */
export const MAX_PINS = 4;
export const metricIdentity = (metric: OtelMetricName) => JSON.stringify([metric.metricName, metric.metricType, metric.unit ?? '']);

// 흔한 OTel 시맨틱 규약 메트릭과 데모 메트릭의 표시 이름. 원래 이름은 펼친 그래프의 정보에 mono로 남는다.
const TITLES: Record<string, string> = {
  'http.server.request.duration': '응답 시간',
  'http.server.duration': '응답 시간',
  'http.server.active_requests': '처리 중인 요청',
  'http.server.active_requests.count': '처리 중인 요청',
  'http.server.request.body.size': '요청 본문 크기',
  'http.server.response.body.size': '응답 본문 크기',
  'http.client.request.duration': '외부 호출 응답 시간',
  'http.client.duration': '외부 호출 응답 시간',
  'rpc.server.duration': 'RPC 응답 시간',
  'rpc.client.duration': 'RPC 외부 호출 응답 시간',
  'db.client.operation.duration': 'DB 쿼리 시간',
  'db.client.connection.count': 'DB 연결 수',
  'db.client.connections.usage': 'DB 연결 수',
  'process.cpu.utilization': '프로세스 CPU 사용률',
  'process.cpu.time': '프로세스 CPU 시간',
  'process.memory.usage': '프로세스 메모리',
  'process.memory.virtual': '프로세스 가상 메모리',
  'process.thread.count': '프로세스 스레드 수',
  'process.threads': '프로세스 스레드 수',
  'process.open_file_descriptor.count': '열린 파일 디스크립터',
  'process.runtime.jvm.memory.usage': 'JVM 메모리',
  'container.cpu.usage': 'CPU',
  'container.memory.usage': '메모리',
  'container.cpu.throttled': 'CPU 제한 비율',
  'system.cpu.utilization': '시스템 CPU 사용률',
  'system.cpu.time': '시스템 CPU 시간',
  'system.memory.usage': '시스템 메모리',
  'system.memory.utilization': '시스템 메모리 사용률',
  'system.disk.io': '디스크 I/O',
  'system.network.io': '네트워크 I/O',
  'system.filesystem.usage': '파일 시스템 사용량',
  'system.filesystem.utilization': '파일 시스템 사용률',
  'jvm.memory.used': 'JVM 메모리',
  'jvm.memory.committed': 'JVM committed 메모리',
  'jvm.memory.limit': 'JVM 메모리 한도',
  'jvm.gc.duration': 'JVM GC 시간',
  'jvm.thread.count': 'JVM 스레드 수',
  'jvm.cpu.recent_utilization': 'JVM CPU 사용률',
  'jvm.class.loaded': 'JVM 로드된 클래스 수',
  'go.memory.used': 'Go 메모리',
  'go.goroutine.count': '고루틴 수',
  'go.memory.gc.goal': 'Go GC 목표 힙',
  'v8js.memory.heap.used': 'V8 힙 사용량',
  'nodejs.eventloop.delay.p99': '이벤트 루프 지연 p99',
  'dotnet.gc.collections': '.NET GC 횟수',
  'dotnet.process.memory.working_set': '.NET Working Set',
  'messaging.process.duration': '메시지 처리 시간',
  'messaging.client.operation.duration': '메시지 작업 시간',
  'messaging.client.sent.messages': '보낸 메시지',
  'messaging.client.consumed.messages': '받은 메시지',
  'queue.messages.pending': '대기 중인 메시지',
  'billing.jobs.completed': '완료된 작업',
  'backup.bytes.written': '백업 기록량',
  'backup.duration': '백업 소요 시간',
  'redis.memory.used': 'Redis 메모리',
  'redis.clients.connected': 'Redis 연결된 클라이언트 수',
  'redis.commands.processed': 'Redis 처리한 명령 수',
  'pgbouncer.pools.client.active': 'PgBouncer 활성 클라이언트',
  'pgbouncer.pools.client.waiting': 'PgBouncer 대기 클라이언트',
};

/** 사전에 없는 이름은 마디를 띄어 읽는다: `app.orders.created_total` → `App orders created total`. */
const readable = (name: string) => {
  const words = name.split(/[._]+/).filter(Boolean).join(' ');
  return words ? words[0].toUpperCase() + words.slice(1) : name;
};

export const metricTitle = (metric: Pick<OtelMetricName, 'metricName'>, fallback = readable(metric.metricName)) => TITLES[metric.metricName] ?? fallback;

/** 검색어(소문자)에 맞는가: 원래 이름, 표시 이름, 설명. */
export const matchesMetric = (item: Pick<OtelMetricName, 'metricName' | 'description'>, search: string) =>
  `${item.metricName} ${metricTitle(item)} ${item.description ?? ''}`.toLowerCase().includes(search);
/** 메트릭이 이보다 많으면 검색창을 둔다. */
export const MAX_UNSEARCHED = 12;

/** 그래프를 펼치는 주소의 값(useMetricQuery.open). 전체 보기에서는 어느 대상의 메트릭인지도 남긴다. */
export const openMetricChanges = (meta: Pick<OtelMetricName, 'metricName' | 'metricType' | 'unit'>, targetId: string | null = null) =>
  ({ metricTarget: targetId, metric: meta.metricName, metricType: meta.metricType, metricUnit: meta.unit || null, metricAttributes: null, metricSeries: null, metricMode: null });

/**
 * 주소가 가리키는 메트릭. 앱이 만드는 링크는 단위가 있으면 항상 넣는다. 단위가 없는 링크는 단위 없는 메트릭을 먼저 고르고,
 * 그런 메트릭이 없으면(손으로 쓴 링크) 단위를 비교하지 않는다. 하나가 아니면 부르는 쪽이 안내한다(MetricNotice).
 */
export function matchOpened<T extends Pick<OtelMetricName, 'metricName' | 'metricType' | 'unit'>>(metrics: T[], { metric, metricType, metricUnit }: { metric: string | null; metricType: string | null; metricUnit: string | null }): T[] {
  const candidates = metrics.filter(item => item.metricName === metric && (!metricType || item.metricType === metricType));
  if (metricUnit !== null) return candidates.filter(item => (item.unit ?? '') === metricUnit);
  const unitless = candidates.filter(item => !item.unit);
  return metricType && candidates.length > 1 && unitless.length > 0 ? unitless : candidates;
}

/** 펼친 카드는 격자의 한 줄을 다 쓴다. 그 줄의 맨 앞으로 옮겨 앞줄에 빈칸을 남기지 않는다. */
export function openedFirst<T>(items: T[], opened: (item: T) => boolean, columns: number): T[] {
  const at = items.findIndex(opened);
  if (at < 0) return items;
  const rest = items.filter((_, i) => i !== at);
  rest.splice(at - at % columns, 0, items[at]);
  return rest;
}

export const seriesLimitText = (limit: number) =>
  `Attribute 조합이 하루에 ${limit.toLocaleString()}개 넘게 새로 생겨, 그 뒤에 생긴 조합은 저장하지 않습니다. 요청 ID처럼 값이 매번 달라지는 Attribute를 앱에서 빼세요.`;

// OTel 유형 이름(gauge·sum·histogram)은 화면에 쓰지 않는다. 사용자가 알아야 할 것은 값이 무엇인지다.
// sum은 누적 카운터와 증감 카운터(처리 중인 요청 등)를 함께 덮으므로 '누적'이라 하지 않는다.
const KINDS: Record<string, string> = { gauge: '현재 값', sum: '합계', histogram: '분포' };
export const metricKind = (metricType: string) => KINDS[metricType] ?? metricType;

export function metricGroup(metric: OtelMetricName) {
  if (/^(http|rpc)\./.test(metric.metricName)) return '요청과 응답';
  if (/^(messaging|queue|billing)\./.test(metric.metricName)) return '작업과 메시지';
  if (/^(jvm|process|runtime|go|dotnet|system|container)\./.test(metric.metricName)) return '런타임과 리소스';
  return '사용자 정의 메트릭';
}

export interface MetricStatus { tone: StatusTone; label: string }

/** 마지막 수신이 이보다 오래되면 수신 끊김이다. 차트 카드의 `마지막 수신`도 같은 기준이다. */
export const STOPPED_MS = 300_000;
/** 메트릭 하나의 수신이 끊겼는가. 수신 기록이 없는 메트릭은 끊긴 것이 아니라 대기다. */
export const metricStopped = (metric: Pick<OtelMetricName, 'lastReceivedAt'>, now: number) =>
  !!metric.lastReceivedAt && now - Date.parse(metric.lastReceivedAt) > STOPPED_MS;

function metricCollection(active: boolean, receivedAt?: string, measuredAt?: string, now = Date.now()): MetricStatus {
  if (!active) return { tone: 'idle', label: '연결 중지됨' };
  if (!receivedAt) return { tone: 'idle', label: measuredAt ? '수신 기록 없음' : '수신 대기' };
  if (now - Date.parse(receivedAt) > STOPPED_MS) return { tone: 'warn', label: '수신 끊김' };
  if (measuredAt && Date.parse(measuredAt) > now + 60_000) return { tone: 'warn', label: '측정 시각이 미래' };
  if (measuredAt && now - Date.parse(measuredAt) > 300_000) return { tone: 'warn', label: '측정 시각이 오래됨' };
  return { tone: 'healthy', label: '수집 중' };
}

const latest = (values: (string | undefined)[]) => values.filter((value): value is string => Boolean(value)).sort((a, b) => Date.parse(b) - Date.parse(a))[0];

/** 서비스 전체의 수집 상태 — 직접 상세 헤더와 에이전트 탭 본문이 같은 판정을 쓴다. */
export function metricHealthCollection(health: OtelMetricHealth, active: boolean) {
  const now = Date.parse(health.checkedAt);
  const receivedAt = latest(health.metrics.map(item => item.lastReceivedAt));
  const collection = metricCollection(active, receivedAt, latest(health.metrics.map(item => item.lastAt)), now);
  // 가장 최근 수신만 보면 메트릭 하나가 끊겨도 `수집 중`이다. 카드는 `수신 끊김`인데 머리가 수집 중이라 서로 어긋났다.
  const stopped = health.metrics.filter(item => metricStopped(item, now)).length;
  return { now, receivedAt, collection: collection.tone === 'healthy' && stopped > 0 ? { tone: 'warn' as const, label: `메트릭 ${stopped}개 수신 끊김` } : collection };
}

export function metricFlags(metric: OtelMetricName, now = Date.now()): MetricStatus[] {
  const flags: MetricStatus[] = [];
  if (metric.conflicting) flags.push({ tone: 'warn', label: '타입·단위 충돌' });
  // 기준 초과는 차트의 상태 표지(metricStatus)가 보인다. 여기서 또 쓰면 정보에 `기준 초과`와 `기준 초과`가 함께 떴다.
  const collection = metricCollection(true, metric.lastReceivedAt, metric.lastAt, now);
  if (collection.tone !== 'healthy') flags.push(collection);
  return flags;
}

// ── 메트릭 보드(서버 메트릭 탭의 전체 보기, 앱·컨테이너 상세의 메트릭 탭) ──

/** 대상 선택기의 값과 보드의 대상 키. 주소에는 `?app=` 또는 `?container=`로 남는다. */
export type MetricTargetKind = 'app' | 'container';
export const targetKey = (kind: MetricTargetKind, id: string) => `${kind}:${id}`;
export const TARGET_NOUN: Record<MetricTargetKind, string> = { app: '앱', container: '컨테이너' };

/** 주소가 고른 대상. 없으면 전체다. */
export function targetFromParams(params: URLSearchParams): string | null {
  const app = params.get('app');
  if (app) return targetKey('app', app);
  const container = params.get('container');
  return container ? targetKey('container', container) : null;
}

/** 대상을 바꾼 주소. 앞 대상의 메트릭·검색 조건은 버리고 기간만 남긴다(null = 전체). */
export function targetParams(current: URLSearchParams, key: string | null): URLSearchParams {
  const next = new URLSearchParams();
  writeRange(next, readRange(current));
  if (key) {
    const at = key.indexOf(':');
    next.set(key.slice(0, at), key.slice(at + 1));
  }
  return next;
}

export interface MetricBreach {
  name: string;
  anchor: string;
  value?: string;
  threshold?: string;
}

export function metricCardId(targetId: string, metric: OtelMetricName) {
  return `metric-${encodeURIComponent(JSON.stringify([targetId, metricIdentity(metric)]))}`;
}

/** 대상 하나가 보드에 알리는 판정. */
export interface MetricReport {
  count: number; breached: MetricBreach[]; recovered: number; incomplete: boolean;
  /** 알림 기준이 없는 메트릭 수(`기준 미설정`). */
  unset: number;
  /** 판정하지 못한 메트릭 수(확인 대기·기준 확인 불가). */
  unknown: number;
  /** 수신이 끊긴 메트릭 수(`수신 끊김`). */
  stopped: number;
}

/** 대상 하나의 보고 — 보드가 health와 판정(metricStatus)으로 계산한다. */
export function targetReport(metrics: OtelMetricName[], judge: (metric: OtelMetricName) => { rank: number; label: string }, breach: (metric: OtelMetricName) => MetricBreach, state: { loading: boolean; error: string | null; listed: boolean; now?: number }): MetricReport {
  const judged = metrics.map(metric => ({ metric, ...judge(metric) }));
  return {
    count: metrics.length,
    breached: judged.filter(item => item.rank === 2).map(item => breach(item.metric)),
    recovered: judged.filter(item => item.rank === 1).length,
    unset: judged.filter(item => item.label === '기준 미설정').length,
    unknown: judged.filter(item => item.rank < 0).length,
    stopped: metrics.filter(metric => state.now !== undefined && metricStopped(metric, state.now)).length,
    incomplete: !state.listed || state.loading || !!state.error || judged.some(item => item.rank < 0),
  };
}

/**
 * 상태 한 줄의 첫 문장. 기준이 없는 메트릭을 `기준 초과 0개`로 세면 모두 괜찮다고 읽혀서, 기준이 있는 메트릭만 센다.
 * 초과 → 확인 필요(attn 글자, 서버 판정과 같은 말이다. 장애의 붉은 글자가 아니다), 모두 기준 이내 → 초록, 그 밖(기준 없음·판정 중) → 중립.
 * `기준 미설정` 개수는 판정이 아니라 `rest`로 떼어 흐린 글자로 쓴다(붉게 칠하면 문제의 수가 부풀어 보였다).
 */
export function summaryHeadline({ count, breached, unset, unknown, rulesFailed = false }: { count: number; breached: number; unset: number; unknown: number; /** 알림 기준을 불러오지 못했다. 넘은 것이 없다고 하지 않는다. */ rulesFailed?: boolean }): { text: string; tone: 'attn' | 'ok' | 'neutral'; rest?: string } {
  const judged = count - unset;
  if (judged === 0) return { text: '기준이 설정된 메트릭 없음', tone: 'neutral' };
  const rest = unset > 0 ? { rest: `기준 미설정 ${unset}개` } : {};
  if (breached > 0) return { text: `기준 초과 ${breached}개`, tone: 'attn', ...rest };
  if (rulesFailed) return { text: '기준 초과 여부 확인 불가', tone: 'neutral' };
  if (unknown > 0) return { text: '기준 초과 없음', tone: 'neutral', ...rest };
  return unset > 0 ? { text: `기준이 있는 메트릭 ${judged}개 모두 기준 이내`, tone: 'ok', ...rest } : { text: '모든 메트릭 기준 이내', tone: 'ok' };
}

const GROUP_ORDER = ['요청과 응답', '작업과 메시지', '런타임과 리소스', '사용자 정의 메트릭'];
/**
 * 분류 안의 신호 역할 순서: 처리량(sum) → 오류 → 처리 시간(histogram·duration) → 대기열(대기·처리 중) → 그 밖(현재 값).
 * 이름순이면 같은 메트릭이 worker마다 다른 칸에 놓여 두 대상을 세로로 견주지 못했다.
 */
export function metricRole(metric: Pick<OtelMetricName, 'metricName' | 'metricType'>) {
  const name = metric.metricName;
  if (/error|fail/.test(name)) return 1;
  if (metric.metricType === 'histogram' || /duration|latency/.test(name)) return 2;
  if (/pending|waiting|queue|active|backlog|lag/.test(name)) return 3;
  return metric.metricType === 'sum' ? 0 : 4;
}

/**
 * 대상 안의 차트 순서: 기준 초과 → 복구 → 고정한 메트릭 → 분류 → 신호 역할(`metricRole`) → 이름. rank는 보드가 계산한 판정(metricStatus, 2 초과·1 복구·0 이내·-1 보류)이다.
 */
export function orderMetrics(metrics: OtelMetricName[], rank: (metric: OtelMetricName) => number | undefined, pins: string[]): OtelMetricName[] {
  const priority = (m: OtelMetricName) => m.breached ? 2 : Math.max(0, rank(m) ?? 0);
  const pinned = (m: OtelMetricName) => Number(pins.includes(metricIdentity(m)));
  return [...metrics].sort((a, b) => priority(b) - priority(a) || pinned(b) - pinned(a)
    || GROUP_ORDER.indexOf(metricGroup(a)) - GROUP_ORDER.indexOf(metricGroup(b))
    || metricRole(a) - metricRole(b)
    || a.metricName.localeCompare(b.metricName) || metricIdentity(a).localeCompare(metricIdentity(b)));
}

/** 보드가 그리는 대상 하나. to는 대상 이름 링크(앱 상세·컨테이너 상세의 메트릭 탭)다. service는 컨테이너의 한도·재시작·장애를 그릴 때 쓴다. */
export interface MetricBoardTarget {
  id: string; kind: MetricTargetKind; name: string; source: MetricSource; to?: string; active?: boolean; service?: AgentServiceFlat;
  serverId: string;
  /** 앱이 보내는 데이터. 컨테이너는 Docker Collector가 받은 기록을 읽어 안다(useSignals). */
  signals?: string[];
}

/** 서버 메트릭 탭의 대상: 메트릭을 연결한 앱 → 컨테이너. 링크는 지금 기간을 가지고 간다. */
export function serverMetricTargets({ serverId, apps, agentId, containers, range }: {
  serverId: string; apps: ObservedService[]; agentId?: string; containers: AgentServiceFlat[]; range: GlobalTimeRange;
}): MetricBoardTarget[] {
  return [
    ...apps.map((app): MetricBoardTarget => ({
      id: targetKey('app', app.id), kind: 'app', name: app.name, active: app.isActive, serverId, signals: app.signals, source: { kind: 'direct', observedServiceId: app.id },
      to: withRange(appPath(serverId, app.id, 'metrics'), range),
    })),
    ...(agentId ? containers.map((row): MetricBoardTarget => ({
      id: targetKey('container', row.key), kind: 'container', name: row.name, serverId, service: row, source: { kind: 'agent', agentId, serviceKey: row.key },
      to: withRange(`${containerPath(serverId, row.key)}?tab=metrics`, range),
    })) : []),
  ];
}

/**
 * 누른 시각의 앞뒤 5분. 점 하나가 나타내는 시간(`step`)이 그보다 길면 그만큼 넓힌다: 긴 기간에서는 점 하나가 한 시간을 넘어,
 * 5분으로는 그 점이 말하는 일을 놓친다. 끝은 지금을 넘지 않는다.
 */
export function momentRange(t: number, step: number, now = Date.now()): GlobalTimeRange {
  const half = Math.max(MIN_RANGE, step);
  return pastRange(t - half, Math.min(t + half, Math.floor(now / 60_000) * 60_000));
}

/** 누른 시각의 로그와 API 요청. `signals`를 모르면(아직 읽는 중이거나 실패) 둘 다 둔다. */
export function momentLinks({ source, serverId }: Pick<MetricBoardTarget, 'source' | 'serverId'>, range: GlobalTimeRange, signals?: string[]) {
  const path = (tab: 'logs' | 'requests') => withRange(source.kind === 'agent' ? `${containerPath(serverId, source.serviceKey)}?tab=${tab}` : appPath(serverId, source.observedServiceId, tab), range);
  return [
    { signal: 'logs', label: '이 시각의 로그 보기', to: path('logs') },
    { signal: 'traces', label: '이 시각의 API 요청 보기', to: path('requests') },
  ].filter(({ signal }) => !signals || signals.includes(signal));
}
