import { isByteUnit, metricDisplayUnit, metricValueFormatter } from '../../components/charts/chartTheme';
import type { AlertRule, OtelMetricName, OtelMetricPoint } from '../../services/api';
import { withUnit } from '../../utils/incidentFormat';
import { cpuFigure, memoryFigure, type Figure } from '../docker/containerUsage';
import { buildMetricSeries, pointIdentity } from './metricSeries';
import { exceeds, worstOf, type MetricJudgement } from './metricStatus';

// 메트릭 하나의 선과 대표 수치. 메트릭 카드(MetricChart)와 큰 그래프·서버 전체 보기(metricOverview)가 같은 계산을 쓴다.

export type Row = { t: number } & Record<string, number>;
export const hasFinite = (chartData: Row[], series: { key: string }[]) => chartData.some(row => series.some(item => Number.isFinite(row[item.key])));
const lastRow = (chartData: Row[], key: string) => {
  for (let i = chartData.length - 1; i >= 0; i--) if (Number.isFinite(chartData[i][key])) return chartData[i];
  return undefined;
};

/** Docker Collector가 모으는 컨테이너의 CPU(코어 수)와 메모리(바이트). 컨테이너 탭·인프라 탭과 같은 단위와 자릿수로 보인다. */
export const CONTAINER_CPU = 'container.cpu.usage';
export const CONTAINER_MEMORY = 'container.memory.usage';

interface BuildOptions {
  /** 증가량을 계산할 수 없는 합계(증감 카운터, 시작 시각이 없는 값)는 원본 값으로 그린다. */
  auto?: boolean;
  /** 서버의 코어 수. 컨테이너 CPU를 서버 전체 대비 비율로 바꾼다(모르면 코어 수 그대로). */
  cores?: number;
  /** 분포를 p95가 아니라 평균으로 그린다. 알림 규칙은 평균으로 판정한다. */
  mean?: boolean;
}

export function buildMetric(points: OtelMetricPoint[], meta: Pick<OtelMetricName, 'metricName' | 'unit'>, preferred: 'raw' | 'rate', { auto = true, cores = 0, mean = false }: BuildOptions = {}) {
  const build = (mode: 'raw' | 'rate') => ({ ...buildMetricSeries(points, meta.unit, mode, { cores: meta.metricName === CONTAINER_CPU ? cores : 0, mean }), mode });
  const built = build(preferred);
  return auto && preferred === 'rate' && points.length > 0 && !hasFinite(built.chartData, built.series) ? build('raw') : built;
}

/** 화면 단위로 바꾼 값 하나의 숫자와 단위. `values`는 같은 그래프에 놓이는 값들이다(자릿수를 함께 정한다). */
export function metricFormat(meta: Pick<OtelMetricName, 'metricName'>, { unit, factor }: { unit: string; factor: number }, values: number[], cores = 0) {
  const plain = metricValueFormatter(values);
  const format = meta.metricName === CONTAINER_CPU ? (value: number) => value.toFixed(unit === '%' || value >= 0.1 ? 1 : 2)
    : meta.metricName === CONTAINER_MEMORY ? (value: number) => unit === 'GB' ? value.toFixed(1) : Math.round(value).toLocaleString('en-US') : plain;
  const figure = (value: number): Figure => meta.metricName === CONTAINER_CPU ? cpuFigure(value / factor, cores)
    : meta.metricName === CONTAINER_MEMORY ? memoryFigure(value / factor) : { value: format(value), unit };
  return { format, figure };
}

/** 규칙의 기준값(`200건`, `8%`). CPU를 비율로 바꿨으면 규칙에 적은 코어 수를 덧붙인다: `8% · 0.64코어`. */
export function thresholdText(rule: Pick<AlertRule, 'threshold'>, meta: Pick<OtelMetricName, 'metricName' | 'unit'>, display: { unit: string; factor: number }, format: (value: number) => string) {
  const shown = rule.threshold * display.factor;
  // 기준은 사람이 정한 값이라 `.0`을 붙이지 않는다.
  const text = withUnit((meta.metricName === CONTAINER_CPU || meta.metricName === CONTAINER_MEMORY ? format(shown).replace(/\.0$/, '') : format(shown)), display.unit);
  return { text, raw: meta.metricName === CONTAINER_CPU && display.unit === '%' ? `${rule.threshold}코어` : undefined };
}

