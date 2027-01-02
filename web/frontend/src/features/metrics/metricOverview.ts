import type { StatusMark, StatusTone } from '../../components/common';
import { byteTicks, isByteUnit, niceTicks, splitGaps, windowGaps } from '../../components/charts/chartTheme';
import type { ChartIncident } from '../../components/charts/incidentSpans';
import type { AgentEvent, AgentIncident, AlertRule, AgentServiceFlat, ContainerUsageLine, OtelMetricHealth, OtelMetricName } from '../../services/api';
import { cpuFigure, limitSize, memoryBasis, memoryFigure, memoryLimitText, nearLimit } from '../docker/containerUsage';
import { containerTone, deployEvent } from '../docker/containerValues';
import { CONTAINER_CPU, CONTAINER_MEMORY, axisText, breachText, brokenRule, buildMetric, bytesText, metricFormat, metricHead, metricTotals, thresholdText, type Row } from './metricFigure';
import { metricHealthCollection, metricIdentity, metricStopped, metricTitle, orderMetrics } from './metricPresentation';
import { withUnit } from '../../utils/incidentFormat';
import { MAX_METRIC_SERIES, breakAtGaps, pointIdentity } from './metricSeries';
import { exceeds, type MetricJudgement } from './metricStatus';
import type { MetricRead } from './useMetricRead';

/*
 * 메트릭 탭(DESIGN.md §4.2 메트릭 탐색): 어느 대상을 위에 크게 둘지, 그 안에서 무엇을 크게 그릴지, 칸마다 어떤 수치와
 * 선인지 정한다. 그리기는 MetricsOverview가 맡는다.
 */

/** 큰 패널은 둘까지다. 셋째 문제부터는 정상보다 위에 줄로 둔다. */
export const MAX_PANELS = 2;
/** 칸이 작아 이만큼은 검색 없이 훑는다. */
export const MAX_UNSEARCHED_CELLS = 30;
/** 패널 오른쪽에 두는 메트릭 수. 넷까지는 모두 오른쪽이고, 더 많으면 셋만 두고 나머지는 패널 아래의 칸이다(아래에 하나만 남지 않는다). */
export const sideCount = (rest: number) => rest <= 4 ? rest : 3;

/** 문제의 등급. 작을수록 위다: 컨테이너 장애 → 알림 기준 초과 → 메모리 한도 근접 → 문제 없음. */
export type Grade = 0 | 1 | 2 | 3;
export type CellTrouble = 'breach' | 'limit';

/** 칸 하나. meta는 펼칠 메트릭이다. */
export interface Cell {
  id: string; title: string; meta: Pick<OtelMetricName, 'metricName' | 'metricType' | 'unit' | 'description'>;
  /** 사용량 목록(getContainerUsage)으로 그리는 컨테이너 CPU·메모리. 없으면 앱이 보낸 메트릭이다. */
  usage?: 'cpu' | 'memory';
  trouble?: CellTrouble;
}

const cellOf = (meta: Cell['meta'], extra: Partial<Cell> = {}): Cell => ({ id: metricIdentity(meta as OtelMetricName), title: metricTitle(meta), meta, ...extra });
const PROCESS = /^process\./;

/**
 * 대상 하나의 칸: CPU → 메모리 → 고정한 메트릭 → 나머지(orderMetrics). 컨테이너의 CPU·메모리는 Docker Collector가 잰 값이고,
 * 컨테이너가 아닌 앱은 앱이 보낸 `process.*`가 그 자리다. 기준을 넘어도 칸의 순서는 바꾸지 않는다: 대상끼리 같은 자리를 견준다.
 */
export function overviewCells({ metrics, pins, usage, breached, memoryNear }: {
  metrics: OtelMetricName[]; pins: string[]; usage?: { cpu?: ContainerUsageLine; memory?: ContainerUsageLine };
  breached: (metric: OtelMetricName) => boolean; memoryNear: boolean;
}): Cell[] {
  const own = (metricName: string) => metrics.find(metric => metric.metricName === metricName);
  const trouble = (metric?: OtelMetricName): CellTrouble | undefined => metric && breached(metric) ? 'breach' : undefined;
  const lead: Cell[] = [];
  if (usage?.cpu) lead.push(cellOf({ metricName: CONTAINER_CPU, metricType: 'gauge', unit: '{cpu}' }, { usage: 'cpu', trouble: trouble(own(CONTAINER_CPU)) }));
  if (usage?.memory) lead.push(cellOf({ metricName: CONTAINER_MEMORY, metricType: 'gauge', unit: 'By' }, { usage: 'memory', trouble: trouble(own(CONTAINER_MEMORY)) ?? (memoryNear ? 'limit' : undefined) }));
  const rest = orderMetrics(metrics.filter(({ metricName }) => metricName !== CONTAINER_CPU && metricName !== CONTAINER_MEMORY).map(metric => ({ ...metric, breached: false })), () => 0, pins);
  const first = lead.length ? [] : [/cpu/, /memory/].flatMap(kind => rest.find(({ metricName }) => PROCESS.test(metricName) && kind.test(metricName)) ?? []);
  return [...lead, ...[...first, ...rest.filter(metric => !first.includes(metric))].map(metric => cellOf(metric, { trouble: trouble(metrics.find(item => metricIdentity(item) === metricIdentity(metric))) }))];
}

