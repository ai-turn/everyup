// 장애 에피소드의 시간 표기. ProjectDetailPage에 로컬로 있던 것을 개요 타임라인이
// 같은 표기를 써야 해서 공용으로 뽑았다 — 두 화면이 "2시간 4분"과 "124분"처럼
// 다르게 읽히면 같은 장애인지 알아보기 어렵다.
//
// 화면의 시각은 ko-KR 24시간제로 고정한다(차트 축과 같다). 브라우저 로캘을 따르면
// 같은 화면에 "오전 05:21"과 "05:21 AM", "Nov 17"이 섞였다. 시간대는 브라우저를 따른다.

const DURATION_UNITS = [[86_400, '일'], [3600, '시간'], [60, '분'], [1, '초']] as const;

/**
 * 초 → 사람이 읽는 길이. 흐른 시간은 단위를 최대 두 단계까지만 붙인다(1분이 넘으면 초를 버린다).
 * 저장된 값(체크 주기, 쿨다운)은 `exact`로 읽는다: 90초를 `1분`이라 하면 저장한 값과 다르므로 0이 아닌 단위를 모두 쓴다.
 */
export function formatDuration(sec: number, { exact = false } = {}): string {
  if (exact) {
    return DURATION_UNITS.map(([size, unit], i) => [Math.floor((i ? sec % DURATION_UNITS[i - 1][0] : sec) / size), unit] as const)
      .filter(([count]) => count > 0).map(([count, unit]) => `${count}${unit}`).join(' ') || '0초';
  }
  if (sec < 60) return `${sec}초`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  // 나머지가 0이면 붙이지 않는다(`2시간 0분` → `2시간`).
  if (h < 24) return m % 60 ? `${h}시간 ${m % 60}분` : `${h}시간`;
  return h % 24 ? `${Math.floor(h / 24)}일 ${h % 24}시간` : `${Math.floor(h / 24)}일`;
}

const CLOCK: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
const isToday = (d: Date) => new Date().toDateString() === d.toDateString();
const monthDay = (d: Date) => d.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' });

// `2026-12-05` 같은 날짜 키는 UTC 자정으로 읽히므로 지역 자정으로 바꿔 읽는다(서쪽 시간대에서 하루 앞 날짜가 되지 않게).
const toDate = (value: string | number | Date) => new Date(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);

/** 날짜만(`12월 5일`). 90일 띠의 날, 고른 날짜처럼 시각이 없는 값. */
export function formatDate(value: string | number | Date): string {
  return monthDay(toDate(value));
}

