import { memo, useContext, useEffect, useId, useMemo, useState, type PointerEvent, type ReactNode } from 'react';
// 메트릭 탭은 차트가 첫 화면이라 라우트 청크가 recharts를 함께 받는다(MetricChart와 같다).
// react-doctor-disable-next-line prefer-dynamic-import
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import {
  CHART_INITIAL_DIMENSION, CHART_HEIGHT, ChartAnnotations, ChartKeyboardReadout, TimeReadout, areaGradient, areaProps, formatTimeIn, formatTimeLabel, gapNote, gridProps, medianStep,
  nearestRow, plotInset, plotWindow, pointerTime, rangeAreas, ruleColor, thresholdLines, tierLabel, tierLine, tierStyle, timeXAxisProps, useChartKeyboard, useChartTheme, useTimeCursor,
  windowGaps, yAxisProps, type LineTier, type PlotInset, type SpanLabel,
} from '../../components/charts';
import { lineOf } from '../../components/charts/chartMarks';
import { incidentBands, incidentSpans, type ChartIncident } from '../../components/charts/incidentSpans';
import SparklineChart from '../../components/charts/SparklineChart';
import { CursorTime } from '../../components/charts/timeCursor';
import { NearScreen } from './NearScreen';
import type { Row } from './metricFigure';
import { LINE_KEYS, plotScale, restartMarks, type CellFigure, type PlotRow } from './metricOverview';

// 전체 보기의 큰 그래프와 작은 그래프. 모두 SharedTimeCursor의 시각 하나를 나눠 갖는다.

const TIERS: LineTier[] = ['lead', 1, 2];
const seriesOf = (labels: string[]) => labels.map((label, i) => ({ key: LINE_KEYS[i], label, ...tierStyle(TIERS[i]) }));
const filled = (row: PlotRow) => LINE_KEYS.some(key => Number.isFinite(row[key]));

/** 커서가 읽을 행과, 이 거리 안에 값이 없으면 수집 공백으로 보는 거리(MetricChart와 같은 기준). */
function useReadable(rows: PlotRow[], [from, to]: [number, number]) {
  return useMemo(() => {
    const readable = rows.filter(filled) as unknown as Row[];
    return { rows: readable, tolerance: Math.max(2 * (medianStep(readable.map(row => row.t)) || (to - from) / 60), (to - from) / 50) };
  }, [rows, from, to]);
}

/** 포인터가 가리킨 시각을 보드 전체에 나눈다. `over`는 포인터가 이 그래프에 있는가다(값 상자는 거기에만 그린다). */
function usePointerCursor(rows: Row[], tolerance: number, window: [number, number], inset: PlotInset) {
  const setTime = useTimeCursor();
  const [over, setOver] = useState(false);
  return { over, setTime, handlers: {
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      setOver(true);
      const time = pointerTime(event, inset, window);
      setTime(time === null ? null : nearestRow(rows, time, tolerance)?.t ?? time);
    },
    onPointerLeave: () => { setOver(false); setTime(null); },
  } };
}

const MINI_INSET = plotInset({ top: 1, right: 2, left: 0, bottom: 0 }, 0, 0);