/** 바이트를 읽기 좋은 단위로(`4 GB`, `512 MB`). 축 눈금처럼 딱 떨어지는 값에 쓴다. */
export function bytesText(bytes: number, suffix = '') {
  if (bytes === 0) return '0';
  const { unit, factor } = metricDisplayUnit('By', bytes);
  return withUnit(Number((bytes * factor).toPrecision(3)).toLocaleString('en-US'), unit + suffix);
}
export const axisText = (unit: string, factor: number, format: (value: number) => string) => (value: number) =>
  isByteUnit(unit) ? bytesText(value / factor, unit.endsWith('/s') ? '/s' : '') : withUnit(format(value), unit);

type Built = ReturnType<typeof buildMetric>;
const low = (rules: AlertRule[]) => rules.length > 0 && rules.every(rule => rule.operator === 'lt' || rule.operator === 'lte');

/**
 * 대표 수치: 시리즈가 하나면 그 최신 값, 여럿이면 메트릭 종류에 맞는 집계다(DESIGN.md §4.2 메트릭 탐색).
 * sum(처리량·처리 중인 수)은 더할 수 있어 모든 시리즈의 최신 값 합, 그 밖(지연·대기열·사용률)은 가장 나쁜 시리즈다(`worstOf`, 규칙 방향).
 * 첫 시리즈를 보이면 worker 8개 중 하나의 처리량(0.33건/s)이나 덜 느린 쪽(419 ms)이 메트릭 전체처럼 읽혔다.
 */
export function metricHead({ chartData, series, truncatedSeries }: Pick<Built, 'chartData' | 'series' | 'truncatedSeries'>, { additive, rules, status, seriesCount = 0 }: {
  additive: boolean; rules: AlertRule[]; status: MetricJudgement; /** 서버가 아는 시리즈 수(표본을 줄여 받았으면 그린 것보다 많다). */ seriesCount?: number;
}) {
  const latest = series.flatMap(item => { const row = lastRow(chartData, item.key); return row ? [{ item, t: row.t, value: row[item.key] }] : []; });
  const totalSeries = Math.max(seriesCount, series.length + truncatedSeries);
  const single = series.length === 1;
  // 기준을 넘은 메트릭은 판정이 고른 시리즈(기준에서 가장 멀리 벗어난 것)를 따른다.
  const breached = status.rank === 2 && status.lead ? latest.find(entry => entry.item.signature === pointIdentity(status.lead!)) : undefined;
  const head = single || !latest.length ? latest[0]
    : additive ? { t: Math.max(...latest.map(entry => entry.t)), value: latest.reduce((sum, entry) => sum + entry.value, 0) } : breached ?? worstOf(latest, rules);
  const aggregate = single || !head ? undefined
    : additive ? (totalSeries > latest.length ? `시리즈 ${totalSeries}개 중 ${latest.length}개 합계` : '합계')
    : low(rules) ? '최소' : '최대';
  /** 가장 나쁜(규칙이 없으면 가장 큰) 시리즈부터. */
  const ranked = [...latest].sort((a, b) => (worstOf([a, b], rules) === a ? -1 : 1));
  return { latest, head, aggregate, ranked, totalSeries };
}

/** 지난 시간의 평균과 최대. 합계로 읽는 여러 시리즈는 시각이 어긋나 최대를 더할 수 없다(`max`가 없다). */
export function metricTotals(chartData: Row[], series: { key: string }[], additive: boolean) {
  const totals = series.flatMap(({ key }) => {
    const values = chartData.map(row => row[key]).filter(Number.isFinite);
    return values.length ? [{ avg: values.reduce((sum, value) => sum + value, 0) / values.length, max: Math.max(...values), min: Math.min(...values) }] : [];
  });
  if (!totals.length) return undefined;
  return {
    average: additive ? totals.reduce((sum, { avg }) => sum + avg, 0) : Math.max(...totals.map(({ avg }) => avg)),
    max: series.length === 1 || !additive ? Math.max(...totals.map(({ max }) => max)) : undefined,
    min: Math.min(...totals.map(({ min }) => min)),
  };
}

const OPERATOR_WORDS: Record<AlertRule['operator'], string> = { gt: '초과', gte: '이상', lt: '미만', lte: '이하', eq: '' };
/** `기준 200건 초과`. */
export const breachText = (rule: AlertRule, text: string) => `기준 ${text} ${OPERATOR_WORDS[rule.operator]}`.trimEnd();
/** 이 값이 넘은 규칙. 여럿이면 가장 멀리 있는(더 심한) 기준이다. */
export const brokenRule = (value: number, rules: AlertRule[]) =>
  rules.filter(rule => exceeds(value, rule)).sort((a, b) => Math.abs(value - a.threshold) - Math.abs(value - b.threshold))[0];