/** 지난 시간(`8초 전`, `3분 전`, `2시간 전`, `4일 전`). 갱신 시각, 마지막 수신, 마지막 로그인. */
export function formatAgo(value: string | number | Date, now = Date.now()): string {
  const sec = Math.max(0, Math.round((now - toDate(value).getTime()) / 1000));
  if (sec < 60) return `${sec}초 전`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}시간 전` : `${Math.floor(h / 24)}일 전`;
}

/** 시:분 또는 시:분:초(`05:21:53`). */
export function formatClock(value: string | number | Date, seconds = false): string {
  return new Date(value).toLocaleTimeString('ko-KR', seconds ? { ...CLOCK, second: '2-digit' } : CLOCK);
}

/** 밀리초까지(`05:21:53.120`). 같은 초에 반복된 로그를 가른다. */
export const formatClockMs = (value: string | number | Date) => `${formatClock(value, true)}.${String(new Date(value).getMilliseconds()).padStart(3, '0')}`;

/** 오늘이면 시:분, 하루가 지나지 않은 어제면 `어제 23:57`, 그 전이면 월/일(`11월 17일`). 자정 직전에 시작한 일도 시각이 보인다. */
export function formatIncidentTime(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return formatClock(d);
  const ago = Date.now() - d.getTime();
  return ago > 0 && ago < 86_400_000 ? `어제 ${formatClock(d)}` : monthDay(d);
}

/**
 * 표의 시각 칸. 목록에 오늘이 아닌 행이 있으면(`dated`, hasDatedTimes) 모든 행에 날짜를 붙인다: `오늘 20:16`, `11월 12일 14:02`.
 * 없으면 `20:16`. formatIncidentTime은 `20:16`과 `11월 12일`을 섞어 같은 칸이 시각인지 날짜인지 흔들렸다.
 * 날짜 안은 줄이 갈리지 않는 공백이라, 좁은 칸에서는 날짜와 시각 사이에서만 줄을 바꾼다.
 */
export function formatTableTime(iso: string, dated: boolean): string {
  const d = new Date(iso);
  if (!dated) return formatClock(d);
  return `${isToday(d) ? '오늘' : monthDay(d).replace(/ /g, ' ')} ${formatClock(d)}`;
}

/** 오늘이 아닌 시각이 하나라도 있다: 그 목록은 `formatDateTime`이 날짜를 붙이므로 시각 칸을 넓힌다(로그 행). */
export const hasDatedTimes = (times: (string | number | Date)[]) => times.some((value) => !isToday(new Date(value)));

/** 오늘이면 시각만, 그 전이면 날짜와 시각(`11월 17일 05:21:53`). 마지막 수집처럼 한 번 보이는 시각. */
export function formatDateTime(value: string | number | Date): string {
  const d = new Date(value);
  return isToday(d) ? formatClock(d, true) : `${monthDay(d)} ${formatClock(d, true)}`;
}

/** 조회 구간은 오늘과 무관하게 시작 날짜를 쓰고, 날짜가 바뀌면 끝에도 붙인다. 연도는 11개월보다 오래된 날짜에만 쓴다: 기록은 13개월까지라 그보다 가까운 날짜는 달과 날만으로 하나다. */
export function formatDateTimeRange(from: number, to: number, seconds = false): string {
  const start = new Date(from);
  const end = new Date(to);
  const date = (d: Date) => Date.now() - d.getTime() > 330 * 86_400_000
    ? d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }) : monthDay(d);
  const endDate = start.toDateString() === end.toDateString() ? '' : `${date(end)} `;
  return `${date(start)} ${formatClock(start, seconds)} ~ ${endDate}${formatClock(end, seconds)}`;
}

const LONG_DATE = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
/**
 * 연도까지 쓴 날짜(`2027년 3월 25일`). 토큰의 만료일.
 * 월과 일은 줄바꿈 없는 공백으로 묶는다: 좁은 칸에서 `2027년 3월` / `7일`로 끊겼다. 끊긴다면 `2027년` / `3월 7일`이다.
 */
export const formatLongDate = (value: string | Date) => LONG_DATE.format(new Date(value)).replace(/월 /, '월\u00a0');
/** 연도까지 쓴 날짜와 시:분(`2026년 12월 30일 13:35`). 링크와 토큰의 만료처럼 문장에서 말하는 앞날의 시각. */
export const formatLongDateTime = (value: string | Date) => `${formatLongDate(value)} ${formatClock(value)}`;

/** 연도까지 쓴 전체 시각(`2026. 11. 19. 05:21:53`). 툴팁과 감사 기록처럼 정확한 시각이 필요한 자리. */
export function formatFullDateTime(value: string | number | Date): string {
  return new Date(value).toLocaleString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric', ...CLOCK, second: '2-digit' });
}

/**
 * 숫자와 단위 사이 간격의 규칙 하나(DESIGN.md §2.2): `%`와 한글 단위(`건`, `개`, `일 남음`, `건/s`)는 숫자에 붙이고,
 * 영문 단위(`ms`, `MiB`, `MB/s`)는 띄운다. 글자로 이을 때는 줄이 갈리지 않는 공백(withUnit), 단위를 따로 그릴 때는 4px(unitGap)이다.
 */
export const unitAttaches = (unit: string) => unit === '%' || /^[가-힣]/.test(unit);
/** 숫자와 단위를 글자 하나로(`72.8%`, `584건`, `120 ms`, `3.2 MiB/s`). 단위가 없으면 숫자만 쓴다. */
export const withUnit = (value: string, unit: string) => !unit ? value : unitAttaches(unit) ? `${value}${unit}` : `${value}\u00a0${unit}`;
/** 따로 그린 단위 앞의 간격 클래스. withUnit과 같은 규칙이다. */
export const unitGap = (unit: string) => unitAttaches(unit) ? '' : 'ml-1';

/** 밀리초 → `<1 ms`, `120 ms`, `1.50 s`. 트레이스 목록과 상세. */
export function formatMs(ms: number): string {
  if (ms < 1) return `<${withUnit('1', 'ms')}`;
  if (ms < 1000) return withUnit(String(ms), 'ms');
  return withUnit((ms / 1000).toFixed(2), 's');
}

/** `<input type="datetime-local">` 값(브라우저 시간대)과 ISO 사이. */
export function toLocalInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromLocalInput = (value: string) => value ? new Date(value).toISOString() : undefined;