const API_DURATION = /^http\.server\..*duration/;
/** 패널에서 크게 그릴 칸: 기준을 넘은 메트릭 → 한도에 가까운 메모리 → (문제가 없으면) API 응답 시간 → 메모리 → 첫 메트릭. */
export const mainCell = (cells: Cell[], grade: Grade): Cell | undefined =>
  cells.find(cell => cell.trouble === 'breach') ?? cells.find(cell => cell.trouble === 'limit')
  ?? (grade === 3 ? cells.find(({ meta }) => API_DURATION.test(meta.metricName)) : undefined)
  ?? cells.find(cell => cell.usage === 'memory') ?? cells.find(({ meta }) => PROCESS.test(meta.metricName) && /memory/.test(meta.metricName)) ?? cells[0];

export const gradeOf = (down: boolean, cells: Cell[]): Grade =>
  down ? 0 : cells.some(cell => cell.trouble === 'breach') ? 1 : cells.some(cell => cell.trouble === 'limit') ? 2 : 3;

/** 문제가 큰 대상부터. 같은 등급은 받은 순서 그대로다. 앞의 둘은 패널, 나머지는 줄이다. 메트릭이 있는 대상이 하나뿐이면 문제가 없어도 패널이다. */
export function arrange<T extends { grade: Grade; cells: unknown[] }>(targets: T[]): { panels: T[]; rows: T[] } {
  if (targets.length === 1 && targets[0].cells.length) return { panels: targets, rows: [] };
  const ordered = [...targets].sort((a, b) => a.grade - b.grade);
  const panels = ordered.filter(target => target.grade < 3).slice(0, MAX_PANELS);
  return { panels, rows: ordered.slice(panels.length) };
}

/** 줄의 열 수. 모든 줄이 같아야 같은 메트릭이 같은 자리에 온다. 메트릭이 가장 많은 대상에 맞춘다. */
export const columnCount = (counts: number[]) => Math.min(5, Math.max(2, ...counts));

/** 줄에 적는 지금 상태. 컨테이너 탭과 같은 판정(containerTone)이고, 정상이면 메트릭의 수신 상태를 본다. */
export function targetState({ service, health, active, recovered }: {
  service?: AgentServiceFlat; health: OtelMetricHealth | null; active: boolean; recovered: boolean;
}): { tone: StatusTone; label: string; mark?: StatusMark; lastAt?: string } | undefined {
  const tone = service && containerTone(service);
  if (tone === 'error') return { tone, label: '장애' };
  if (tone === 'warn') return { tone, label: '수신 끊김', lastAt: service!.observedAt };
  if (tone === 'idle') return service!.silenced ? { tone, label: '일시정지', mark: 'paused' } : { tone, label: '확인 대기' };
  if (health?.metrics.length || !service) {
    if (!health) return undefined;
    const { collection, receivedAt } = metricHealthCollection(health, active);
    if (collection.tone !== 'healthy') return { ...collection, lastAt: collection.label === '수신 끊김' ? receivedAt : undefined };
  }
  return recovered ? { tone: 'healthy', label: '복구', mark: 'recovered' } : { tone: 'healthy', label: '정상' };
}

// ── 칸의 수치와 선 ──

/** `v`가 가장 나쁜 시리즈다. 작은 그래프는 셋까지, 큰 그래프는 여섯까지 그린다. */
export const LINE_KEYS = ['v', 'v2', 'v3', 'v4', 'v5', 'v6'] as const;
export type PlotRow = { t: number } & Partial<Record<(typeof LINE_KEYS)[number], number>>;
const MINI_LINES = 3;

