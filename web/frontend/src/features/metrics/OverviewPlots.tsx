import { memo, useContext, useId, useMemo, type ReactNode } from 'react';
// 메트릭 탭은 차트가 첫 화면이라 라우트 청크가 recharts를 함께 받는다.
// react-doctor-disable-next-line prefer-dynamic-import
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import {
  CHART_INITIAL_DIMENSION, ChartAnnotations, MomentPlot, QUIET_PLOT, TimeReadout, areaGradient, areaProps, formatTimeIn, gapNote, gridProps, lineProps,
  nearestRow, plotInset, rangeAreas, ruleColor, seriesStyle, thresholdLines, timeXAxisProps, useChartTheme, usePointerCursor, useReadable,
  windowGaps, yAxisProps, type MomentTarget, type ReadRow, type SpanLabel,
} from '../../components/charts';
import { lineOf } from '../../components/charts/chartMarks';
import { incidentBands, incidentSpans, type ChartIncident } from '../../components/charts/incidentSpans';
import SparklineChart from '../../components/charts/SparklineChart';
import { CursorTime } from '../../components/charts/timeCursor';
import { NearScreen } from './NearScreen';
import { LINE_KEYS, plotScale, restartMarks, type CellFigure } from './metricOverview';

// 메트릭 탭의 큰 그래프와 작은 그래프. 모두 SharedTimeCursor의 시각 하나를 나눠 갖는다.

const seriesOf = (labels: string[]) => labels.map((label, i) => ({ key: LINE_KEYS[i], label, ...seriesStyle(i) }));
const MINI_INSET = plotInset({ top: 1, right: 2, left: 0, bottom: 0 }, 0, 0);

/** 눈금의 최댓값. 커서가 있으면 그 시각의 값이다: 작은 그래프에는 값을 따로 적을 자리가 없다. */
function ScaleText({ scale, rows, tolerance, figure }: { scale: ReactNode; rows: ReadRow[]; tolerance: number; figure: CellFigure }) {
  const time = useContext(CursorTime);
  const row = time === null ? undefined : nearestRow(rows, time, tolerance);
  if (time === null) return <span className="text-text-faint">{scale}</span>;
  return <span data-cursor-value className="text-text-muted">{row && Number.isFinite(row.v) ? figure.text(row.v) : '-'}</span>;
}

interface MarkProps { restarts: number[]; outages: ChartIncident[] }
type FigureProps = MarkProps & { figure: CellFigure };

const SteadySpark = memo(SparklineChart);

/** 작은 그래프. 위아래 선과 눈금 최댓값만 있고, 값은 부르는 쪽이 쓴다. 화면 낭독은 칸 버튼의 이름이 맡는다. */
export function MiniPlot({ figure, restarts, outages, height }: FigureProps & { height: number }) {
  const theme = useChartTheme();
  const { rows, window, labels, limit } = figure;
  const scale = plotScale(figure, 2);
  const readable = useReadable(rows, LINE_KEYS, window);
  const { over, handlers } = usePointerCursor(readable.rows, readable.tolerance, window, MINI_INSET);
  const trend = useMemo(() => ({
    points: rows, window, yMax: scale.yMax, flush: true, marks: restartMarks(restarts, window, String).map(mark => mark.t), outages: incidentSpans(outages, window),
    limit: scale.limit && { value: scale.limit.value, attention: figure.attn },
  }), [rows, window, scale.yMax, scale.limit, restarts, outages, figure.attn]);
  return <span className={`relative block ${QUIET_PLOT}`} {...handlers}>
    <span className="absolute -top-5 right-0 type-caption tabular-nums"><ScaleText scale={scale.limit ? limit!.label : figure.axis(scale.yMax)} rows={readable.rows} tolerance={readable.tolerance} figure={figure} /></span>
    <span className="relative block border-y border-border" style={{ height }}>
      <NearScreen height={height - 2}><SteadySpark {...trend} /></NearScreen>
      <TimeReadout from={window[0]} to={window[1]} rows={readable.rows} series={seriesOf(labels)} theme={theme} unit="" format={figure.text} inset={MINI_INSET} tolerance={readable.tolerance} showBox={over} />
    </span>
  </span>;
}

const Y_WIDTH = 68;
const MARGIN = { top: 26, right: 8, left: 0, bottom: 0 } as const;
const INSET = plotInset(MARGIN, Y_WIDTH);

const EVENT_TEXT: Record<string, string> = { critical: 'text-crit-text', warning: 'text-attn-text' };

