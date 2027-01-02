import { memo, useEffect, useId, useMemo, useState } from 'react';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import { ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, ReferenceDot, ReferenceLine } from 'recharts';
import { Button, StatusLight } from '../../components/common';
import {
  CHART_HEIGHT, CHART_MARGIN, CHART_INITIAL_DIMENSION, ChartCard, ChartKeyboardReadout, ChartEmpty, ChartSkeleton,
  areaGradient, areaProps, formatAxisValue, formatTimeLabel, medianStep,
  isByteUnit, seriesStyle, tierStyle, gridProps, lineProps, niceYAxis, gapNote, ruleLabels, thresholdLines, timeXAxisProps, useChartKeyboard, useChartTheme, yAxisProps,
  ChartAnnotations, rangeAreas, ruleColor, windowGaps, TimeReadout, nearestRow, plotInset, plotWindow, pointerTime, useTimeCursor,
  type ChartEvent, type ChartTheme,
} from '../../components/charts';
import type { AlertRule, OtelMetricName, OtelMetricPoint } from '../../services/api';
import { isPast } from '../../components/common/timeRange';
import { breakAtGaps, MAX_METRIC_SERIES, metricSeriesLabel, pointIdentity } from './metricSeries';
import { NearScreen } from './NearScreen';
import { buildMetric, hasFinite, metricFormat, metricHead, metricTotals, thresholdText, type Row } from './metricFigure';
import type { MetricRead } from './useMetricRead';
import { STOPPED_MS, metricTitle } from './metricPresentation';
import { EnlargeMark } from './BigMetric';
import { QUIET_PLOT } from './metricPresentation';
import { exceeds, type MetricJudgement } from './metricStatus';
import { unitGap, withUnit } from '../../utils/incidentFormat';
import { Pin } from 'lucide-react';

const NO_POINTS: OtelMetricPoint[] = [];
// 플롯 위 24px 줄은 마지막 초과 이름표 자리다. 이름표가 없는 카드도 비워 둬 한 행의 카드끼리 플롯 높이가 같다.
const MARGIN = { ...CHART_MARGIN, top: 24 };
const INSET = plotInset(MARGIN);
const EVENT_TEXT: Record<string, string> = { critical: 'text-crit-text', warning: 'text-attn-text' };

