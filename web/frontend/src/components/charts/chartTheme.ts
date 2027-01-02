import { createElement } from 'react';
import type { LevelMark } from './levelMarks';

export interface ChartTheme {
  gridColor: string;
  tickColor: string;
  /** Card surface — hairline strokes between stacked bars and active-dot rings. */
  surfaceColor: string;
  /** crit — error bars and failed-check ranges. Alert-rule lines take their rule's severity (chartMarks `ruleColor`). */
  errorColor: string;
  /** attn — warn bars. */
  warnColor: string;
}

export interface TooltipPayloadItem {
  color?: string;
  dataKey?: string | number;
  name?: string;
  value?: number | string;
  /** Overrides ChartTooltip's `unit` for this row. */
  unit?: string;
  /** Series `tooltipType` — 'none' marks decoration (the fill Area) that must not get a row. */
  type?: string;
  /** Line pattern swatch (getSeriesDash). Present (even undefined = solid) draws a line sample instead of a dot. */
  dash?: string;
  /** 그림의 표지 모양(DESIGN.md §7 차트 값 상자). 없으면 `mark` → bar, `dash` 키 → line·dashed, 그 밖은 dot이다. 'none'은 합계 줄. */
  indicator?: TooltipIndicator;
  /** 막대 표지(levelMarks) 견본. 있으면 indicator는 bar다. */
  mark?: LevelMark;
  /** 이 항목 위에 헤어라인 — 묶음(두 단 차트의 단) 사이. */
  divider?: boolean;
}

export type TooltipIndicator = 'dot' | 'line' | 'dashed' | 'bar' | 'none';

// Recharts otherwise renders once with its -1×-1 sentinel before the first
// ResizeObserver callback, which produces a console warning in lazy routes.
export const CHART_INITIAL_DIMENSION = { width: 1, height: 1 } as const;

/* ── EveryUp 차트 스펙 (Grafana풍) ────────────────────────────────
 * 모든 recharts 차트는 아래 팩토리/상수를 사용한다. 개별 차트에서
 * 선 굵기·그리드·축 스타일을 다시 정의하지 말 것.
 * 규칙: 첫 선=강조색과 아래로 옅어지는 채움, 나머지는 회색 단계(아래 "선 단계"),
 *       monotoneX+둥근 캡, 얇은 1.5px 라인, 얕은 실선 그리드, medium 12px 눈금,
 *       숫자 시간축(정시 눈금·24시간제), 수집 공백은 선을 끊는다, 애니메이션 없음.
 *       통계: 단일 시리즈는 카드 제목 옆 ChartSummary, 다중 시리즈는 ChartStatsLegend. */

/** 배포선. 강조색은 첫 선 몫이라 중립색이다(§1.6). */
export const DEPLOY_COLOR = 'var(--text-muted)';

/* ── 선 단계 (DESIGN.md §1.6) ─────────────────────────────────────
 * 그래프마다 첫 선은 강조색이고 아래를 옅게 채운다. 나머지는 중립색 단계다. 화면 코드는 색·굵기를 정하지 않고 단계만 고른다:
 *   <Line {...tierLine('lead', theme)} dataKey="cpu" />          첫 선
 *   <Line {...tierLine('hero', theme)} dataKey="p95" />          화면의 주인공 차트에서만: 2px와 번짐(HeroGlow)
 *   <Line {...tierLine(compareTier(i), theme)} dataKey={key} />  i번째 비교 선(0부터): 1단 → 2단 → 3단 → 나머지 묶음
 *   ends={[{ id, text, points, ...tierLabel('lead') }]}           선 끝 이름표(첫 선만 text 글자, 견본은 같은 선 모양)
 * 채움은 `areaGradient(id)`와 `<Area {...areaProps(id)} />`다. 기준을 넘어 선이 상태색으로 바뀌어도 채움은 강조색 그대로다.
 * 색은 토큰(var())이라 SVG 속성과 인라인 스타일이 그대로 푼다. 테마가 바뀌어도 차트를 다시 그리지 않는다. */
export type LineTier = 'hero' | 'lead' | 1 | 2 | 3 | 'past' | 'rest';