export interface CellFigure {
  value: string; unit: string;
  /** 지난 기간의 값이 무엇인가(`평균`, `최대`). */
  basis?: string;
  /** 선과 값이 무엇인가(`p95`, `합계`). */
  kind?: string;
  /** 값을 읽는 데 드는 한마디: `한도 1 GB의 95%`, `기준 200건 초과`, 가장 나쁜 시리즈의 이름. */
  note?: string;
  attn: boolean;
  /** 이 메트릭만 수신이 끊겼다. */
  stopped?: boolean;
  rows: PlotRow[]; labels: string[]; window: [number, number];
  /** 받은 값에 곱해 그린 값을 얻는 수. */ factor: number;
  /** 합계 메트릭의 값 표시. */ mode?: 'raw' | 'rate';
  /** 그린 값의 최댓값. */
  peak: number;
  /** 눈금을 1024 단위로 나눈다. */
  binary: boolean;
  /** 눈금의 글자(`4 GB`)와 값의 글자(`2.6 GB`). */
  axis: (value: number) => string; text: (value: number) => string;
  limit?: { value: number; label: string };
  /** 기준선. 기준값은 그린 단위다. */
  rules: { rule: AlertRule; label: string }[];
  /** 마지막으로 기준을 넘은 점. 지금 넘어 있으면 큰 수치가 말하므로 두지 않는다. */
  hit?: { t: number; value: number; label: string; rule?: AlertRule };
  /** 초당 증가량을 계산하지 못한 포인트 수(시리즈마다 첫 포인트는 빼고). */
  skipped?: number;
}

const spread = (rows: PlotRow[]) => rows.flatMap(row => LINE_KEYS.map(key => row[key])).filter((value): value is number => Number.isFinite(value));
const peakOf = (rows: PlotRow[]) => spread(rows).reduce((top, value) => Math.max(top, value), 0);

interface UsageOptions {
  kind: 'cpu' | 'memory'; line: ContainerUsageLine; from: number; step: number; window: [number, number]; past: boolean;
  cores: number; memoryTotal: number; memoryLimit?: number; rules: AlertRule[]; status?: MetricJudgement; trouble?: CellTrouble;
}
/** 컨테이너의 CPU·메모리 칸. 목록의 선은 구간마다 가장 큰 값이고, 마지막에 지금 값을 붙인다. */
export function usageFigure({ kind, line, from, step, window, past, cores, memoryTotal, memoryLimit, rules, status, trouble }: UsageOptions): CellFigure {
  const scale = kind === 'cpu' && cores > 0 ? 100 / cores : 1;
  const show = (raw: number) => kind === 'cpu' ? cpuFigure(raw, cores) : memoryFigure(raw);
  const rows: PlotRow[] = line.values.map((value, i) => ({ t: from + (i + 0.5) * step, v: value === null ? undefined : value * scale })).filter(row => row.t < window[1]);
  if (!past && line.now !== null) rows.push({ t: window[1], v: line.now * scale });
  const raw = past ? (trouble ? line.max : line.avg) ?? null : line.now;
  const broken = trouble === 'breach' ? brokenRule(status?.lead?.value ?? status?.hit?.value ?? raw ?? 0, rules) ?? rules[0] : undefined;
  const text = (value: number) => { const figure = show(value / scale); return withUnit(figure.value, figure.unit); };
  const meta = { metricName: kind === 'cpu' ? CONTAINER_CPU : CONTAINER_MEMORY, unit: kind === 'cpu' ? '{cpu}' : 'By' };
  const threshold = (rule: AlertRule) => kind === 'cpu'
    ? thresholdText(rule, meta, { unit: cores > 0 ? '%' : '코어', factor: scale }, value => value.toFixed(cores > 0 ? 1 : 2)) : { text: limitSize(rule.threshold), raw: undefined };
  return {
    ...(raw === null ? { value: '-', unit: '' } : show(raw)),
    basis: !past || raw === null ? undefined : trouble ? '최대' : '평균',
    note: broken ? breachText(broken, threshold(broken).text) : kind === 'memory' ? raw === null ? memoryLimit && memoryLimitText(memoryLimit) || undefined : memoryBasis(raw, memoryLimit, memoryTotal) : undefined,
    attn: trouble !== undefined,
    rows, labels: [kind === 'cpu' ? 'CPU' : '메모리'], window, factor: scale, peak: peakOf(rows), binary: kind === 'memory',
    axis: kind === 'memory' ? bytesText : value => cores > 0 ? `${Number(value.toFixed(2))}%` : `${Number(value.toFixed(2))}코어`, text,
    limit: kind === 'memory' && memoryLimit ? { value: memoryLimit, label: memoryLimitText(memoryLimit) } : undefined,
    rules: rules.map(rule => { const { text: label, raw: own } = threshold(rule); return { rule: { ...rule, threshold: rule.threshold * scale }, label: `기준 ${label}${own ? ` · ${own}` : ''}` }; }),
  };
}

