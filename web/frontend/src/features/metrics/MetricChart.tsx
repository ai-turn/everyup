import { memo, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import { ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, ReferenceDot, ReferenceLine } from 'recharts';
import { Button, FOLD_SUMMARY, FoldChevron, IconButton, StatusLight } from '../../components/common';
import {
  CHART_HEIGHT, CHART_MARGIN, CHART_INITIAL_DIMENSION, ChartCard, ChartKeyboardReadout, ChartEmpty, ChartSkeleton, ChartStats, ChartStatsLegend, ChartSummary,
  areaGradient, areaProps, formatAxisValue, formatTimeLabel, formatTimeIn, medianStep, metricValueFormatter,
  HeroGlow, seriesStyle, tierStyle, gridProps, lineProps, niceYAxis, gapNote, ruleLabels, thresholdLines, timeXAxisProps, useChartKeyboard, useChartTheme, yAxisProps,
  ChartAnnotations, rangeAreas, ruleColor, windowGaps, SharedTimeCursor, TimeReadout, nearestRow, plotInset, plotWindow, pointerTime, useTimeCursor,
  type ChartEvent, type ChartTheme,
} from '../../components/charts';
import type { AlertRule, OtelMetricName, OtelMetricPoint } from '../../services/api';
import { isPast } from '../../components/common/timeRange';
import { TracePanel } from '../traces/components/TracePanel';
import { buildMetricSeries, MAX_METRIC_SERIES, metricSeriesLabel, pointIdentity } from './metricSeries';
import { useMetricQuery, type MetricWindow } from './useMetricQuery';
import { useMetricRead, type MetricRead, type MetricSource } from './useMetricRead';
import { MAX_PINS, STOPPED_MS, metricFlags, metricTitle } from './metricPresentation';
import { exceeds, worstOf, type MetricJudgement } from './metricStatus';
import { MetricExplorerControls } from './MetricExplorerControls';
import { formatDateTime, formatDateTimeRange, unitGap, withUnit } from '../../utils/incidentFormat';
import { ChartGantt, Maximize2, Pin } from 'lucide-react';
export type { MetricSource } from './useMetricRead';

const NO_POINTS: OtelMetricPoint[] = [];
// 플롯 위 24px 줄은 마지막 초과 이름표 자리다. 이름표가 없는 카드도 비워 둬 한 행의 카드끼리 플롯 높이가 같다.
const MARGIN = { ...CHART_MARGIN, top: 24 };
const INSET = plotInset(MARGIN);
// 천 단위 쉼표(축·값 상자와 같은 숫자). 0.01 아래는 유효 숫자 둘이다.

type Row = { t: number } & Record<string, number>;
const hasFinite = (chartData: Row[], series: { key: string }[]) => chartData.some(row => series.some(item => Number.isFinite(row[item.key])));
const lastRow = (chartData: Row[], key: string) => {
  for (let i = chartData.length - 1; i >= 0; i--) if (Number.isFinite(chartData[i][key])) return chartData[i];
  return undefined;
};
const EVENT_TEXT: Record<string, string> = { critical: 'text-crit-text', warning: 'text-attn-text' };

export function MetricChart({ source, meta, window, refreshKey, rules, expanded = false, onExpand, read: gridRead, status, headingAs, pinned, onPin, pinDisabled, id }: {
  id?: string;
  window: MetricWindow;
  refreshKey?: number;
  source: MetricSource;
  meta: OtelMetricName;
  /** 이 메트릭의 알림 규칙. 기준값은 원본 OTel 단위다. */
  rules: AlertRule[];
  /** true면 상세 보기 내용(탐색 조작·시리즈 통계·분포·수집 정보)을 그린다. 보드가 대화 상자에 넣는다. */
  expanded?: boolean;
  onExpand?: () => void;
  /** 격자 차트의 표본. 보드가 읽어 넘긴다(useMetricBoardData). 상세 보기는 필터를 붙여 직접 읽는다. */
  read?: MetricRead;
  /** 보드가 격자 표본으로 계산한 판정(metricStatus). 상태 한 줄과 차트가 같은 값을 읽는다. */
  status: MetricJudgement;
  /** 카드 제목의 제목 수준. 위에 대상 머리(h2)가 있으면 h3(기본)이다. */
  headingAs?: 'h2' | 'h3';
  pinned?: boolean;
  onPin?: () => void;
  pinDisabled?: boolean;
}) {
  const query = useMetricQuery();
  // A cumulative counter only ever climbs, so sums open as a rate unless the URL picked raw.
  const autoMode = !expanded || query.mode === null;
  const preferredMode = meta.metricType !== 'sum' ? 'raw' : expanded ? query.mode ?? 'rate' : 'rate';
  const attributes = expanded ? query.attributes : '';
  const selected = expanded ? query.series : '';
  const own = !gridRead || expanded;
  const ownRead = useMetricRead(source, meta, window, attributes, selected, expanded, refreshKey, own);
  const read = own ? ownRead : gridRead;
  const points = read.data?.points ?? NO_POINTS;
  const { error: pointsError, quantiles, quantilesError, quantilesLoading, displayedWindow } = read;
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);
  const histogram = meta.metricType === 'histogram';
  // Sums with no computable rate (UpDownCounter, rows without a start time) fall back
  // to raw, unless the user asked for the rate explicitly.
  const { chartData, series, truncatedSeries, display, skippedRatePoints, mode, stat } = useMemo(() => {
    const built = buildMetricSeries(points, meta.unit, preferredMode);
    return autoMode && preferredMode === 'rate' && points.length > 0 && !hasFinite(built.chartData, built.series)
      ? { ...buildMetricSeries(points, meta.unit, 'raw'), mode: 'raw' as const }
      : { ...built, mode: preferredMode };
  }, [points, meta.unit, preferredMode, autoMode]);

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
  const formatValue = metricValueFormatter([...thresholds.map(rule => rule.threshold), ...chartData.flatMap(row => series.map(item => row[item.key]))]);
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

  // 머리의 대표 수치(DESIGN.md §4.2 메트릭 탐색): 시리즈가 하나면 그 최신 값, 여럿이면 메트릭 종류에 맞는 집계다.
  // sum(처리량·처리 중인 수)은 더할 수 있어 모든 시리즈의 최신 값 합, 그 밖(지연·대기열·사용률)은 가장 나쁜 시리즈다(`worstOf`, 규칙 방향).
  // 첫 시리즈를 보이면 worker 8개 중 하나의 처리량(0.33건/s)이나 덜 느린 쪽(419 ms)이 메트릭 전체처럼 읽혔다.
  const latest = hasData && !pointsError ? series.flatMap(item => { const row = lastRow(chartData, item.key); return row ? [{ item, t: row.t, value: row[item.key] }] : []; }) : [];
  const additive = meta.metricType === 'sum';
  const totalSeries = Math.max(read.data?.series.length ?? 0, series.length + truncatedSeries);
  // 기준을 넘은 카드는 판정이 고른 시리즈(기준에서 가장 멀리 벗어난 것)를 따른다.
  const breachedLead = status.rank === 2 && status.lead ? latest.find(entry => entry.item.signature === pointIdentity(status.lead!)) : undefined;
  const worst = breachedLead ?? worstOf(latest, rules);
  const head = single || !latest.length ? latest[0]
    : additive ? { t: Math.max(...latest.map(entry => entry.t)), value: latest.reduce((sum, entry) => sum + entry.value, 0) } : worst;
  const low = rules.length > 0 && rules.every(rule => rule.operator === 'lt' || rule.operator === 'lte');
  const aggregate = single || !head ? undefined
    : additive ? (totalSeries > latest.length ? `시리즈 ${totalSeries}개 중 ${latest.length}개 합계` : '합계')
    : low ? '최소' : '최대';
  // 지난 시간에는 지금 값과 판정 대신 그동안의 평균과 최대다. 합계로 읽는 여러 시리즈는 시각이 어긋나 최대를 더할 수 없다.
  const past = isPast(displayedWindow.range);
  const totals = past ? latest.map(({ item }) => {
    const values = chartData.map(row => row[item.key]).filter(Number.isFinite);
    return { avg: values.reduce((sum, value) => sum + value, 0) / values.length, max: Math.max(...values) };
  }) : [];
  const average = additive ? totals.reduce((sum, { avg }) => sum + avg, 0) : Math.max(...totals.map(({ avg }) => avg));
  const stale = !past && head && to - head.t > STOPPED_MS;
  const kindCaption = stat ?? (mode === 'rate' ? '초당 증가량' : undefined);
  const valueLine = (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-intra">
      <span className="whitespace-nowrap">
        {/* 기준을 넘은 카드의 수치는 상태와 같은 attn 글자다(§2.2 숫자 색은 상태가 있을 때만). */}
        <span className={`type-kpi ${!head ? 'text-text-faint' : status.rank === 2 && !past ? 'text-attn-text' : 'text-text'}`}>{head ? formatValue(past ? average : head.value) : '-'}</span>
        {head && unit && <span className={`${unitGap(unit)} type-caption text-text-faint`}>{unit}</span>}
      </span>
      {past ? head && <><span>평균</span>{(single || !additive) && <span className="whitespace-nowrap">최대 <span className="type-label tabular-nums text-text">{withUnit(formatValue(Math.max(...totals.map(({ max }) => max))), unit)}</span></span>}</>
        : aggregate && <span>{aggregate}</span>}
      {expanded && kindCaption && <span>{kindCaption}</span>}
      {/* 끊긴 메트릭은 판정보다 수신 끊김이 먼저다(보드 머리·요약 줄과 같은 말). 기준 초과는 그대로 둔다. */}
      {stale && status.rank < 2 ? <StatusLight tone="warn" label="수신 끊김" /> : !past && (expanded || status.label !== '기준 미설정') && <StatusLight tone={status.tone} label={status.label} mark={status.mark} />}
      {expanded && stale && head && <span className="whitespace-nowrap">마지막 수신 <time dateTime={meta.lastReceivedAt ?? new Date(head.t).toISOString()}>{formatTimeIn(meta.lastReceivedAt ? Date.parse(meta.lastReceivedAt) : head.t, [from, to])}</time></span>}
    </span>
  );

  // The line may be a rate but rules are raw, so skipped rate points are only worth a note beyond each stream's first.
  const streams = new Set(points.map(pointIdentity)).size;
  const flags = metricFlags(meta);
  // 격자의 다중 시리즈는 선 끝 이름표다(칩 범례는 플롯 높이의 35%를 차지했다). 넷 이상이면 가장 나쁜(규칙이 없으면 가장 큰) 셋만
  // 첫 선과 1~2단(§1.6)과 이름표로 그리고, 나머지는 회색 가는 선 묶음에 `그 밖 N개` 하나다. 시리즈별 값은 상세 보기의 표가 맡는다.
  const ranked = [...latest].sort((a, b) => (worstOf([a, b], rules) === a ? -1 : 1));
  // 상세 보기는 시리즈가 하나면 주인공 선이고, 둘 이상이면 가장 나쁜 시리즈가 첫 선이다.
  const named = expanded ? [...ranked.map(entry => entry.item), ...series.filter(item => !ranked.some(entry => entry.item === item))]
    : series.length <= 3 ? series : ranked.slice(0, 3).map(entry => entry.item);
  const plotSeries = series.map(item => {
    const rank = named.indexOf(item);
    const style = rank < 0 ? tierStyle('rest')
      : expanded && single ? tierStyle('hero') : seriesStyle(rank);
    return { key: item.key, label: single ? title : item.label, muted: rank < 0, lead: rank === 0, ...style };
  });
  const rest = totalSeries - named.length;
  const restKey = plotSeries.find(item => item.muted)?.key;
  const ends = single || expanded ? [] : [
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
      // 카드 제목은 번역했든 못 했든 같은 글꼴의 표시 이름이다(metricTitle). 원래 이름은 상세 보기 머리에만 mono로 둔다.
      // 상세 보기는 대화 상자 머리가 제목이고 틀이라, 카드는 제목·테두리·여백 없이 내용만 그린다(테두리와 여백이 두 겹이었다).
      title={expanded ? undefined : title}
      unit={expanded ? undefined : kindCaption}
      bare={expanded}
      className="min-w-0"
      // 격자의 카드끼리 머리 줄과 본문 줄을 나눠 갖는다: 현재 값 줄이 두 줄로 접힌 카드가 있어도 같은 줄 플롯의 위 선이 같고,
      // 아래 안내 줄(시리즈 생략 등)이 있는 카드와 없는 카드의 높이가 같다(남는 높이는 안내 없는 카드의 맨 아래).
      alignRows={!expanded}
      description={valueLine}
      rightOnTitleRow
      // 휴대폰의 sm 버튼은 44px이라 제목 줄(40px)보다 높다. 2px씩 당겨 제목 → 현재 값 4px를 지킨다.
      right={<div className={`flex items-center max-sm:-my-0.5 ${expanded ? 'gap-3' : 'gap-1'}`}>
        {/* 상세 보기의 평균·최대는 현재 값 줄 오른쪽이다. 현재 값은 머리가 크게 보이니 다시 쓰지 않는다. */}
        {expanded && single && hasData && !past && <ChartSummary values={chartData.map(row => row[series[0].key])} unit={unit} valueFormatter={formatValue} />}
        {!expanded && onExpand && <IconButton icon={Maximize2} label={`${title} 상세 보기`} tone="quiet" size="sm" onClick={onExpand} />}
        {expanded && onPin && <Button variant={pinned ? 'secondary' : 'ghost'} size="sm" aria-label={`${title} ${pinned ? '고정 해제' : '고정'}`} aria-pressed={pinned} aria-disabled={pinDisabled || undefined} title={pinDisabled ? `메트릭은 ${MAX_PINS}개까지 고정할 수 있습니다` : undefined} onClick={onPin}><Pin /></Button>}
        {!expanded && pinned && <span className="inline-flex items-center text-text-muted"><Pin aria-hidden="true" className="size-4" /><span className="sr-only">고정됨</span></span>}
      </div>}
    >
      {/* 카드 본문: 차트 위아래의 줄은 8px(label), 맨 아래 수집 정보는 24px(group)이다. 간격은 이 두 묶음이 갖는다. */}
      <div className="page-stack">
        <div className="space-y-label">
      {expanded && <div className="space-y-label">
        {meta.description && <p className="type-body text-text-muted">{meta.description}</p>}
        {flags.length > 0 && <div className="flex flex-wrap gap-3">{flags.map(flag => <StatusLight key={flag.label} {...flag} />)}</div>}
        <MetricExplorerControls data={read.options} pending={read.pending} sum={meta.metricType === 'sum'} mode={mode} />
        <dl aria-label="메트릭 정보" className="flex flex-wrap gap-x-5 gap-y-2 type-caption text-text-muted">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <dt>마지막 측정</dt>
            <dd><time dateTime={meta.lastAt}>{formatDateTime(meta.lastAt)}</time></dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-1.5">
            <dt>마지막 수신</dt><dd>{meta.lastReceivedAt ? <time dateTime={meta.lastReceivedAt}>{formatDateTime(meta.lastReceivedAt)}</time> : '기록 없음'}</dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-1.5">
            <dt>조회 기간</dt>
            <dd>{formatDateTimeRange(from, to)}</dd>
          </div>
        </dl>
      </div>}
      {/* 격자는 16개가 한꺼번에 새로고침한다 — 안내 줄이 카드마다 생겼다 사라지며 격자를 흔들지 않게 상세 보기에만 둔다. */}
      {expanded && read.pending && read.data && <p role="status" className="type-body text-text-muted">메트릭을 새로고침하는 중…</p>}
      {quantiles?.truncated && <p role="status" className="type-body text-text-muted">포인트가 50,000개를 넘어 값 분포를 계산하지 못했습니다. 기간을 줄이거나 Attribute 필터를 추가하세요.</p>}
      {expanded && histogram && !pointsError && read.data !== null && (quantilesLoading || quantilesError) && (
        <div role={quantilesError ? 'alert' : 'status'} className="mb-4 flex flex-wrap items-center gap-3">
          <p className="type-body text-text-muted">{quantilesError ? '선택한 시리즈의 값 분포를 불러오지 못했습니다' : '선택한 시리즈의 값 분포를 불러오는 중…'}</p>
          {quantilesError && <Button variant="secondary" size="sm" onClick={read.retry}>값 분포 다시 불러오기</Button>}
        </div>
      )}
      {expanded && !pointsError && read.data !== null && quantiles && !quantiles.truncated && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 surface-sunken px-3 py-1.5">
          <span className="type-caption text-text-muted">선택한 시리즈의 값 분포</span>
          <ChartStats items={[
            { label: 'p50', value: formatValue(quantiles.p50 * factor), unit },
            { label: 'p95', value: formatValue(quantiles.p95 * factor), unit },
            { label: 'p99', value: formatValue(quantiles.p99 * factor), unit },
            { label: '표본', value: quantiles.count.toLocaleString(), unit: '건' },
          ]} />
          {quantiles.exemplars && quantiles.exemplars.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="type-caption text-text-muted">값이 큰 트레이스</span>
              {quantiles.exemplars.map(exemplar => (
                <Button
                  key={exemplar.traceId}
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveTraceId(exemplar.traceId)}
                  title={`${exemplar.traceId} 트레이스 열기`}
                >
                  <ChartGantt />
                  {withUnit(formatValue(exemplar.value * factor), unit)}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {pointsError ? (
        <div role="alert" className="flex flex-col items-center justify-center gap-label surface-sunken px-4 text-center" style={{ height: CHART_HEIGHT }}>
          <p className="type-label text-text">메트릭을 불러오지 못했습니다</p>
          <p className="type-body text-text-muted">{pointsError}</p>
          <Button variant="secondary" size="sm" onClick={read.retry}>다시 시도</Button>
        </div>
      ) : !read.data ? (
        <ChartSkeleton />
      ) : !hasData ? (
        mode === 'rate' && points.length > 0 ? <div className="flex items-center justify-center text-center type-body text-text-muted" style={{ height: CHART_HEIGHT }}>초당 증가량을 계산할 수 없습니다. monotonic sum이어야 하고, 시작 시각이 있는 포인트가 연속으로 있어야 합니다.</div> : <ChartEmpty />
      ) : (
        // 차트 → 범례·시리즈 표·잘림 안내 8px(label).
        <div className="space-y-label">
          {/* 보드가 SharedTimeCursor로 감싸면 모든 차트가 한 커서를 나눠 갖고, 혼자 놓이면 자기 커서를 쓴다. */}
          <SharedTimeCursor inherit>
            <NearScreen always={expanded}><SteadyPlot title={title} rows={chartData} series={plotSeries} hero={expanded && single} mode={mode} unit={unit} theme={theme}
              window={[from, to]} maxValue={maxValue} formatValue={formatValue} thresholds={thresholds} breach={breach} ends={ends} /></NearScreen>
          </SharedTimeCursor>
          {expanded && !single && (
            <div data-scroll-x className="overflow-x-auto">
              <ChartStatsLegend
                currentLabel={mode === 'rate' ? '최근 계산값' : undefined}
                series={series.map((item, index) => ({
                  label: item.label,
                  color: plotSeries[index].color,
                  dash: plotSeries[index].dash,
                  values: chartData.map(row => Number(row[item.key])),
                }))}
                unit={unit}
                valueFormatter={formatValue}
              />
            </div>
          )}
          {truncatedSeries > 0 && <p className="type-body text-text-muted">{`Attribute 조합이 많아 시리즈 ${MAX_METRIC_SERIES}개만 표시합니다(${truncatedSeries}개 생략).`}</p>}
        </div>
      )}

      {/* A cumulative stream's first point never has a rate; only skips beyond that are worth a note. */}
      {expanded && skippedRatePoints > streams && hasData && <p className="type-body text-text-muted">{`시작 시각이 없거나, 재시작됐거나, 구간이 겹친 포인트 ${skippedRatePoints}개는 증가량을 계산하지 않았습니다.`}</p>}
      {read.data?.pointsTruncated && <p role="status" className="type-body text-text-muted">{`선택한 시리즈의 최근 포인트 ${read.data.pointLimit.toLocaleString()}개만 표시합니다. 기간을 줄이거나 Attribute 필터를 추가하세요.${histogram ? ' 값 분포는 조회 기간 전체로 계산합니다.' : ''}`}</p>}
      {expanded && selected === '[]' && <p className="type-body text-text-muted">선택한 시리즈가 없습니다. 시리즈를 선택하거나 기본값으로 되돌리세요.</p>}
        </div>
      {expanded && points.length > 0 && <details className="group">
        {/* 기본 ▶ 삼각형 대신 다른 접힘 줄(API 제외 경로 등)과 같은 공용 접힘 줄이다. */}
        <summary className={FOLD_SUMMARY}>수집 정보<FoldChevron /></summary>
        <p className="mb-3 type-caption text-text-muted">가장 최근 포인트의 Resource와 Scope입니다.</p>
        <dl className="space-y-label type-caption text-text-muted">{Object.entries(points[points.length - 1]?.resource ?? {}).map(([key, value]) => <div key={key} className="grid gap-1 sm:grid-cols-2"><dt className="break-all font-mono">{key}</dt><dd className="break-all">{value}</dd></div>)}</dl>
        <p className="mt-3 break-all type-caption text-text-muted">Scope: {points[points.length - 1]?.scope?.name || '기록 없음'} {points[points.length - 1]?.scope?.version}</p>
      </details>}
      </div>
      {activeTraceId && <TracePanel traceId={activeTraceId} target={source.kind === 'direct' ? { kind: 'direct', observedServiceId: source.observedServiceId } : { kind: 'agent', agentId: source.agentId, serviceKey: source.serviceKey }} onClose={() => setActiveTraceId(null)} />}
    </ChartCard>
  );
}

/**
 * 화면에 가까워지면 그리고, 한 번 그린 뒤에는 그대로 둔다. 서버의 전체 보기는 차트가 수십 개라 한꺼번에 그리면
 * 보이는 차트까지 몇 초씩 늦게 바뀐다. 그 전에는 차트와 같은 높이의 빈자리라 스크롤이 밀리지 않는다.
 */
function NearScreen({ always, children }: { always: boolean; children: ReactNode }) {
  const [near, setNear] = useState(always);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (near || !ref.current) return;
    // 화면 하나만큼 앞에서 그린다. 본문이 스크롤러라 여백이 먹도록 그 스크롤러를 기준으로 삼는다.
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setNear(true); },
      { root: ref.current.closest('[data-scroll-y]'), rootMargin: '100% 0px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near]);
  return near ? children : <div ref={ref} style={{ height: CHART_HEIGHT }} />;
}

type PlotProps = Parameters<typeof MetricPlot>[0];
/** 기간을 누르면 새 값이 오기 전에 카드가 한 번 다시 그려진다. 그릴 값이 같으면 플롯은 건너뛴다(차트 8개에 0.2초). `formatValue`는 rows와 thresholds로 정해진다. */
const SteadyPlot = memo(MetricPlot, (a, b) => {
  const values = ({ title, hero, mode, unit, window, maxValue, series, thresholds, breach, ends }: PlotProps) => JSON.stringify([title, hero, mode, unit, window, maxValue, series, thresholds, breach, ends]);
  return a.rows === b.rows && a.theme === b.theme && values(a) === values(b);
});

/**
 * 플롯 하나 — 커서 범위(SharedTimeCursor) 안에서 그려야 해서 따로 둔다. Recharts 툴팁·syncId는 쓰지 않는다:
 * 포인터와 방향키가 고른 시각을 보드 전체에 나누고, 각 차트의 TimeReadout이 그 시각의 선과 값을 그린다.
 */
function MetricPlot({ title, rows, series, hero, mode, unit, theme, window: [from, to], maxValue, formatValue, thresholds, breach, ends }: {
  title: string; rows: Row[]; series: { key: string; label: string; color: string; width: number; dash?: string; muted: boolean; lead: boolean }[];
  /** 상세 보기의 시리즈 하나: 주인공 선(번짐). 격자에는 주인공이 없다. */
  hero: boolean; mode: 'raw' | 'rate';
  unit: string; theme: ChartTheme; window: [number, number]; maxValue: number; formatValue: (value: number) => string;
  thresholds: AlertRule[]; breach?: { value: number; color: string; event: ChartEvent };
  /** 선 끝 이름표(격자의 다중 시리즈). key는 이름표가 붙을 시리즈다. */
  ends: { key: string; text: string; swatch: { color: string; dash?: string }; collapsedCount?: number }[];
}) {
  const gradientId = useId().replace(/[^\w-]/g, '');
  const setTime = useTimeCursor();
  const kbd = useChartKeyboard(rows.length);
  // 보드의 차트는 커서 하나를 나눠 갖는다: 값 상자는 마우스·방향키가 있는 이 차트에만, 다른 차트는 세로선만 그린다.
  const [pointer, setPointer] = useState(false);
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
  const yAxis = niceYAxis(maxValue);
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
      className="relative rounded-lg"
      {...plotWindow([from, to])}
      onKeyDown={kbd.onKeyDown}
      onBlur={kbd.onBlur}
      onPointerMove={event => {
        setPointer(true);
        const time = pointerTime(event, INSET, [from, to]);
        setTime(time === null ? null : nearestRow(rows, time, tolerance)?.t ?? time);
      }}
      onPointerLeave={() => { setPointer(false); setTime(null); }}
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
          {hero && <HeroGlow id={`${gradientId}-glow`} data={lineRows[0]} dataKey={series[0].key} />}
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
        curves={curves} lines={ruleLabels(thresholds, unit, formatValue)} spans={gap ? [gap] : []}
        ends={ends.map(({ key, ...label }) => ({ ...label, id: key, points: curves[series.findIndex(item => item.key === key)] }))} />
      <TimeReadout from={from} to={to} rows={rows} series={series} theme={theme} unit={unit} format={formatValue} inset={INSET} tolerance={tolerance} showBox={pointer || kbd.index !== null} />
      <ChartKeyboardReadout srOnly>
        {kbdRow && `${formatTimeLabel(kbdRow.t)} · ${series.map(item => `${item.label} ${Number.isFinite(kbdRow[item.key]) ? withUnit(formatValue(kbdRow[item.key]), unit) : '-'}`).join(', ')}`}
      </ChartKeyboardReadout>
    </div>
  );
}

/** 공백 [a, b]마다 가운데에 값 없는 행을 넣는다. connectNulls가 꺼진 선은 거기서 끊긴다. */
function breakAtGaps(rows: Row[], gaps: [number, number][]): Row[] {
  const breaks = gaps.filter(([a, b]) => rows.some(row => row.t <= a) && rows.some(row => row.t >= b)).map(([a, b]) => ({ t: (a + b) / 2 }) as Row);
  return breaks.length ? [...rows, ...breaks].sort((x, y) => x.t - y.t) : rows;
}