/** 카드 격자의 차트 하나. 누르면 그 자리에서 커진다(BigMetric). 누르기는 감싼 칸이 받고, 여기서는 누를 수 있다는 것만 보인다. */
export function MetricChart({ meta, rules, onOpen, cellKey, read, status, cores = 0, headingAs, pinned, id }: {
  id?: string;
  meta: OtelMetricName;
  /** 이 메트릭의 알림 규칙. 기준값은 원본 OTel 단위다. */
  rules: AlertRule[];
  onOpen: () => void;
  /** 접은 뒤 포커스를 돌려받을 버튼의 키(useOpenedPlace). */
  cellKey: string;
  /** 보드가 읽어 넘긴 표본(useMetricBoardData). */
  read: MetricRead;
  /** 보드가 격자 표본으로 계산한 판정(metricStatus). 상태 한 줄과 차트가 같은 값을 읽는다. */
  status: MetricJudgement;
  /** 서버의 코어 수(컨테이너만). CPU를 서버 전체 대비 비율로 보인다. */
  cores?: number;
  /** 카드 제목의 제목 수준. 위에 대상 머리(h2)가 있으면 h3(기본)이다. */
  headingAs?: 'h2' | 'h3';
  pinned?: boolean;
}) {
  // A cumulative counter only ever climbs, so sums open as a rate.
  const preferredMode = meta.metricType !== 'sum' ? 'raw' : 'rate';
  const points = read.data?.points ?? NO_POINTS;
  const { error: pointsError, displayedWindow } = read;
  // Sums with no computable rate (UpDownCounter, rows without a start time) fall back to raw.
  const built = useMemo(() => buildMetric(points, { metricName: meta.metricName, unit: meta.unit }, preferredMode, { cores }),
    [points, meta.metricName, meta.unit, preferredMode, cores]);
  const { chartData, series, truncatedSeries, display, mode, stat } = built;

  const theme = useChartTheme();
  const { unit, factor } = display;
  const from = Date.parse(displayedWindow.from);
  const to = Date.parse(displayedWindow.to);
  // Rules are written in the raw OTel unit; the chart is drawn in the display unit. A rate line has no raw rule to draw,
  // nor does a p95 line: histogram rules judge the received average, so a p95 line would cross them without a breach.
  const raw = mode === 'raw' && stat !== 'p95';
  const thresholds = (raw ? rules : []).map(rule => ({ ...rule, threshold: Number((rule.threshold * factor).toPrecision(12)) }));
  const maxValue = Math.max(0, ...thresholds.map(rule => rule.threshold), ...chartData.flatMap(row => series.map(item => row[item.key]).filter(Number.isFinite)));
  // 이 카드의 모든 숫자(현재 값·이름표·표·툴팁·임계선)가 같은 서식을 쓴다.
  const { format: formatValue, figure } = metricFormat(meta, display, [...thresholds.map(rule => rule.threshold), ...chartData.flatMap(row => series.map(item => row[item.key]))], cores);
  const single = series.length === 1;
  const hasData = hasFinite(chartData, series);
  const title = metricTitle(meta);


  const labelOf = (point: OtelMetricPoint) => series.find(item => item.signature === pointIdentity(point))?.label
    ?? metricSeriesLabel(point.attributes ?? {}, point.streamKey, point.streamLabel);
  // 마지막 초과 표본: 원본 선일 때만 점을 찍는다(buildMetricSeries와 같은 초 단위 시각). 초당 증가량 선 위에 원본 값을 찍으면 축이 맞지 않는다.
  const hit = status.hit;
  const hitRule = hit && rules.find(rule => exceeds(hit.value, rule));
  const hitTime = hit && Math.min(Math.round(Date.parse(hit.createdAt) / 1000) * 1000, to);
  const breach = hit && hitTime && raw ? {
    value: hit.value * factor,
    color: ruleColor(hitRule ?? {}),
    // 이름표: `20:00 batch.commit 143건` — 시각 · 시리즈(여럿일 때) · 값과 단위. 글자색은 규칙의 심각도(선 색과 같다).
    event: { time: hitTime, label: `${single ? '' : `${labelOf(hit)} `}${withUnit(formatValue(hit.value * factor), unit)}`, className: EVENT_TEXT[hitRule?.severity ?? ''] ?? 'text-text' },
  } : undefined;

  const additive = meta.metricType === 'sum';
  const { latest, head, aggregate, ranked, totalSeries } = metricHead(hasData && !pointsError ? built : { ...built, chartData: [] }, { additive, rules, status, seriesCount: read.data?.series.length });
  // 지난 시간에는 지금 값과 판정 대신 그동안의 평균과 최대다.
  const past = isPast(displayedWindow.range);
  const totals = past && head ? metricTotals(chartData, latest.map(({ item }) => item), additive) : undefined;
  const shownHead = head && figure(totals ? totals.average : head.value);
  const shownMax = totals?.max === undefined ? undefined : figure(totals.max);
  const stale = !past && head && to - head.t > STOPPED_MS;
  const kindCaption = stat ?? (mode === 'rate' ? '초당 증가량' : undefined);
  const valueLine = (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-intra">
      <span className="whitespace-nowrap">
        {/* 기준을 넘은 카드의 수치는 상태와 같은 attn 글자다(§2.2 숫자 색은 상태가 있을 때만). */}
        <span className={`type-kpi ${!head ? 'text-text-faint' : status.rank === 2 && !past ? 'text-attn-text' : 'text-text'}`}>{shownHead?.value ?? '-'}</span>
        {shownHead?.unit && <span className={`${unitGap(shownHead.unit)} type-caption text-text-faint`}>{shownHead.unit}</span>}
      </span>
      {past ? head && <><span>평균</span>{shownMax && <span className="whitespace-nowrap">최대 <span className="type-label tabular-nums text-text">{withUnit(shownMax.value, shownMax.unit)}</span></span>}</>
        : aggregate && <span>{aggregate}</span>}
      {/* 끊긴 메트릭은 판정보다 수신 끊김이 먼저다(보드 머리·요약 줄과 같은 말). 기준 초과는 그대로 둔다. */}
      {stale && status.rank < 2 ? <StatusLight tone="warn" label="수신 끊김" /> : !past && status.label !== '기준 미설정' && <StatusLight tone={status.tone} label={status.label} mark={status.mark} />}
    </span>
  );

  // 격자의 다중 시리즈는 선 끝 이름표다(칩 범례는 플롯 높이의 35%를 차지했다). 넷 이상이면 가장 나쁜(규칙이 없으면 가장 큰) 셋만
  // 첫 선과 1~2단(§1.6)과 이름표로 그리고, 나머지는 회색 가는 선 묶음에 `그 밖 N개` 하나다. 시리즈별 값은 펼친 그래프의 표가 맡는다.
  const named = series.length <= 3 ? series : ranked.slice(0, 3).map(entry => entry.item);
  const plotSeries = series.map(item => {
    const rank = named.indexOf(item);
    const style = rank < 0 ? tierStyle('rest') : seriesStyle(rank);
    return { key: item.key, label: single ? title : item.label, muted: rank < 0, lead: rank === 0, ...style };
  });
  const rest = totalSeries - named.length;
  const restKey = plotSeries.find(item => item.muted)?.key;
  const ends = single ? [] : [
    ...ranked.flatMap(({ item, value }) => {
      const plotted = plotSeries.find(series => series.key === item.key);
      return plotted && !plotted.muted ? [{ key: plotted.key, text: past ? plotted.label : `${plotted.label} ${formatValue(value)}`, swatch: { color: plotted.color, dash: plotted.dash } }] : [];
    }),
    ...(rest > 0 && restKey ? [{ key: restKey, text: `외 ${rest}개`, swatch: { color: tierStyle('rest').color }, collapsedCount: rest }] : []),
  ];

  return (
    <ChartCard
      id={id}
      as={headingAs}
      // 카드 제목은 번역했든 못 했든 같은 글꼴의 표시 이름이다(metricTitle). 원래 이름은 펼친 그래프의 정보에 mono로 둔다.
      title={title}
      titleClassName="transition-colors group-hover/cell:text-text group-focus-within/cell:text-text"
      // 단추는 글자 줄의 높이를 바꾸지 않는다. 종류(p95)가 있는 카드와 없는 카드의 제목 선이 같다.
      unit={<span className={`inline-flex items-baseline ${kindCaption ? 'gap-2' : ''}`}>{kindCaption ?? '\u200b'}
        <button type="button" data-metric-cell={cellKey} aria-label={`${title} 크게 보기`} onClick={onOpen} className="-my-1 inline-flex size-6 cursor-pointer items-center justify-center self-center rounded-md focus-visible:*:opacity-100"><EnlargeMark /></button></span>}
      className="group/cell min-w-0 cursor-pointer card-interactive"
      // 격자의 카드끼리 머리 줄과 본문 줄을 나눠 갖는다: 현재 값 줄이 두 줄로 접힌 카드가 있어도 같은 줄 플롯의 위 선이 같고,
      // 아래 안내 줄(시리즈 생략 등)이 있는 카드와 없는 카드의 높이가 같다(남는 높이는 안내 없는 카드의 맨 아래).
      alignRows
      description={valueLine}
      rightOnTitleRow
      right={pinned && <span className="inline-flex items-center text-text-muted"><Pin aria-hidden="true" className="size-4" /><span className="sr-only">고정됨</span></span>}
    >
      {pointsError ? (
        <div role="alert" className="flex flex-col items-center justify-center gap-label surface-sunken px-4 text-center" style={{ height: CHART_HEIGHT }}>
          <p className="type-label text-text">메트릭을 불러오지 못했습니다</p>
          <p className="type-body text-text-muted">{pointsError}</p>
          <Button variant="secondary" size="sm" onClick={read.retry}>다시 시도</Button>
        </div>
      ) : !read.data ? <ChartSkeleton /> : !hasData ? <ChartEmpty /> : (
        <div className="space-y-label">
          <NearScreen><SteadyPlot title={title} rows={chartData} series={plotSeries} mode={mode} unit={unit} theme={theme}
            window={[from, to]} maxValue={maxValue} formatValue={formatValue} thresholds={thresholds} ruleNotes={(raw ? rules : []).map(rule => thresholdText(rule, meta, display, formatValue).raw)} breach={breach} ends={ends} /></NearScreen>
          {truncatedSeries > 0 && <p className="type-body text-text-muted">{`Attribute 조합이 많아 시리즈 ${MAX_METRIC_SERIES}개만 표시합니다(${truncatedSeries}개 생략).`}</p>}
          {read.data.pointsTruncated && <p role="status" className="type-body text-text-muted">{`선택한 시리즈의 최근 포인트 ${read.data.pointLimit.toLocaleString()}개만 표시합니다. 기간을 줄이거나 Attribute 필터를 추가하세요.`}</p>}
        </div>
      )}
    </ChartCard>
  );
}

