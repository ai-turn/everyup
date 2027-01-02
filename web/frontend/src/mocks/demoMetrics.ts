import type { OtelMetricName, OtelMetricPoint } from '../services/api';
import { noise, seedOf, wander } from './demoSignal';

// 데모 앱·컨테이너의 OTel 메트릭 7일. 최근 1시간은 1분, 하루까지는 5분, 그 앞은 30분 간격이다(메트릭·시리즈마다 약 630점).
// 기간마다 차트가 비지 않으면서 앱을 여는 데 오래 걸리지 않는 밀도다. 기준 초과 판정은 mockRouter가 이 표본과 데모 규칙으로 한다.

const MiB = 1_048_576;

/** 기간 중 값이 peak로 오르는 일. from·to는 몇 분 전, to=0은 지금까지 이어지는 일(진행 중이라 attention·partial-failure에만 있다). */
interface Episode { from: number; to: number; peak: number }

interface MetricSpec {
  name: string;
  type: OtelMetricName['metricType'];
  unit: string;
  base: number;
  /** 평소 흔들림(base의 비율) */
  swing?: number;
  /** 표본마다 다른 잔떨림(base의 비율) */
  noise?: number;
  /** 진행 중 장애가 있는 데모에서 평소 값 대신 쓰는 값 */
  ongoing?: (minutesAgo: number, usual: number) => number;
  /** 시리즈 속성(histogram은 operation.name, 그 밖은 아래 seriesKey). 둘째 시리즈부터 값이 25%씩 낮다 — 첫 시리즈가 판정을 정한다. */
  series?: string[];
  seriesKey?: string;
  /** 누적 sum: 분당 증가량 */
  rate?: number;
  episodes?: Episode[];
  /** 수집이 끊긴 구간 [몇 분 전부터, 몇 분 전까지] */
  gap?: [number, number];
  /** 진행 중 장애: 마지막 수신이 이 분만큼 전에 멈췄다 */
  stale?: number;
}

const histogram = (name: string, base: number, series: string[], extra: Partial<MetricSpec> = {}): MetricSpec =>
  ({ name, type: 'histogram', unit: 's', base, swing: 0.25, series, ...extra });
const memory = (name: string, mib: number, extra: Partial<MetricSpec> = {}): MetricSpec =>
  ({ name, type: 'gauge', unit: 'By', base: mib * MiB, swing: 0.05, ...extra });

// histogram 표본 하나가 나타내는 관측 20건의 분포(표본 값 = 평균의 배수). 평균은 1이고 p95는 약 1.6배다:
// 꼬리 지연이 있어 격자의 p95 선이 평균보다 높다. 분포 줄(telemetryQuantiles)도 같은 관측을 쓴다.
const RAW_SPREAD = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.9, 0.95, 1, 1, 1.05, 1.1, 1.1, 1.15, 1.2, 1.3, 1.4, 1.8, 2.3];
export const HISTOGRAM_SPREAD = RAW_SPREAD.map(m => m / (RAW_SPREAD.reduce((sum, v) => sum + v, 0) / RAW_SPREAD.length));
/** 메트릭마다 고정된 버킷 상한: 평소 값(base)의 2^(k/8)배(약 9% 간격). 실제 SDK처럼 한 메트릭 안에서 상한이 바뀌지 않는다. */
const bucketBounds = (base: number) => Array.from({ length: 49 }, (_, k) => Number((base * 2 ** ((k - 24) / 8)).toPrecision(4)));
function histogramBuckets(bounds: number[], mean: number) {
  const counts = Array<number>(bounds.length + 1).fill(0);
  for (const m of HISTOGRAM_SPREAD) {
    const i = bounds.findIndex(bound => mean * m <= bound);
    counts[i < 0 ? bounds.length : i] += 1;
  }
  return counts;
}

