import { stepOf } from '../components/common/timeRange';

// 데모 값의 바탕: 같은 대상과 같은 시각이면 언제 물어도 같은 값이다. 기간을 바꾸거나 확대해도 같은 순간의 값이 같다.

const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** 정수 slot과 seed로 정해지는 0~1. */
export const hash = (slot: number, seed: number) => { const x = Math.sin((slot % 1_000_003) * 12.9898 + seed * 78.233) * 43758.5453; return x - Math.floor(x); };
export const seedOf = (name: string) => [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);

function smooth(x: number, seed: number) {
  const slot = Math.floor(x), f = x - slot, a = hash(slot, seed);
  return a + (hash(slot + 1, seed) - a) * f * f * (3 - 2 * f);
}

/** 잔떨림(-1~1): 14분의 느린 물결부터 1분 안쪽의 떨림까지 겹친다. */
export function noise(t: number, seed: number, scale = MINUTE) {
  const m = t / scale;
  const sum = smooth(m / 14, seed) * 0.5 + smooth(m / 4, seed + 1) * 0.3 + smooth(m / 1.1, seed + 2) * 0.15 + smooth(m * 3, seed + 3) * 0.05;
  return sum * 2 - 1;
}

/** 낮에 높고 밤에 낮은 흐름(-1~1). 15시 무렵이 가장 높고, 주말은 절반이다. */
export function daily(t: number) {
  const at = new Date(t);
  const level = (Math.cos((at.getHours() + at.getMinutes() / 60 - 15) / 12 * Math.PI) + 1) / 2;
  return level * (at.getDay() % 6 === 0 ? 0.5 : 1) * 2 - 1;
}

/** 평소의 움직임(-1~1). 요청 수, CPU, 네트워크가 같은 하루를 따른다. */
export const wander = (t: number, seed: number) => 0.5 * daily(t) + 0.5 * noise(t, seed);

/** 가끔 솟는 값(0~1): 한 시간 반쯤에 한 번, 몇 분 안에 오르고 내린다. */
export function spike(t: number, seed: number) {
  const slot = Math.floor(t / (47 * MINUTE));
  if (hash(slot, seed + 11) < 0.5) return 0;
  const at = (slot + 0.2 + hash(slot, seed + 12) * 0.6) * 47 * MINUTE;
  const width = (1.5 + hash(slot, seed + 13) * 3) * MINUTE;
  return (0.4 + 0.6 * hash(slot, seed + 14)) * Math.exp(-(((t - at) / width) ** 2));
}

/** 흐름을 지금의 값에 맞춘다: `now`에서 정확히 `target`이고, 앞으로 갈수록(`settle`마다 1/e) 평소의 흐름이다. */
export const settle = (shape: (t: number) => number, target: number, now: number, ms: number) =>
  (t: number) => shape(t) + (target - shape(now)) * Math.exp(-Math.max(0, now - t) / ms);

export interface HostNow { cpu: number; memory: number; disk: number; netIn: number; netOut: number }
/** 진행 중인 메모리 경고: `start`에 `threshold`를 넘어 지금 값까지 올랐다. */
export interface MemoryRise { start: number; threshold: number }

