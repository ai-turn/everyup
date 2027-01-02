import { formatDateTimeRange, formatDuration } from '../../utils/incidentFormat';

/**
 * 화면이 보는 시간(DESIGN.md §4.16). 글자 하나로 다루고 주소에 남긴다.
 * - 최근: 길이(`15m`, `6h`, `7d`) 또는 `today`. 끝이 늘 지금이다.
 * - 지난 시간: `시작/끝`(RFC 3339, UTC). 주소에는 `from`과 `to`로 나눠 쓴다.
 */
export type GlobalTimeRange = string;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 가장 짧은 기간. 더 짧게 끌면 그 가운데를 기준으로 5분이다. */
export const MIN_RANGE = 5 * MINUTE;
export const DEFAULT_RANGE: GlobalTimeRange = '6h';
/** 로그 탭의 기본. 하루를 먼저 본다(오류 건수와 자주 발생한 오류를 세는 기간). 서버, 앱, 컨테이너 페이지가 같다. */
export const LOG_RANGE: GlobalTimeRange = '24h';

const LIVE = /^([1-9]\d{0,4})([mhd])$/;
const UNIT = { m: MINUTE, h: HOUR, d: DAY } as const;
const liveLength = (range: string) => {
  const [, count, unit] = LIVE.exec(range) ?? [];
  return count ? Number(count) * UNIT[unit as keyof typeof UNIT] : undefined;
};

const midnight = (at: number, days = 0) => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
};
const iso = (t: number) => new Date(t).toISOString().replace('.000Z', 'Z');
const minute = (t: number) => Math.round(t / MINUTE) * MINUTE;

/** 지난 시간. 분 단위로 맞춘다: 화면의 이름도 분까지 보인다. */
export const pastRange = (from: number, to: number): GlobalTimeRange => `${iso(minute(from))}/${iso(minute(to))}`;
export const isPast = (range: GlobalTimeRange) => range.includes('/');
export const yesterday = (now = Date.now()) => pastRange(midnight(now, -1), midnight(now));

/** 조회할 시간. 최근이면 끝이 `now`다. */
export function windowOf(range: GlobalTimeRange, now = Date.now()): [from: number, to: number] {
  if (isPast(range)) return range.split('/').map((time) => Date.parse(time)) as [number, number];
  if (range === 'today') return [Math.min(midnight(now), now - MIN_RANGE), now];
  return [now - (liveLength(range) ?? 6 * HOUR), now];
}

/** 기간을 받는 API의 조건. 최근은 길이만 보내 서버의 시계로 끝을 정한다. */
export function rangeParams(range: GlobalTimeRange, now = Date.now()): { range: string } | { from: string; to?: string } {
  if (isPast(range)) { const [from, to] = range.split('/'); return { from, to }; }
  return range === 'today' ? { from: iso(windowOf(range, now)[0]) } : { range };
}

export const rangeQuery = (range: GlobalTimeRange) => new URLSearchParams(rangeParams(range)).toString();

/** 이만큼의 최근(`50m`, `6h`, `7d`). */
function recent(length: number): GlobalTimeRange {
  const minutes = Math.max(5, Math.round(length / MINUTE));
  if (minutes > 1440 && minutes % 1440 === 0) return `${minutes / 1440}d`;
  return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}
/** 같은 길이의 최근. 자동 갱신이나 실시간 로그를 켜면 여기로 돌아온다. */
export function toRecent(range: GlobalTimeRange): GlobalTimeRange {
  if (!isPast(range)) return range;
  const [from, to] = windowOf(range);
  return recent(to - from);
}

/** 끌어서 고른 시간. 앞뒤 순서와 가장 짧은 기간을 맞추고 `window` 밖으로 나가지 않는다. */
export function zoomRange(a: number, b: number, [first, last]: [number, number]): [from: number, to: number] {
  const [from, to] = [Math.max(first, minute(Math.min(a, b))), Math.min(last, minute(Math.max(a, b)))];
  if (to - from >= MIN_RANGE) return [from, to];
  const start = Math.max(first, Math.min(last - MIN_RANGE, minute((a + b - MIN_RANGE) / 2)));
  return [start, start + MIN_RANGE];
}