// 서비스 ID(직접 연결 앱) 또는 컨테이너 키별 메트릭. 없으면 아래 defaultSpecs다.
const specs: Record<string, MetricSpec[]> = {
  // db-primary-01(혼합): catalog-worker 응답 시간이 지금 기준(0.5초) 초과, JVM 메모리는 7분째 수신 없음.
  observed_mock_catalog: [
    histogram('http.server.request.duration', 0.32, ['batch.process', 'batch.commit'], { episodes: [{ from: 30, to: 0, peak: 0.9 }] }),
    memory('jvm.memory.used', 410, { stale: 7 }),
    { name: 'http.server.active_requests', type: 'sum', unit: '{request}', base: 14, swing: 0.4 },
  ],
  // db-primary-01의 Docker 컨테이너: 대기 연결이 기준(20)을 넘었다가 복구, backup-runner에는 기준이 없다.
  'db:pgbouncer': [
    { name: 'pgbouncer.pools.client.active', type: 'gauge', unit: '{connection}', base: 64, swing: 0.3 },
    { name: 'pgbouncer.pools.client.waiting', type: 'gauge', unit: '{connection}', base: 2, swing: 0.5, episodes: [{ from: 180, to: 140, peak: 35 }] },
    memory('process.memory.usage', 24),
  ],
  'db:backup-runner': [
    histogram('backup.duration', 95, ['full', 'wal']),
    { name: 'backup.bytes.written', type: 'sum', unit: 'By', base: 0, rate: 48 * MiB },
    { name: 'process.cpu.utilization', type: 'gauge', unit: '1', base: 0.1, swing: 0.5 },
  ],
  // batch-host-01(일반): notification-worker는 기준 이내·미설정, billing-worker는 메모리 초과·대기열 복구·CPU 수집 공백.
  observed_mock_notifications: [
    histogram('messaging.process.duration', 0.075, ['email.send', 'push.send']),
    { name: 'queue.messages.pending', type: 'gauge', unit: '{message}', base: 18, swing: 0.4 },
    memory('process.memory.usage', 220),
    { name: 'messaging.client.sent.messages', type: 'sum', unit: '{message}', base: 0, rate: 40 },
  ],
  observed_mock_billing: [
    histogram('messaging.process.duration', 0.64, ['batch.process', 'batch.commit']),
    { name: 'queue.messages.pending', type: 'gauge', unit: '{message}', base: 30, swing: 0.3, episodes: [{ from: 260, to: 200, peak: 160 }] },
    { name: 'billing.jobs.completed', type: 'sum', unit: '{job}', base: 1000, rate: 20, series: Array.from({ length: 8 }, (_, i) => `worker-${i + 1}`), seriesKey: 'host.name' },
    memory('process.memory.usage', 380, { episodes: [{ from: 50, to: 0, peak: 640 * MiB }] }),
    { name: 'process.cpu.utilization', type: 'gauge', unit: '1', base: 0.42, swing: 0.2, gap: [300, 180] },
  ],
  // worker-cluster(Docker): notification-worker 대기열 초과, redis 메모리 복구, catalog-worker JVM 메모리 기준 이내.
  'jobs:notification-worker': [
    histogram('messaging.process.duration', 0.075, ['email.send', 'push.send']),
    { name: 'queue.messages.pending', type: 'gauge', unit: '{message}', base: 40, swing: 0.3, episodes: [{ from: 40, to: 0, peak: 260 }] },
    memory('process.memory.usage', 190),
  ],
  redis: [
    { name: 'redis.clients.connected', type: 'gauge', unit: '{connection}', base: 42, swing: 0.2 },
    memory('redis.memory.used', 180, { episodes: [{ from: 840, to: 720, peak: 300 * MiB }] }),
    { name: 'redis.commands.processed', type: 'sum', unit: '{command}', base: 0, rate: 5200 },
  ],
  // OpenTelemetry로 메트릭을 보내지 않는 프로그램이다. Docker Collector가 재는 CPU와 메모리만 있다.
  postgres: [],
  'search:nginx': [],
};