const TIERS: Record<LineTier, { color: string; width: number; dash?: string }> = {
  hero: { color: 'var(--accent)', width: 2 },
  lead: { color: 'var(--accent)', width: 1.5 },
  1: { color: 'var(--text-faint)', width: 1.5, dash: '6 3' },
  2: { color: 'var(--text-muted)', width: 1.5 },
  3: { color: 'var(--text-faint)', width: 1.5 },
  // 지난주 같은 시간. 1단의 파선과 갈리게 촘촘하고, 혼자인 값은 고리로 찍는다(lineDot hollow).
  past: { color: 'var(--text-faint)', width: 1.5, dash: '2 3' },
  rest: { color: 'color-mix(in oklab, var(--text-faint) 50%, transparent)', width: 1 },
};

/** 단계의 색·굵기·파선. 툴팁 견본(`indicator`·`dash`)이나 막대처럼 Line이 아닌 곳에서 쓴다. */
export const tierStyle = (tier: LineTier, dash?: string) => ({ ...TIERS[tier], dash: dash ?? TIERS[tier].dash });

/** index번째(0부터) 비교 선의 단계 — 셋째까지 1~3단, 넷째부터는 나머지 묶음(이름표 `그 밖 N개` 하나). */
export const compareTier = (index: number): LineTier => (index < 3 ? ((index + 1) as 1 | 2 | 3) : 'rest');

/** 모든 시리즈에 이름을 다는 차트(메트릭 상세)의 rank번째(0부터) 선. 단계가 다 떨어진 다섯째부터는 선 모양으로 가른다. */
const EXTRA_DASHES = ['2 2', '8 3 2 3'];
export const seriesStyle = (rank: number) => rank === 0 ? tierStyle('lead')
  : rank <= 3 ? tierStyle(compareTier(rank - 1)) : tierStyle(2, EXTRA_DASHES[(rank - 4) % EXTRA_DASHES.length]);

/** 단계별 `<Line>` 속성. `lineProps`에 단계의 색·굵기·파선을 얹는다. */
export function tierLine(tier: LineTier, theme: ChartTheme, dash?: string) {
  const { color, width, dash: d } = tierStyle(tier, dash);
  return { ...lineProps(color, theme), strokeWidth: width, strokeDasharray: d };
}

/** 선 끝 이름표(`EndLabel`)의 글자색과 견본. 첫 선만 `text`, 나머지는 `text-muted`(둘 다 500). */
export function tierLabel(tier: LineTier, dash?: string) {
  const { color, dash: d } = tierStyle(tier, dash);
  return { tone: tier === 'hero' || tier === 'lead' ? 'strong' : 'muted', swatch: { color, dash: d } } as const;
}

/** 고른 구간(`ReferenceArea`) — `text` 8% 채움 + 1px `control-border`. 강조색이 아니다(§1.6). */
export const SELECTED_AREA = { fill: 'var(--text)', fillOpacity: 0.08, stroke: 'var(--control-border)', strokeWidth: 1 } as const;

/** 차트 높이는 두 가지뿐 — 일반 차트, 그리고 목록 위에 붙는 막대 띠(로그 발생량). */
export const CHART_HEIGHT = 220;
export const CHART_STRIP_HEIGHT = 120;

/* 축이 있는 차트의 여백. niceYAxis는 맨 위 눈금을 도메인 최대값에 두므로 그 라벨이 플롯 위 끝에
 * 걸린다 — 위 여백이 4px이면 12px 라벨의 윗부분이 잘렸다. */
export const CHART_MARGIN = { top: 8, right: 8, left: 0, bottom: 0 } as const;

/** 차트 카드 공통 클래스: 카드 면(surface-card, 반경 16, DESIGN.md §1.8·§3.1). 패딩(p-4 sm:p-5)은 소비처에서 붙인다. */
export const chartCardClass = 'surface-card';

export function gridProps(theme: ChartTheme) {
  return { stroke: theme.gridColor, strokeOpacity: 0.55, vertical: false } as const;
}

/* 눈금: 12px를 rem으로 둬 글자 크기 설정을 따르고, 숫자는 고정폭(tabular-nums)이라 갱신 때 눈금 글자가 흔들리지 않는다. */
const tickStyle = (theme: ChartTheme) => ({ fill: theme.tickColor, fontSize: '0.75rem', fontWeight: 500, className: 'tabular-nums' });

export function xAxisProps(theme: ChartTheme) {
  return {
    tick: tickStyle(theme),
    tickLine: false,
    axisLine: false,
    tickMargin: 8,
    interval: 'preserveStartEnd',
  } as const;
}