/** 여러 시리즈의 합계 선. 시리즈마다 표본의 시각이 조금씩 달라 각자의 마지막 값을 더한다. */
function sumRows(chartData: Row[], keys: string[]): PlotRow[] {
  const last = new Map<string, number>();
  return chartData.flatMap(row => {
    for (const key of keys) if (Number.isFinite(row[key])) last.set(key, row[key]);
    return last.size === keys.length ? [{ t: row.t, v: [...last.values()].reduce((sum, value) => sum + value, 0) }] : [];
  });
}

/** 앱이 보낸 메트릭의 칸. 표본이 없으면 null이다. */
export function metricFigure({ meta, read, rules, status, trouble, now, cores = 0, memoryLimit, whole }: {
  meta: OtelMetricName; read: Pick<MetricRead, 'data' | 'displayedWindow'>; rules: AlertRule[]; status: MetricJudgement; trouble?: CellTrouble;
  /** 서버가 메트릭의 수신 시각을 잰 때. 지난 기간이면 없다. */ now?: number; cores?: number;
  /** 컨테이너의 메모리 한도(바이트). */ memoryLimit?: number;
  /** 큰 그래프: 시리즈를 합치지 않고 모두 그린다. `mode`는 고른 값 표시다(고르지 않았으면 null). */ whole?: { mode: 'raw' | 'rate' | null };
}): CellFigure | null {
  const points = read.data?.points;
  if (!points?.length) return null;
  const past = now === undefined;
  const window: [number, number] = [Date.parse(read.displayedWindow.from), Date.parse(read.displayedWindow.to)];
  // 규칙은 원본 값(분포면 평균)으로 판정한다. 기준을 넘은 메트릭은 그 값을 그려야 기준선과 선이 맞는다.
  const judged = trouble === 'breach';
  const built = buildMetric(points, meta, meta.metricType !== 'sum' ? 'raw' : whole?.mode ?? (judged ? 'raw' : 'rate'), { cores, mean: judged, auto: !whole?.mode });
  const { chartData, series, display } = built;
  const additive = meta.metricType === 'sum' && !judged;
  // 기준은 원본 값으로 적는다. 초당 증가량과 p95의 선에는 그을 기준이 없다.
  const raw = built.mode === 'raw' && built.stat !== 'p95';
  const { head, ranked } = metricHead(built, { additive, rules, status });
  if (!head) return null;
  const several = additive && series.length > 1;
  const summed = several && !whole;
  const lines = summed ? [] : ranked.slice(0, whole ? MAX_METRIC_SERIES : MINI_LINES).map(({ item }) => item);
  const rows: PlotRow[] = summed ? sumRows(chartData, ranked.map(({ item }) => item.key))
    : chartData.map(row => Object.fromEntries([['t', row.t], ...lines.map((item, i) => [LINE_KEYS[i], Number.isFinite(row[item.key]) ? row[item.key] : undefined])]) as unknown as PlotRow);
  const { format, figure } = metricFormat(meta, display, [...spread(rows), ...rules.map(rule => rule.threshold * display.factor)], cores);
  const totals = past ? metricTotals(chartData, ranked.map(({ item }) => item), additive) : undefined;
  const below = rules.length > 0 && rules.every(rule => rule.operator === 'lt' || rule.operator === 'lte');
  const value = !totals ? head.value : judged ? below ? totals.min : totals.max ?? totals.average : totals.average;
  const broken = judged ? brokenRule(status.lead?.value ?? status.hit?.value ?? value / display.factor, rules) ?? rules[0] : undefined;
  const stopped = now !== undefined && metricStopped(meta, now);
  // 눈금은 딱 떨어지는 수라 값의 자릿수를 따르지 않는다(`100 ms`, `0.5`).
  const tickFormat = (number: number) => Number(number.toFixed(2)).toLocaleString('en-US');
  const limit = memoryLimit && meta.metricName === CONTAINER_MEMORY ? { value: memoryLimit * display.factor, label: memoryLimitText(memoryLimit) } : undefined;
  const near = trouble === 'limit';
  const last = raw && whole && (past || status.rank !== 2) ? status.hit : undefined;
  const lastRule = last && rules.find(rule => exceeds(last.value, rule));
  const streams = whole ? new Set(points.map(pointIdentity)).size : 0;
  return {
    ...figure(value),
    basis: !past ? undefined : judged ? below ? '최소' : '최대' : '평균',
    kind: built.stat ?? (several ? '합계' : raw && meta.metricType === 'sum' && (judged || whole?.mode) ? '원본 값' : undefined),
    note: broken ? breachText(broken, thresholdText(broken, meta, display, format).text) : stopped ? '수신 끊김' : limit ? memoryBasis(value / display.factor, memoryLimit, 0) : lines.length > 1 && !several ? lines[0].label : undefined,
    attn: judged || near, stopped: stopped && !judged, limit,
    rows: withGaps(rows, window), labels: lines.length ? lines.map(line => lines.length > 1 ? line.label : metricTitle(meta)) : [metricTitle(meta)], window, factor: display.factor, mode: built.mode,
    peak: peakOf(rows), binary: isByteUnit(display.unit), axis: axisText(display.unit, display.factor, tickFormat),
    text: number => { const shown = figure(number); return withUnit(shown.value, shown.unit); },
    hit: last && { t: Math.min(Date.parse(last.createdAt), window[1]), value: last.value * display.factor, rule: lastRule,
      label: [series.length > 1 && series.find(item => item.signature === pointIdentity(last))?.label, withUnit(figure(last.value * display.factor).value, figure(last.value * display.factor).unit)].filter(Boolean).join(' ') },
    skipped: whole && Math.max(0, built.skippedRatePoints - streams),
    rules: (raw ? rules : []).map(rule => ({ rule: { ...rule, threshold: rule.threshold * display.factor }, label: `기준 ${thresholdText(rule, meta, display, format).text}` })),
  };
}