// 컨테이너마다 Docker Collector가 모으는 CPU(코어)와 메모리. 한 서버의 합은 그 서버의 사용량(`mockHostMetrics`)보다 작다.
const usageOf = (cpu: number, mib: number, extra: { cpu?: Partial<MetricSpec>; memory?: Partial<MetricSpec> } = {}): MetricSpec[] => [
  { name: 'container.cpu.usage', type: 'gauge', unit: '{cpu}', base: cpu, swing: 0.12, noise: 0.18, ...extra.cpu },
  { name: 'container.memory.usage', type: 'gauge', unit: 'By', base: mib * MiB, swing: 0.02, noise: 0.012, ...extra.memory },
];
/** shop/payment-worker가 다시 뜬 때(분 전, 새것부터). 메모리가 한도까지 차서 멈추기를 되풀이한다. */
export const PAYMENT_RESTARTS = [82, 167, 252, 337];
const sinceRestart = (m: number) => { const last = PAYMENT_RESTARTS.find(restart => restart >= m); return last === undefined ? undefined : last - m; };
const usage: Record<string, MetricSpec[]> = {
  'shop:api': usageOf(0.75, 2660),
  postgres: usageOf(0.95, 3690),
  'shop:payment-worker': usageOf(0.17, 420, {
    // 다시 뜰 때마다 CPU가 잠깐 오르고, 메모리는 240 MiB에서 85분 동안 한도(1 GiB) 가까이 는다.
    cpu: { ongoing: (m, usual) => { const since = sinceRestart(m); return since !== undefined && since < 5 ? 0.5 + usual * 0.3 : usual; } },
    memory: { ongoing: (m) => (m > PAYMENT_RESTARTS[3] ? Math.max(430, 960 - (m - PAYMENT_RESTARTS[3]) * 0.6) : 240 + (sinceRestart(m) ?? 0) * 8.95) * MiB },
  }),
  'jobs:catalog-worker': usageOf(0.62, 780),
  'jobs:notification-worker': usageOf(0.18, 212),
  redis: usageOf(0.06, 190),
  'search:nginx': usageOf(0.04, 28),
  'search:api': usageOf(0.36, 142),
  'inventory:api': usageOf(0.21, 264),
  'db:pgbouncer': usageOf(0.05, 24),
  'db:backup-runner': usageOf(0.28, 176),
};
specs['jobs:catalog-worker'] = specs.observed_mock_catalog.map(({ episodes: _episodes, stale: _stale, ...spec }) => spec);

// 따로 정하지 않은 서비스: HTTP 경로가 있으면 응답 시간·메모리, 없으면 처리 시간·대기열. 기준이 없다.
function defaultSpecs(serviceName: string, routes: string[], latency: number): MetricSpec[] {
  if (serviceName === 'catalog-worker') return specs['jobs:catalog-worker'];
  return routes.length
    ? [histogram('http.server.request.duration', latency / 1000, routes.slice(0, 2)), memory('process.memory.usage', 180)]
    : [histogram('messaging.process.duration', latency / 1000, ['batch.process', 'batch.commit']), { name: 'queue.messages.pending', type: 'gauge', unit: '{message}', base: 14, swing: 0.5 }];
}

// 최근 1시간은 1분, 그 앞 23시간은 5분, 그 앞 6일은 30분 간격. 오래된 것부터.
const OFFSETS = [...Array.from({ length: 288 }, (_, i) => 10_080 - i * 30), ...Array.from({ length: 276 }, (_, i) => 1440 - i * 5), ...Array.from({ length: 61 }, (_, i) => 60 - i)];

/** 진행 중인 일과 지난 일은 데모를 연 때가 기준이다. */
const now = Date.now();

/** 메트릭 하나의 값. 같은 시각이면 언제 물어도 같다. */
function valueOf(spec: MetricSpec, seed: number, withIncident: boolean) {
  const episodes = (spec.episodes ?? []).filter(e => e.to > 0 || withIncident);
  return (t: number) => {
    const m = (now - t) / 60_000;
    // 기준을 넘는 일이 있는 동안과 그 한 시간 앞뒤에는 평소의 흔들림이 잦아든다. 넘는 시각이 데모를 여는 때에 따라 달라지지 않는다.
    const steady = Math.min(1, ...episodes.map(e => Math.max(0, m - e.from, e.to - m) / 60));
    const plain = spec.base * (1 + (spec.swing ?? 0) * steady * wander(t, seed) + (spec.noise ?? 0) * noise(t, seed + 9));
    const usual = withIncident && spec.ongoing ? spec.ongoing(m, plain) : plain;
    return episodes.reduce((v, e) => v + (e.peak - usual) * episodeShape(m, e), usual);
  };
}