export function yAxisProps(theme: ChartTheme, width = 44) {
  return {
    tick: tickStyle(theme),
    tickLine: false,
    axisLine: false,
    width,
  } as const;
}

export function tooltipCursor(theme: ChartTheme) {
  return { stroke: theme.gridColor, strokeWidth: 1, strokeDasharray: '4 4' } as const;
}

/* monotoneX는 모든 표본점을 정확히 지나고 점 사이에서 위아래로 튀어나가지 않는다 — 값은 그대로
 * 두고 모서리만 둥글린다. 직선(linear)은 30분 간격 같은 성긴 표본에서 각진 꺾은선이 되어
 * 조잡해 보였다(2026-09-24 되돌림).
 * connectNulls를 끄는 것은 splitGaps가 넣은 빈 행에서 선을 끊기 위해서다. */
export function lineProps(color: string, theme: ChartTheme) {
  return {
    type: 'monotoneX',
    stroke: color,
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    dot: false,
    // 링은 표면색 — 흰색 고정이면 다크 카드 위에서 흰 테가 번쩍인다.
    activeDot: { r: 4, stroke: theme.surfaceColor, strokeWidth: 2, fill: color },
    connectNulls: false,
    isAnimationActive: false,
  } as const;
}

/**
 * 라인 아래 채움 — 선은 별도 Line으로 그린다. 위에서 바닥으로 옅어진다(`areaGradient`와 짝):
 * 평면 채움은 값이 높을수록 차트 전체를 덮는 파란 판이 됐다. 차트마다 첫 선에만 쓴다: 겹치면 탁해진다.
 */
export function areaProps(gradientId: string) {
  return {
    type: 'monotoneX',
    stroke: 'none',
    fill: `url(#${gradientId})`,
    // 채움은 장식이다 — 툴팁 행은 같은 dataKey의 Line이 이름과 함께 낸다.
    tooltipType: 'none',
    activeDot: false,
    connectNulls: false,
    isAnimationActive: false,
  } as const;
}

const CHART_THEME: ChartTheme = {
  gridColor: 'var(--border)',
  tickColor: 'var(--text-muted)',
  // 차트가 놓이는 카드 면. 누적 막대 사이 틈과 활성 점 테두리가 카드와 같은 색이어야 틈으로 보인다.
  surfaceColor: 'var(--chart-surface, var(--card))',
  errorColor: 'var(--crit)',
  warnColor: 'var(--attn)',
};

export function getChartTheme(): ChartTheme {
  return CHART_THEME;
}

/** 차트 색 — 값이 var()라 테마 전환에 다시 그릴 필요가 없다. 컴포넌트에서 쓰는 이름으로 남긴다. */
export function useChartTheme(): ChartTheme {
  return CHART_THEME;
}

/* ── Y축: nice tick ─────────────────────────────────────────────
 * 최댓값만 보고 1·2·2.5·5×10ⁿ 간격을 고른다 — 0·25·50·75·100, 0·10·20·30.
 * recharts 기본 눈금은 도메인을 균등 분할해 0·8.75·17.5·26.25·35 같은 값이 나온다.
 * `integer`면 간격이 정수다(1·2·5×10ⁿ, 최소 1): 요청 1건 축이 0·0.25·0.50·0.75·1이 되어 0.25건을 센 것처럼 보였다. */
export function niceTicks(max: number, count = 4, integer = false): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const candidates = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).filter((s) => !integer || Number.isInteger(s));
  const step = Math.max(integer ? 1 : 0, candidates.find((s) => s >= raw) ?? 10 * magnitude);
  const steps = Math.ceil(max / step - 1e-9);
  return Array.from({ length: steps + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/** 바이트 축의 눈금. 1024로 나누는 단위라 2의 거듭제곱 간격이다: 779 MB의 위 눈금이 1,000 MB가 아니라 1 GB다. */
export function byteTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const step = 2 ** Math.ceil(Math.log2(max / count) - 1e-9);
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step);
}
export const isByteUnit = (unit = '') => /^[KMGT]?B(\/s)?$/.test(unit);

/** 세는 단위 — 값이 늘 정수라 눈금도 정수만 쓴다. 단위를 받는 쪽(niceYAxis)이 고르므로 호출부는 단위만 넘긴다. */
const COUNT_UNITS = new Set(['건', '개', '회']);