/** 서버 자원. 지금 값이 평소보다 높은 서버는 최근에 오른 것이다. 1년 전까지 답한다. */
export function hostUsage(name: string, now: HostNow, nowAt: number, rise?: MemoryRise) {
  const seed = seedOf(name);
  const base = Math.min(now.cpu, 46);
  const swing = Math.min(23, base - 3);
  const cpu = settle((t) => base + swing * (0.3 * daily(t) + 0.32 * noise(t, seed) + 0.38 * spike(t, seed)), now.cpu, nowAt, 20 * MINUTE);
  const calm = (level: number) => (t: number) => level + 1.6 * noise(t, seed + 20, 12 * MINUTE) + 0.8 * daily(t) + 0.3 * noise(t, seed + 24);
  const usual = settle(calm(Math.min(now.memory, 65)), now.memory, nowAt, 3 * HOUR);
  const memory = !rise ? usual : (t: number) => {
    // 시작한 때와 지금의 값은 정해져 있으므로 그 둘레에서는 떨리지 않는다.
    const jitter = 0.6 * noise(t, seed + 24) * Math.min(1, Math.abs(t - rise.start) / (6 * MINUTE), (nowAt - t) / (6 * MINUTE));
    return risen(t) + jitter;
  };
  const risen = (t: number) => {
    if (!rise) return now.memory;
    if (t < rise.start) return rise.threshold - (rise.threshold - calm(68)(t)) * (1 - Math.exp(-(rise.start - t) / (50 * MINUTE)));
    const ease = (x: number) => 1 - Math.exp(-x / (12 * MINUTE));
    return rise.threshold + (now.memory - rise.threshold) * ease(t - rise.start) / ease(nowAt - rise.start);
  };
  // 늘기만 하다가 날마다 로그를 정리할 때 조금 준다.
  const disk = settle((t) => now.disk * (0.62 + 0.38 * Math.exp(-(nowAt - t) / (220 * DAY))) + 0.25 * ((t / DAY) % 1), now.disk, nowAt, DAY);
  const traffic = (level: number, extra: number) => settle((t) => level * (0.72 + 0.26 * daily(t) + 0.2 * noise(t, seed) + 0.3 * spike(t, seed) + 0.12 * noise(t, seed + extra)), level, nowAt, 20 * MINUTE);
  const netIn = traffic(now.netIn, 40), netOut = traffic(now.netOut, 50);
  const limit = (value: number) => Math.min(100, Math.max(0, value));
  return (t: number) => ({ cpu: limit(cpu(t)), memUsage: limit(memory(t)), diskUsage: limit(disk(t)), netIn: Math.max(0, netIn(t)), netOut: Math.max(0, netOut(t)) });
}

/** 창을 나누는 시각. 서버처럼 7일까지는 1분 이상, 더 길면(`hourly`) 한 시간이나 하루의 평균과 최대다. 간격의 배수에 놓이고 마지막 점은 창의 끝이다. */
export function sampleTimes(from: number, to: number) {
  const hourly = to - from > 7 * DAY + HOUR;
  const step = hourly ? Math.max(stepOf([from, to], 400), HOUR) : Math.max(stepOf([from, to], 180), MINUTE);
  const times: number[] = [];
  for (let t = Math.ceil(from / step) * step; t < to - step / 2; t += step) times.push(t);
  return { step, hourly, times: [...times, to] };
}

/** 점 하나가 담는 시각들. 평균과 최대를 낼 만큼만 고른다. 창의 끝에 걸린 점은 끝까지의 한 구간이다: 지금 값 하나만 담으면 선 끝이 튄다. */
export const within = (t: number, step: number, to: number) => Array.from({ length: 24 }, (_, i) => Math.min(t, to - step) + (i * step) / 24);
export const summarize = (values: number[]) => ({ avg: values.reduce((sum, value) => sum + value, 0) / values.length, max: Math.max(...values) });

const UNIT_MS = { m: MINUTE, h: HOUR, d: DAY } as const;
/** 조회의 창: `from`·`to`가 있으면 그것, 없으면 `range`(`6h`)만큼의 최근이다. */
export function queryWindow(query: URLSearchParams, now: number, fallback = '6h'): [number, number] {
  const to = Math.min(now, Date.parse(query.get('to') ?? '') || now);
  const from = Date.parse(query.get('from') ?? '');
  if (from) return [from, to];
  const [, count, unit] = /^(\d+)([mhd])$/.exec(query.get('range') ?? fallback) ?? /^(\d+)([mhd])$/.exec(fallback)!;
  return [to - Number(count) * UNIT_MS[unit as keyof typeof UNIT_MS], to];
}