/** 컨테이너의 CPU(코어)나 메모리(바이트). 표본을 두지 않고 시각마다 계산하므로 1년 전까지 답한다. */
export function containerUsageAt(key: string, index: number, name: 'cpu' | 'memory', withIncident: boolean) {
  const spec = usage[key]?.[name === 'cpu' ? 0 : 1];
  return spec && valueOf(spec, seedFor(spec, index), withIncident);
}
const seedFor = (spec: MetricSpec, index: number) => seedOf(spec.name) + index * 7;

function episodeShape(m: number, { from, to }: Episode) {
  if (m > from || m < to) return 0;
  if (to === 0) return Math.min(1, (from - m) / (from * 0.6)); // 진행 중: 올라가서 지금까지 머문다
  const t = (from - m) / (from - to);
  return Math.min(1, 1.6 * (1 - Math.abs(2 * t - 1)));
}

/** 누적 sum의 값. 분당 증가량이 `rate`의 ±35% 안에서 하루를 따라 움직인다. */
const total = (t: number, rate: number) => {
  const m = (t - now) / 60_000 + 10_140, day = 1440 / (2 * Math.PI);
  return Math.round(rate * (m + 0.35 * day * (Math.sin((t / 60_000) / day) + 1) + 1.5 * noise(t, 5, 5 * 60_000)));
};

export function createMetricTelemetry(
  serviceId: string, serviceName: string, index: number, baseId: number,
  /** HTTP 경로 템플릿(`/v1/orders`)과 평소 지연(ms) */
  routes: string[], latency: number, withIncident: boolean,
): { metricNames: OtelMetricName[]; metricPoints: Record<string, OtelMetricPoint[]> } {
  const list = [...(specs[serviceId] ?? defaultSpecs(serviceName, routes, latency)), ...(usage[serviceId] ?? [])];
  let id = baseId * 1000;
  const metricNames: OtelMetricName[] = [];
  const metricPoints: Record<string, OtelMetricPoint[]> = {};
  for (const spec of list) {
    const series = (spec.series ?? ['']).map((name, s) => ({ name, share: 1 - s * (spec.rate ? 0.1 : 0.25), valueAt: valueOf(spec, seedFor(spec, index) + s * 3, withIncident) }));
    const bounds = spec.type === 'histogram' ? bucketBounds(spec.base) : [];
    const points: OtelMetricPoint[] = [];
    for (const m of OFFSETS) {
      if (spec.gap && m <= spec.gap[0] && m > spec.gap[1]) continue;
      if (withIncident && spec.stale && m < spec.stale) continue;
      const t = now - m * 60_000;
      const createdAt = new Date(t).toISOString();
      series.forEach(({ name, share, valueAt }) => {
        let value: number;
        // 누적 값은 하루의 흐름을 따라 빨라지고 느려진다(최근 한 시간이 아니라 그 시각까지의 합).
        if (spec.rate) value = spec.base + total(t, spec.rate) * share;
        else {
          value = valueAt(t) * share;
          // 초, 코어 수, 비율(utilization)만 소수다. 개수·바이트는 정수.
          value = spec.unit === 's' || spec.unit === '{cpu}' ? value : spec.name.endsWith('.utilization') ? Math.min(1, Math.max(0, value)) : Math.max(0, Math.round(value));
        }
        points.push({
          id: id++, metricName: spec.name, metricType: spec.type, unit: spec.unit,
          attributes: name ? { [spec.seriesKey ?? 'operation.name']: name } : {},
          value,
          ...(spec.type === 'histogram' ? { count: 20, total: value * 20, bucketBounds: bounds, bucketCounts: histogramBuckets(bounds, value) } : {}),
          ...(spec.rate ? { temporality: 2, isMonotonic: true, startTimeUnixNano: (now - 10_140 * 60_000) * 1_000_000 } : {}),
          createdAt,
        });
      });
    }
    metricNames.push({ metricName: spec.name, metricType: spec.type, unit: spec.unit, lastAt: points[points.length - 1].createdAt });
    metricPoints[spec.name] = points;
  }
  return { metricNames, metricPoints };
}