/** YAxis에 스프레드 — `<YAxis {...yAxisProps(theme)} {...niceYAxis(max, '건')} />`. 건수 축은 단위를 넘겨 정수 눈금을 쓴다. */
export function niceYAxis(max: number, unit?: string) {
  const ticks = isByteUnit(unit) ? byteTicks(max) : niceTicks(max, 4, unit !== undefined && COUNT_UNITS.has(unit));
  return { domain: [0, ticks[ticks.length - 1]] as [number, number], ticks, interval: 0 } as const;
}

/**
 * 선에 점을 찍을 자리. 앞뒤가 비어 선이 생기지 않는 값은 `isolated`(점이 없으면 아무것도 보이지 않는다),
 * 마지막 값은 `last`(지금 값이 어디인지). 나머지는 null이다.
 */
export function lineDots(values: (number | null | undefined)[]): ('isolated' | 'last' | null)[] {
  const has = (i: number) => values[i] !== null && values[i] !== undefined;
  let last = -1;
  values.forEach((_, i) => { if (has(i)) last = i; });
  return values.map((_, i) => !has(i) ? null : !has(i - 1) && !has(i + 1) ? 'isolated' : i === last ? 'last' : null);
}

/**
 * recharts Line의 `dot` — 혼자 떨어진 값(`lineDots`)에 점을 찍는다. 이것이 없으면 값이 하나뿐인 p95·지난주 선이 아예 보이지 않았다.
 * `stub`이면 혼자인 점 왼쪽에 짧은 수평선을 붙여 작은 칸(스파크라인)에서도 선으로 읽히게 하고, `last`면 마지막 값에도 점을 찍는다.
 * `hollow`는 고리다(지난주 선): 같은 자리의 지금 값 점을 가리지 않는다.
 */
export function lineDot(color: string, values: (number | null | undefined)[], { stub = false, last = false, hollow = false } = {}) {
  const kinds = lineDots(values);
  return ({ cx, cy, index }: { cx?: number; cy?: number; index?: number }) => {
    const kind = index === undefined ? null : kinds[index];
    if (!kind || (kind === 'last' && !last) || cx === undefined || cy === undefined) return createElement('g', { key: index });
    return createElement('g', { key: index },
      stub && kind === 'isolated' && createElement('line', { x1: Math.max(0, cx - 8), x2: cx, y1: cy, y2: cy, stroke: color, strokeWidth: 1.5, strokeLinecap: 'round' }),
      createElement('circle', hollow ? { cx, cy, r: 4, fill: 'none', stroke: color, strokeWidth: 1.5 } : { cx, cy, r: 2.5, fill: color }));
  };
}

/* ── X축: 숫자 시간축 ───────────────────────────────────────────
 * 문자열 라벨(카테고리) 축은 행을 균등 간격으로 늘어놓는다. 그러면 수집이 끊긴 구간이
 * 이어 붙어 사라지고, 눈금이 14:21처럼 첫 행 시각에 끌려간다. 행에 `t`(epoch ms)를
 * 두고 시간 스케일로 그린다. */
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 7200, 10_080, 20_160, 43_200].map((m) => m * MINUTE);

/** 분기가 넘으면 달마다, 달을 넘으면 1일과 15일마다 눈금을 둔다. 날 수로 나누면 `3/8, 5/7, 7/6`처럼 읽기 어려운 날짜가 된다. */
const MONTH_TICKS = 40 * DAY;
const MONTH_ONLY_TICKS = 120 * DAY;

/** 현지 시각의 정시·정분에 맞춘 눈금 — 8개 이하(달마다 두는 눈금은 13개까지). */
export function timeTicks(from: number, to: number): number[] {
  if (to - from > MONTH_TICKS) {
    const first = new Date(from);
    return Array.from({ length: 30 }, (_, i) => new Date(first.getFullYear(), first.getMonth() + Math.floor(i / 2), i % 2 ? 15 : 1).getTime())
      .filter((t, i) => t >= from && t <= to && (i % 2 === 0 || to - from <= MONTH_ONLY_TICKS));
  }
  const step = TICK_STEPS.find((s) => (to - from) / s <= 8) ?? TICK_STEPS[TICK_STEPS.length - 1];
  // ponytail: 시작 시각의 UTC 오프셋 하나로 정렬한다 — 범위 안에서 DST가 바뀌면 한 시간 어긋난다.
  const local = -new Date(from).getTimezoneOffset() * MINUTE;
  const ticks: number[] = [];
  for (let t = Math.ceil((from + local) / step) * step - local; t <= to; t += step) ticks.push(t);
  return ticks;
}