/**
 * 큰 그래프: 부모의 높이까지 늘어난다. 축과 한도선·기준선, 재시작 세로선, 장애 띠에 이름을 달고, 선의 이름은 아래 표(BigMetric)가 적는다.
 * 누르기와 끌기, 키보드는 `MomentPlot`이 맡는다.
 */
export function BigPlot({ title, figure, restarts, outages, target }: FigureProps & { title: string; target: MomentTarget }) {
  const theme = useChartTheme();
  const gradientId = useId().replace(/[^\w-]/g, '');
  const { rows, window, labels, rules } = figure;
  const scale = plotScale({ ...figure, peak: Math.max(figure.peak, ...rules.map(({ rule }) => rule.threshold)) }, 4);
  const series = seriesOf(labels);
  const marks = restartMarks(restarts, window, t => formatTimeIn(t, window));
  const spans = incidentSpans(outages, window);
  const gaps = windowGaps(useReadable(rows, LINE_KEYS, window).rows.map(row => row.t), window);
  const gap = gapNote(gaps, window);
  const limitTone = figure.attn && scale.limit ? 'var(--attn-text)' : undefined;
  const curves = LINE_KEYS.slice(0, labels.length).map(key => lineOf(rows, key).map(row => [row.t, row[key]] as [number, number | undefined]));
  const labelsAbove: SpanLabel[] = [
    ...spans.map(({ id, x1, x2 }) => ({ id, x1, x2, text: '장애', tone: 'crit' as const, band: true, above: true })),
    ...marks.map(({ t, label }) => ({ id: `restart-${t}`, x1: t, text: label, tone: 'strong' as const, above: true })),
  ];
  // 이름표 줄은 하나다. 재시작이나 장애가 있으면 마지막 초과는 점만 찍는다.
  const hit = figure.hit;
  return <MomentPlot fill title={title} window={window} inset={INSET} rows={rows} series={series} format={figure.text} target={target}>
    <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
      <ComposedChart data={rows} margin={MARGIN} accessibilityLayer={false}>
        {areaGradient(gradientId)}
        <CartesianGrid {...gridProps(theme)} />
        <XAxis {...timeXAxisProps(theme, window)} />
        {/* 한도는 눈금 자리에 이름으로 적는다: `한도 1 GB`. */}
        <YAxis {...yAxisProps(theme, Y_WIDTH)} domain={[0, scale.yMax]} ticks={scale.ticks} interval={0}
          tick={({ x, y, payload }: { x?: number | string; y?: number | string; payload: { value: number } }) => {
            const atLimit = scale.limit && payload.value === scale.limit.value;
            return <text x={x} y={y} dy="0.355em" textAnchor="end" fontSize="0.75rem" fontWeight={500} className="tabular-nums" fill={atLimit && limitTone ? limitTone : theme.tickColor}>{atLimit ? scale.limit!.label : figure.axis(payload.value)}</text>;
          }} />
        {rangeAreas(gaps, theme.tickColor, 0.06)}
        {incidentBands(spans)}
        {marks.map(({ t }) => <ReferenceLine key={t} x={t} stroke="var(--control-border)" strokeDasharray="2 3" />)}
        {scale.limit && <ReferenceLine y={scale.limit.value} stroke={figure.attn ? theme.warnColor : 'var(--control-border)'} strokeWidth={1.5} />}
        {thresholdLines(rules.map(({ rule }) => rule))}
        <Area {...areaProps(gradientId)} data={lineOf(rows, 'v')} dataKey="v" />
        {labels.map((label, i) => <Line key={LINE_KEYS[i]} {...lineProps(series[i].color, theme)} strokeDasharray={series[i].dash} strokeWidth={i === 0 ? 2 : series[i].width} data={lineOf(rows, LINE_KEYS[i])} dataKey={LINE_KEYS[i]} name={label} />).reverse()}
        {hit && <ReferenceDot x={hit.t} y={hit.value} r={4} fill={ruleColor(hit.rule ?? {})} stroke={theme.surfaceColor} strokeWidth={2} />}
      </ComposedChart>
    </ResponsiveContainer>
    <ChartAnnotations inset={INSET} x={window} y={[0, scale.yMax]} curves={curves}
      lines={rules.map(({ rule, label }) => ({ id: rule.id, y: rule.threshold, text: label, tone: ruleColor(rule) === 'var(--crit)' ? 'crit' : ruleColor(rule) === 'var(--attn)' ? 'attn' : 'muted' }))}
      spans={[...(gap ? [gap] : []), ...labelsAbove]}
      event={hit && !labelsAbove.length ? { time: hit.t, label: hit.label, className: EVENT_TEXT[hit.rule?.severity ?? ''] ?? 'text-text' } : undefined} />
  </MomentPlot>;
}