type PlotProps = Parameters<typeof MetricPlot>[0];
/** 기간을 누르면 새 값이 오기 전에 카드가 한 번 다시 그려진다. 그릴 값이 같으면 플롯은 건너뛴다(차트 8개에 0.2초). `formatValue`는 rows와 thresholds로 정해진다. */
const SteadyPlot = memo(MetricPlot, (a, b) => {
  const values = ({ title, mode, unit, window, maxValue, series, thresholds, breach, ends }: PlotProps) => JSON.stringify([title, mode, unit, window, maxValue, series, thresholds, breach, ends]);
  return a.rows === b.rows && a.theme === b.theme && values(a) === values(b);
});

/**
 * 플롯 하나 — 커서 범위(SharedTimeCursor) 안에서 그려야 해서 따로 둔다. Recharts 툴팁·syncId는 쓰지 않는다:
 * 포인터와 방향키가 고른 시각을 보드 전체에 나누고, 각 차트의 TimeReadout이 그 시각의 선과 값을 그린다.
 */
function MetricPlot({ title, rows, series, mode, unit, theme, window: [from, to], maxValue, formatValue, thresholds, ruleNotes, breach, ends }: {
  title: string; rows: Row[]; series: { key: string; label: string; color: string; width: number; dash?: string; muted: boolean; lead: boolean }[];
  mode: 'raw' | 'rate';
  unit: string; theme: ChartTheme; window: [number, number]; maxValue: number; formatValue: (value: number) => string;
  thresholds: AlertRule[];
  /** 기준선 이름표에 덧붙일 규칙의 원래 값(`0.64코어`). */
  ruleNotes: (string | undefined)[]; breach?: { value: number; color: string; event: ChartEvent };
  /** 선 끝 이름표(격자의 다중 시리즈). key는 이름표가 붙을 시리즈다. */
  ends: { key: string; text: string; swatch: { color: string; dash?: string }; collapsedCount?: number }[];
}) {
  const gradientId = useId().replace(/[^\w-]/g, '');
  const setTime = useTimeCursor();
  const kbd = useChartKeyboard(rows.length);
  // 보드의 차트는 커서 하나를 나눠 갖는다: 값 상자는 마우스·방향키가 있는 이 차트에만, 다른 차트는 세로선만 그린다.
  const [pointer, setPointer] = useState(false);
  // 누른 카드는 pointerleave 없이 사라진다. 커서를 남기지 않는다.
  useEffect(() => pointer ? () => setTime(null) : undefined, [pointer, setTime]);
  const kbdRow = kbd.index === null ? undefined : rows[kbd.index];
  const kbdT = kbdRow?.t;
  useEffect(() => {
    if (kbdT === undefined) return;
    setTime(kbdT);
    return () => setTime(null);
  }, [kbdT, setTime]);
  const times = rows.map(row => row.t);
  // 이 거리 안에 값이 없으면 그 시각은 수집 공백이다(windowGaps와 같은 기준).
  const tolerance = Math.max(2 * (medianStep(times) || (to - from) / 60), (to - from) / 50);
  const gaps = windowGaps(times, [from, to]);
  const yAxis = niceYAxis(maxValue, isByteUnit(unit) ? unit : undefined);
  const yMax = yAxis.domain[1];
  const gap = gapNote(gaps, [from, to]);
  // 수집 공백에서는 선을 끊는다. 시리즈마다 자기 표본만 잇고(한 내보내기의 Attribute 시리즈가 몇 ms씩 어긋나 행이 갈린다)
  // 공백 가운데에 빈 행을 넣는다. 초당 증가량은 계산하지 못한 점(NaN)에서도 끊는다.
  const lineRows = series.map(item => breakAtGaps(mode === 'rate' ? rows : rows.filter(row => Number.isFinite(row[item.key])), gaps));
  // 이름표 자리 계산은 선과 같은 배열을 받아야 자기 선과 다른 선을 가른다(placeLabels).
  const lead = series.findIndex(item => item.lead);
  const curves = series.map((item, index) => lineRows[index].map(row => [row.t, row[item.key]] as [number, number]));

  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={`${title} 추이. 좌우 방향키로 시점별 값을 읽습니다.`}
      className={`relative rounded-lg ${QUIET_PLOT}`}
      {...plotWindow([from, to])}
      onKeyDown={kbd.onKeyDown}
      onBlur={kbd.onBlur}
      onPointerMove={event => {
        setPointer(true);
        const time = pointerTime(event, INSET, [from, to]);
        setTime(time === null ? null : nearestRow(rows, time, tolerance)?.t ?? time);
      }}
      onPointerLeave={() => setPointer(false)}
    >
      <ResponsiveContainer width="100%" height={CHART_HEIGHT} minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
        <ComposedChart data={rows} margin={MARGIN} accessibilityLayer={false}>
          {areaGradient(gradientId)}
          <CartesianGrid {...gridProps(theme)} />
          <XAxis {...timeXAxisProps(theme, [from, to])} />
          <YAxis {...yAxisProps(theme)} {...yAxis} tickFormatter={value => formatAxisValue(value, unit, yAxis.ticks)} />
          {rangeAreas(gaps, theme.tickColor, 0.06)}
          {thresholdLines(thresholds)}
          {lead >= 0 && <Area {...areaProps(gradientId)} data={lineRows[lead]} dataKey={series[lead].key} />}
          {/* 이름 없는 회색 묶음(`그 밖 N개`)을 먼저 그려 이름 있는 선이 위에 온다. */}
          {[true, false].flatMap(muted => series.map((item, index) => item.muted === muted && (
            <Line key={item.key} {...lineProps(item.color, theme)} strokeWidth={item.width} data={lineRows[index]} strokeDasharray={item.dash} dataKey={item.key} name={item.label} />
          )))}
          {/* 마지막 초과: 점에서 플롯 위 이름표까지 점선으로 잇는다. */}
          {breach && <ReferenceLine segment={[{ x: breach.event.time, y: breach.value }, { x: breach.event.time, y: yMax }]} stroke={breach.color} strokeDasharray="2 2" />}
          {breach && <ReferenceDot x={breach.event.time} y={breach.value} r={4} fill={breach.color} stroke={theme.surfaceColor} strokeWidth={2} />}
        </ComposedChart>
      </ResponsiveContainer>
      <ChartAnnotations inset={INSET} x={[from, to]} y={yAxis.domain} event={breach?.event}
        curves={curves} lines={ruleLabels(thresholds, unit, formatValue).map((line, i) => ruleNotes[i] ? { ...line, text: `${line.text} · ${ruleNotes[i]}` } : line)} spans={gap ? [gap] : []}
        ends={ends.map(({ key, ...label }) => ({ ...label, id: key, points: curves[series.findIndex(item => item.key === key)] }))} />
      <TimeReadout from={from} to={to} rows={rows} series={series} theme={theme} unit={unit} format={formatValue} inset={INSET} tolerance={tolerance} showBox={pointer || kbd.index !== null} pinned="value" />
      <ChartKeyboardReadout srOnly>
        {kbdRow && `${formatTimeLabel(kbdRow.t)} · ${series.map(item => `${item.label} ${Number.isFinite(kbdRow[item.key]) ? withUnit(formatValue(kbdRow[item.key]), unit) : '-'}`).join(', ')}`}
      </ChartKeyboardReadout>
    </div>
  );
}