const TICK_FORMAT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
export const formatTimeTick = (t: number) => new Date(t).toLocaleTimeString('ko-KR', TICK_FORMAT);
/** 툴팁 제목 — "9월 24일 (목) 18:31". 24시간 범위는 자정을 넘기므로 날짜가 있어야 한다. */
export const formatTimeLabel = (t: number) =>
  new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', ...TICK_FORMAT });
/** 하루가 넘는 창의 시각에는 날짜가 있어야 한다: 축은 자정마다 `12/31`, 이름표와 커서는 `12월 31일 21:51`이다. */
const longWindow = ([from, to]: readonly [number, number]) => to - from > DAY;
export const formatAxisTime = (t: number, window: readonly [number, number]) => {
  const date = new Date(t);
  if (window[1] - window[0] > MONTH_ONLY_TICKS) return `${date.getMonth() + 1}월`;
  return longWindow(window) && date.getHours() === 0 && date.getMinutes() === 0 ? `${date.getMonth() + 1}/${date.getDate()}` : formatTimeTick(t);
};
export const formatTimeIn = (t: number, window: readonly [number, number]) => longWindow(window)
  ? new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', ...TICK_FORMAT }) : formatTimeTick(t);

/** 시간축 XAxis — 데이터 행의 `t`를 쓴다. domain은 조회한 창([from, to])이다. */
/** 눈금 글자의 가운데가 플롯 끝에서 이만큼(px) 안이면 글자 반쪽(`21:00` 약 34px)이 플롯 밖으로 나간다. */
const EDGE_TICK_PX = 20;

/**
 * 시간 눈금을 그릴 자리가 있는가. 플롯 끝에 걸리는 눈금은 그리지 않는다: 가운데 정렬이면 잘리고(`21:0`), 글자를 안쪽으로 밀면
 * 그 눈금만 옆 눈금과 가까워 간격이 고르지 않았다(120px 추세의 17:00 · 19:00이 55px, 19:00 · 21:00이 71px). 위치는 눈금 시각과
 * 축 폭으로 계산한다(recharts가 눈금 함수에 넘기는 x는 눈금 자리이고 축의 시작은 넘기지 않는다).
 */
export function tickFits(t: number, [from, to]: [number, number], width: number): boolean {
  if (!(to > from) || !(width > 0)) return true;
  const ratio = (t - from) / (to - from);
  return Math.min(ratio, 1 - ratio) * width >= EDGE_TICK_PX;
}

interface TimeTickProps { x?: number | string; y?: number | string; width?: number | string; payload: { value: unknown } }

export function timeXAxisProps(theme: ChartTheme, [from, to]: [number, number]) {
  const style = tickStyle(theme);
  return {
    ...xAxisProps(theme),
    // 모든 시간 축(API 요청·메트릭·인프라·업타임·로그)이 이 눈금을 쓴다. 끝에 걸리는 눈금은 뺀다(tickFits).
    tick: ({ x, y, width, payload }: TimeTickProps) => !tickFits(Number(payload.value), [from, to], Number(width)) ? createElement('g') : createElement('text', {
      x, y, dy: '0.71em', textAnchor: 'middle', ...style,
      // recharts 기본 눈금(Text)과 같은 이름이라 눈금을 찾는 검사와 스타일이 그대로 통한다.
      className: `recharts-cartesian-axis-tick-value ${style.className}`,
    }, formatAxisTime(Number(payload.value), [from, to])),
    dataKey: 't',
    type: 'number',
    scale: 'time',
    domain: [from, to],
    // 창 밖 데이터는 잘라낸다 — 도메인을 데이터에 맞춰 늘리면 눈금(창 기준)이 한쪽으로 몰린다.
    allowDataOverflow: true,
    ticks: timeTicks(from, to),
    // 좁은 차트(휴대폰)에서는 이름 사이가 24px보다 좁아지면 같은 간격으로 건너뛴다(17:00·19:00·21:00).
    // 390px 인프라 차트에서 6개(17:00~22:00)가 붙어 있었다. preserveStartEnd는 끝을 남겨 간격이 고르지 않았다(19:00·22:00).
    // 넓은 카드(1440px 2열, 간격 약 39px)는 그대로 6개다.
    interval: 'equidistantPreserveStart',
    minTickGap: 24,
    tickFormatter: (t: number) => formatAxisTime(t, [from, to]),
  } as const;
}