/** 보는 길이만큼 앞뒤로 옮긴다. `오늘`은 하루씩이다. 옮긴 끝이 지금이면 최근으로 돌아온다(`오늘`이나 같은 길이). */
export function shiftRange(range: GlobalTimeRange, direction: -1 | 1, now = Date.now()): GlobalTimeRange {
  if (range === 'today') return direction < 0 ? yesterday(now) : range;
  const [from, to] = windowOf(range, now);
  const length = to - from;
  const [nextFrom, nextTo] = [from + direction * length, to + direction * length];
  if (nextFrom === midnight(now) && length === DAY) return 'today';
  // 누르는 사이에 시간이 흘러 끝이 지금에 조금 못 미친다. 길이의 1/20까지는 지금으로 본다.
  return nextTo + length / 20 >= now ? recent(length) : pastRange(nextFrom, nextTo);
}

/** 길이의 이름: `15분`, `6시간`, `24시간`, `7일`, `1년`. */
export function lengthLabel(ms: number): string {
  if (ms === 365 * DAY) return '1년';
  return ms === DAY ? '24시간' : formatDuration(Math.round(ms / 1000));
}
/** 옮기는 버튼이 말하는 길이. */
export const rangeLength = (range: GlobalTimeRange) => {
  if (range === 'today') return lengthLabel(DAY);
  const [from, to] = windowOf(range);
  return lengthLabel(to - from);
};

/** 고른 시간의 이름: `최근 3시간`, `오늘`, `어제`, `12월 31일 21:30 ~ 22:20`. */
export function rangeName(range: GlobalTimeRange, now = Date.now()): string {
  if (range === 'today') return '오늘';
  if (!isPast(range)) return `최근 ${rangeLength(range)}`;
  if (range === yesterday(now)) return '어제';
  const [from, to] = windowOf(range);
  return formatDateTimeRange(from, to);
}

/** 주소에서 읽은 시간. 읽지 못하는 값은 없는 것으로 본다. */
export function readRange(params: URLSearchParams): GlobalTimeRange | undefined {
  const [from, to] = [Date.parse(params.get('from') ?? ''), Date.parse(params.get('to') ?? '')];
  if (to > from) return `${iso(from)}/${iso(to)}`;
  const range = params.get('range') ?? '';
  const length = liveLength(range);
  return range === 'today' || (length !== undefined && length >= MIN_RANGE && length <= 400 * DAY) ? range : undefined;
}

/** 주소의 시간을 바꾼다. 없으면 지운다. */
export function writeRange(params: URLSearchParams, range: GlobalTimeRange | undefined): URLSearchParams {
  for (const key of ['range', 'from', 'to']) params.delete(key);
  if (range === undefined) return params;
  if (!isPast(range)) { params.set('range', range); return params; }
  const [from, to] = range.split('/');
  params.set('from', from);
  params.set('to', to);
  return params;
}

/** 링크에 시간을 붙인다(쿼리가 있으면 이어서). 다음 화면이 같은 시간으로 열린다. */
export function withRange(path: string, range: GlobalTimeRange): string {
  return `${path}${path.includes('?') ? '&' : '?'}${writeRange(new URLSearchParams(), range).toString().replace(/%3A/g, ':')}`;
}

/**
 * 막대 하나의 길이(ms). 서버와 같은 규칙이다(web/backend internal/api/handlers/time_window.go steps·barStep):
 * 창을 60개보다 적게 나누는 가장 짧은 단계. 함께 바꾼다.
 */
const STEPS = [...[10, 15, 20, 30].map((s) => s * 1000), ...[1, 2, 3, 5, 10, 20, 30].map((m) => m * MINUTE), ...[1, 2, 3, 4, 6, 12, 24].map((h) => h * HOUR)];
export function stepOf([from, to]: readonly [number, number], most = 60): number {
  const length = to - from;
  return STEPS.find((step) => length < most * step) ?? (Math.floor(length / (most * DAY)) + 1) * DAY;
}