/** 눈금의 최댓값. 커서가 있으면 그 시각의 값이다: 작은 그래프에는 값을 따로 적을 자리가 없다. */
function ScaleText({ scale, rows, tolerance, figure }: { scale: ReactNode; rows: Row[]; tolerance: number; figure: CellFigure }) {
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
  const readable = useReadable(rows, window);
  const { over, handlers } = usePointerCursor(readable.rows, readable.tolerance, window, MINI_INSET);
  const trend = useMemo(() => ({
    points: rows, window, yMax: scale.yMax, flush: true, marks: restartMarks(restarts, window, String).map(mark => mark.t), outages: incidentSpans(outages, window),
    limit: scale.limit && { value: scale.limit.value, attention: figure.attn },
  }), [rows, window, scale.yMax, scale.limit, restarts, outages, figure.attn]);
  return <span className="relative block" {...handlers}>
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

/** 큰 그래프: 오른쪽 열의 높이까지 늘어난다. 축과 한도선·기준선, 재시작 세로선, 장애 띠에 이름을 단다. 끌면 그 구간으로 확대된다(plotWindow). */
export function BigPlot({ title, figure, restarts, outages }: FigureProps & { title: string }) {
  const theme = useChartTheme();
  const gradientId = useId().replace(/[^\w-]/g, '');
  const { rows, window, labels, rules } = figure;
  const [from, to] = window;
  const scale = plotScale({ ...figure, peak: Math.max(figure.peak, ...rules.map(({ rule }) => rule.threshold)) }, 4);
  const readable = useReadable(rows, window);
  const { over, setTime, handlers } = usePointerCursor(readable.rows, readable.tolerance, window, INSET);
  const kbd = useChartKeyboard(readable.rows.length);
  const kbdRow = kbd.index === null ? undefined : readable.rows[kbd.index];
  const kbdT = kbdRow?.t;
  useEffect(() => {
    if (kbdT === undefined) return;
    setTime(kbdT);
    return () => setTime(null);
  }, [kbdT, setTime]);
  const series = seriesOf(labels);
  const marks = restartMarks(restarts, window, t => formatTimeIn(t, window));
  const spans = incidentSpans(outages, window);
  const gaps = windowGaps(readable.rows.map(row => row.t), window);
  const gap = gapNote(gaps, window);
  const limitTone = figure.attn && scale.limit ? 'var(--attn-text)' : undefined;
  const curves = LINE_KEYS.slice(0, labels.length).map(key => lineOf(rows, key).map(row => [row.t, row[key]] as [number, number | undefined]));
  const labelsAbove: SpanLabel[] = [
    ...spans.map(({ id, x1, x2 }) => ({ id, x1, x2, text: '장애', tone: 'crit' as const, band: true, above: true })),
    ...marks.map(({ t, label }) => ({ id: `restart-${t}`, x1: t, text: label, tone: 'strong' as const, above: true })),
  ];
  return <div tabIndex={0} role="group" aria-label={`${title} 추이. 좌우 방향키로 시점별 값을 읽습니다.`} className="relative flex-1 rounded-lg" style={{ minHeight: CHART_HEIGHT }}
    {...plotWindow(window)} onKeyDown={kbd.onKeyDown} onBlur={kbd.onBlur} {...handlers}>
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
        {labels.map((label, i) => <Line key={LINE_KEYS[i]} {...tierLine(TIERS[i], theme)} {...(i === 0 && { strokeWidth: 2 })} data={lineOf(rows, LINE_KEYS[i])} dataKey={LINE_KEYS[i]} name={label} />).reverse()}
      </ComposedChart>
    </ResponsiveContainer>
    <ChartAnnotations inset={INSET} x={window} y={[0, scale.yMax]} curves={curves}
      lines={rules.map(({ rule, label }) => ({ id: rule.id, y: rule.threshold, text: label, tone: ruleColor(rule) === 'var(--crit)' ? 'crit' : ruleColor(rule) === 'var(--attn)' ? 'attn' : 'muted' }))}
      spans={[...(gap ? [gap] : []), ...labelsAbove]}
      ends={labels.length > 1 ? labels.map((text, i) => ({ id: LINE_KEYS[i], text, points: curves[i], ...tierLabel(TIERS[i]) })) : []} />
    <TimeReadout from={from} to={to} rows={readable.rows} series={series} theme={theme} unit="" format={figure.text} inset={INSET} tolerance={readable.tolerance} showBox={over || kbd.index !== null} />
    <ChartKeyboardReadout srOnly>
      {kbdRow && `${formatTimeLabel(kbdRow.t)} · ${series.map(item => `${item.label} ${Number.isFinite(kbdRow[item.key]) ? figure.text(kbdRow[item.key]) : '-'}`).join(', ')}`}
    </ChartKeyboardReadout>
  </div>;
}