export function medianStep(times: number[]): number {
  const diffs = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)] ?? 0;
}

/**
 * 조회 창 안의 수집 공백 — 창 시작 → 첫 표본, 표본 사이(`splitGaps`와 같은 2배 기준), 마지막 표본 → 창 끝.
 * 축은 창 그대로 두고 이 구간에 음영과 이름표를 단다(0으로 채우거나 축을 줄이지 않는다).
 */
export function windowGaps(times: number[], [from, to]: [number, number]): [number, number][] {
  if (times.length === 0) return [[from, to]];
  // 표본이 하나면 간격을 모른다 — 창의 1/60(6시간이면 6분)을 평소 간격으로 본다.
  const step = medianStep(times) || (to - from) / 60;
  // 수집 주기가 섞이면(최근 1분, 이전 5분) 중앙값이 짧은 쪽이라 긴 주기 전체가 공백으로 칠해졌다. 창의 2% 미만은 공백으로 보지 않는다.
  const minGap = Math.max(2 * step, (to - from) / 50);
  const edges = [from, ...times, to];
  const gaps: [number, number][] = [];
  edges.forEach((t, i) => {
    if (i > 0 && t - edges[i - 1] > minGap) gaps.push([Math.max(from, edges[i - 1]), Math.min(to, t)]);
  });
  return gaps.filter(([a, b]) => b > a);
}

/**
 * 수집 공백 — 간격이 평소(중앙값)의 2배를 넘는 곳에 값 없는 행을 넣어 선을 끊고, 그 구간을 돌려준다.
 * `stepMs`는 서버가 측정값을 줄인 구간의 길이다. 줄인 점은 간격이 고르지 않아 중앙값이 이보다 짧을 수 있다.
 */
export function splitGaps<T extends { t: number }>(rows: T[], stepMs = 0) {
  const step = Math.max(stepMs, medianStep(rows.map((r) => r.t)));
  const out: (T | { t: number })[] = [];
  const gaps: [number, number][] = [];
  rows.forEach((row, i) => {
    const prev = rows[i - 1];
    if (prev && step > 0 && row.t - prev.t > 2 * step) {
      out.push({ t: prev.t + step });
      gaps.push([prev.t, row.t]);
    }
    out.push(row);
  });
  return { rows: out, gaps };
}

/** 빈 버킷 채우기 — 서버는 데이터가 있는 버킷만 준다. 건수 차트에서 비어 있는 버킷은 "0건"이지 "모름"이 아니다. */
export function fillBuckets<T extends { t: number }>(rows: T[], [from, to]: [number, number], step: number, empty: (t: number) => T): T[] {
  // 서버 버킷은 폭의 배수에 정렬돼 있다 — 슬롯으로 내려 맞추면 정렬되지 않은 입력에도 어긋나지 않는다.
  const bySlot = new Map(rows.map((row) => [Math.floor(row.t / step) * step, row]));
  const out: T[] = [];
  for (let t = Math.floor(from / step) * step; t < to; t += step) {
    const row = bySlot.get(t);
    out.push(row ? { ...row, t } : empty(t));
  }
  return out;
}

/** ticks를 넘기면 한 축의 눈금을 같은 소수 자릿수로 쓴다(`0 · 0.5 · 1.0 · 1.5`). 0은 언제나 `0`이다. */
export function formatAxisValue(value: number, unit?: string, ticks: readonly number[] = []): string {
  const digits = Math.max(0, ...ticks.map((tick) => String(tick).split('.')[1]?.length ?? 0));
  if (digits > 0 && value !== 0 && Math.abs(value) < 1000) return value.toFixed(digits);
  if (unit === '%') return String(Math.round(value));
  // 네 자리까지는 그대로 쓴다(`1,000`). `1.0k`는 단위 옆에서 `1.0k ms`·`1.0k KB/s`처럼 단위가 둘인 것으로 읽혔다.
  if (Math.abs(value) >= 10_000) return `${(value / 1000).toFixed(Number.isInteger(value / 1000) ? 0 : 1)}k`;
  if (Math.abs(value) >= 1000) return Math.round(value).toLocaleString('en-US');
  // nice tick은 대부분 정수다 — 0을 "0.00", 2를 "2.0"으로 쓰지 않는다.
  if (Number.isInteger(value)) return String(value);
  if (Math.abs(value) >= 100) return String(Math.round(value));
  if (Math.abs(value) >= 10) return value.toFixed(0);
  if (Math.abs(value) >= 1) return value.toFixed(1);
  return value.toFixed(2);
}