const withGaps = (rows: PlotRow[], window: [number, number]) => breakAtGaps(rows, windowGaps(rows.map(row => row.t), window));
/** 큰 그래프의 컨테이너 표본(getAgentServiceUsage)을 칸과 같은 단위의 행으로. 긴 기간은 구간의 최대다. */
export const usageRows = (samples: [t: number, value: number, max?: number][], scale: number, step: number): PlotRow[] =>
  splitGaps(samples.map(([t, value, max]) => ({ t, v: (max ?? value) * scale })), step).rows;

/** 세로축. 선이 한도의 절반을 넘으면 한도가 맨 위 눈금이다. 그보다 낮으면 선이 바닥에 붙어 보이므로 값에 맞춘다. */
export function plotScale({ peak, binary, limit }: Pick<CellFigure, 'peak' | 'binary' | 'limit'>, count: number): { ticks: number[]; yMax: number; limit?: { value: number; label: string } } {
  if (limit && peak >= limit.value / 2) return { ticks: [0, limit.value / 2, limit.value], yMax: Math.max(limit.value, peak) * 1.06, limit };
  const ticks = binary ? byteTicks(peak, count) : niceTicks(peak, count);
  return { ticks, yMax: ticks[ticks.length - 1] };
}

/** 재시작 이름표: 첫 개만 `재시작 11:32`, 나머지는 시각만. 가까이 붙은 재시작(기간의 1/120 안)은 선 하나다. */
export function restartMarks(times: number[], [from, to]: [number, number], clock: (t: number) => string) {
  const kept = times.filter(t => t >= from && t <= to).sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1] >= (to - from) / 120);
  return kept.map((t, i) => ({ t, label: i ? clock(t) : `재시작 ${clock(t)}` }));
}

/** 진행 중인 장애의 구간. 컨테이너 목록이 이미 준 시간(outageSec)으로 계산한다. */
export const ongoingOutage = (service: Pick<AgentServiceFlat, 'outageSec' | 'name'>, to: number): ChartIncident[] =>
  service.outageSec ? [{ id: 'now', name: service.name, startedAt: new Date(to - service.outageSec * 1000).toISOString() }] : [];

/** 이 컨테이너가 다시 시작된 시각(getAgentDeploys). */
export const restartTimes = (events: AgentEvent[], key?: string) =>
  events.filter(event => event.targetKey === key && deployEvent(event).label === '재시작').map(event => Date.parse(event.time));
/** 그래프에 띠로 그릴 장애. 최근이면 진행 중인 장애, 지난 기간이면 그동안의 장애다. */
export const outagesOf = (service: AgentServiceFlat | undefined, past: boolean, incidents: AgentIncident[] | null, to: number): ChartIncident[] =>
  !service ? [] : past ? (incidents ?? []).filter(incident => incident.key === service.key).map(incident => ({ id: incident.startedAt, name: incident.serviceName, startedAt: incident.startedAt, endedAt: incident.endedAt }))
    : containerTone(service) === 'error' ? ongoingOutage(service, to) : [];

export const usageNear = (line: ContainerUsageLine | undefined, limit: number | undefined, past: boolean) => nearLimit(past ? line?.max : line?.now, limit);