export function formatMetricValue(value: number): string {
  const magnitude = Math.abs(value);
  if (magnitude >= 100) return Math.round(value).toLocaleString('en-US');
  if (magnitude >= 10) return value.toFixed(1);
  if (magnitude > 0 && magnitude < 0.01) return Number(value.toPrecision(2)).toString();
  return value.toFixed(2);
}

/**
 * 한 화면(차트 하나)에 함께 놓이는 값으로 서식을 고른다. 모두 정수면(건수·개수) 어디서나 정수이고(`20건`이 자리에 따라 `20.0건`이 되지 않는다),
 * 실수가 섞이면 가장 큰 값에 맞춘 한 자릿수를 이름표·표·툴팁·임계선이 함께 쓴다. 정수 차트의 평균은 소수일 수 있어 formatMetricValue를 쓴다.
 */
export function metricValueFormatter(values: readonly number[]): (value: number) => string {
  const finite = values.filter(Number.isFinite);
  if (finite.every(Number.isInteger)) return (value) => Number.isInteger(value) ? value.toLocaleString('en-US') : formatMetricValue(value);
  const max = finite.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
  const digits = max >= 100 ? 0 : max >= 10 ? 1 : 2;
  const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  // 이 자릿수로 0이 되는 작은 값은 0으로 보이지 않게 자기 서식을 쓴다.
  return (value) => value !== 0 && Math.abs(value) < 0.5 / 10 ** digits ? formatMetricValue(value) : format.format(value);
}

/* ── OTel 단위 → 표시 단위 ─────────────────────────────────────
 * OTel은 UCUM 기본 단위로 보낸다 — 시간은 s, 크기는 By. 그대로 그리면 0.05s 같은 소수가 되고,
 * 바이트는 10진 nice tick을 2진으로 찍어 95.4MB · 190.7MB 눈금이 된다. 값에 factor를 먼저 곱한 뒤
 * 눈금·통계·툴팁을 모두 표시 단위로 계산한다. */
// 바이트는 1024로 나눈다. 반올림해 1,024가 되면 다음 단위다(containerUsage의 memoryFigure, 백엔드 plain.go와 같다).
const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

const EVENT_COUNTS = /^(request|message|job|command|event|error|call|operation|record|packet|span|log|task|retry|batch)s?$/;

export function metricDisplayUnit(unit: string, max: number): { unit: string; factor: number } {
  const bytes = /^By(\/s)?$/.exec(unit);
  if (bytes) {
    let i = 0;
    while (i < BYTE_UNITS.length - 1 && Math.round(max / 1024 ** i) >= 1024) i++;
    return { unit: BYTE_UNITS[i] + (bytes[1] ?? ''), factor: 1024 ** -i };
  }
  if (unit === 's' && max < 1) return { unit: 'ms', factor: 1000 };
  if (unit === 'ms' && max >= 1000) return { unit: 's', factor: 0.001 };
  // "1"은 무차원이다. 값이 0~1이면 비율(`process.cpu.utilization` 0.39)이라 %로 바꾼다(39%, 기준 90%). 1을 넘으면 그냥 수다.
  // {message} 같은 중괄호는 UCUM 주석이고 무엇을 센 개수다 — 한국어 세는 말로 바꾼다.
  // 일어난 일(요청·메시지·작업)은 `건`, 놓여 있는 것(연결·스레드)은 `개`다. 이전에는 둘 다 지워 `260`처럼 숫자만 남았다.
  if (unit === '1') return max <= 1 ? { unit: '%', factor: 100 } : { unit: '', factor: 1 };
  if (unit === '{cpu}') return { unit: '코어', factor: 1 };
  const counted = /^\{(.*)\}$/.exec(unit);
  if (counted) return { unit: EVENT_COUNTS.test(counted[1]) ? '건' : '개', factor: 1 };
  return { unit, factor: 1 };
}
