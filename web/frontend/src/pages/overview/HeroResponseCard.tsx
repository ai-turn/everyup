import { useId, useLayoutEffect, useState, type ComponentProps, type ReactNode } from 'react';
// recharts는 상세 화면과 개요의 라우트 lazy 청크(App.tsx)에만 들어간다. 개요는 주인공 차트가 첫 화면이다(DESIGN.md §4.8).
// react-doctor-disable-next-line prefer-dynamic-import
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ServiceHistoryPoint, UptimeMonitor } from '../../services/api';
import {
  CHART_HEIGHT, CHART_INITIAL_DIMENSION, CHART_MARGIN, ChartAnnotations, areaGradient, areaProps, ChartCard, ChartEmpty, ChartKeyboardReadout, ChartSkeleton, ChartTooltip, HeroGlow,
  compareTier, formatAxisValue, formatTimeLabel, gridProps, niceYAxis, plotInset, tierLabel, tierLine, tierStyle, timeXAxisProps, tooltipCursor, useChartKeyboard, useChartTheme, yAxisProps,
  type ChartTheme, type Point,
} from '../../components/charts';
import { incidentBands, incidentSpans, type ChartIncident } from '../../components/charts/incidentSpans';
import { LABEL_H } from '../../components/charts/chartLabels';
import { LoadErrorBanner, SegmentedControl, Tooltip as Hint } from '../../components/common';
import { formatDuration, formatIncidentTime, withUnit } from '../../utils/incidentFormat';
import { averageLatency, bucketLatency, pickCompares, stackLabels } from './heroMonitor';

export type HeroPeriod = '1h' | '6h' | '24h';

const PERIODS: { value: HeroPeriod; label: string; ms: number; step: number }[] = [
  { value: '1h', label: '1시간', ms: 3_600_000, step: 120_000 },
  { value: '6h', label: '6시간', ms: 6 * 3_600_000, step: 300_000 },
  { value: '24h', label: '24시간', ms: 24 * 3_600_000, step: 1_200_000 },
];
const MARGIN = { ...CHART_MARGIN, top: 12, right: 12 };
/** 넓은 화면에서 플롯 오른쪽에 따로 두는 이름표 자리(px, 플롯과의 간격 8px 포함). 이보다 긴 이름은 말줄임 + 툴팁이다. */
const GUTTER = 152;
/** 이름표 자리를 두는 차트 폭. 이보다 좁으면 이름표를 플롯 안 선 옆에 단다(placeLabels). */
const GUTTER_MIN_WIDTH = 560;
const ms = (value: number) => withUnit(Math.round(value).toLocaleString(), 'ms');

/**
 * 개요의 주인공 차트(DESIGN.md §4.8): 지금 가장 나쁜 업타임 모니터의 체크 응답 시간. 주인공 선(강조색, 번짐)과 비교 선 최대 셋(중립 단계),
 * 장애 띠와 그 시작의 crit 파선, 모든 선 끝의 이름표. 머리는 대표 값(장애 중이면 `응답 없음`) → 보조 줄 → 오른쪽 기간이다.
 * `buckets`가 없으면 아직 이 기간을 불러오지 않았다(뼈대). 일시정지한 모니터뿐이면 `hero`가 없고 까닭을 말한다.
 */
export function HeroResponseCard({ hero, monitors, period, onPeriodChange, buckets, failed, incidents, now }: {
  hero?: UptimeMonitor;
  monitors: readonly UptimeMonitor[];
  period: HeroPeriod;
  onPeriodChange: (period: HeroPeriod) => void;
  buckets?: Record<string, ServiceHistoryPoint[]>;
  failed: boolean;
  /** 주인공 모니터의 장애(진행 중 + 이 기간에 끝난 것). */
  incidents: ChartIncident[];
  now: number;
}) {
  const id = useId().replace(/[^\w-]/g, '');
  const { label: periodLabel, ms: periodMs, step } = PERIODS.find((item) => item.value === period) ?? PERIODS[0];
  const domain: [number, number] = [now - periodMs, now];
  const down = isDown(hero);

  const { compares, series, rows, curves, heroValues, yAxis } = chartSeries(hero, monitors, buckets, domain, step);
  const last = heroValues[heroValues.length - 1];
  const value = headValue(hero, down, last);
  const sub = !buckets && !down ? `${periodLabel} 평균 ${failed ? '확인 불가' : '불러오는 중'}` : headSub(hero, down, last, averageLatency(hero && buckets ? buckets[hero.id] ?? [] : []), periodLabel, now);

  // 경과는 바로 위 보조 줄이 말하므로 이름표는 `장애`뿐이다.
  const spans = incidentSpans(incidents, domain).map((span) => ({ ...span, text: '장애' }));
  const ends = series.map((monitor, s) => ({ id: monitor.id, text: monitor.name, points: curves[s], ...tierLabel(s === 0 ? 'hero' : compareTier(s - 1)) }));
  // 체크 기록이 부족하다: 주인공 선이 그려지려면 성공한 버킷이 둘 이상 있어야 한다. 장애 중이면 끊긴 선과 장애 띠가 그 자체로 말한다.
  const sparse = !down && heroValues.length < 2;

  return (
    <ChartCard as="h2" fill title={hero ? `${hero.name} 체크 응답 시간` : '체크 응답 시간'}
      right={hero && <SegmentedControl ariaLabel="기간" size="sm" value={period} onChange={onPeriodChange} options={PERIODS.map(({ value: v, label }) => ({ value: v, label }))} />}
      description={hero && <div data-hero-head>
        <p data-hero-value className="type-kpi tabular-nums text-text">{value}</p>
        <p className="mt-intra type-caption-stack text-text-muted">{sub}</p>
      </div>}>
      <div className="flex flex-1 flex-col gap-heading">
        {failed && <LoadErrorBanner inline role="status" title="응답 시간을 불러오지 못했습니다"
          message={buckets ? '이전에 불러온 기록입니다.' : undefined} />}
        {!hero ? <ChartEmpty text="모든 모니터가 일시정지 중입니다. 모니터를 재개하면 응답 시간이 표시됩니다." />
          : !buckets ? !failed && <ChartSkeleton />
          : <HeroPlot id={id} hero={hero} compares={compares} rows={rows} curves={curves} yAxis={yAxis} spans={spans} ends={ends} domain={domain}
            caption={`${hero.name} 체크 응답 시간, ${periodLabel}. ${value}.`} down={down} sparse={sparse && `${periodLabel} 동안 체크 기록이 부족해 추이를 그릴 수 없습니다.`} />}
      </div>
    </ChartCard>
  );
}

/** 장애 중: 켜져 있고 unhealthy이며 점검 중이 아니다. */
const isDown = (hero?: UptimeMonitor) => Boolean(hero?.isActive && hero.status === 'unhealthy' && !hero.maintenance);

/** 대표 값: 장애 중이면 `응답 없음`, 아니면 마지막 값. */
const headValue = (hero: UptimeMonitor | undefined, down: boolean, last: number | undefined) => !hero || (!down && last === undefined) ? '-' : down ? '응답 없음' : ms(last!);

/** 주인공과 비교 선의 행. 버킷 칸을 모두 깐다: 버킷이 빠진 시간(체크 없음)에 선이 이어지지 않고 끊긴다. */
function chartSeries(hero: UptimeMonitor | undefined, monitors: readonly UptimeMonitor[], buckets: Record<string, ServiceHistoryPoint[]> | undefined, domain: [number, number], step: number) {
  const compares = hero && buckets ? pickCompares(monitors, hero.id, buckets) : [];
  const series = hero ? [hero, ...compares] : [];
  const values = series.map((monitor) => new Map((buckets?.[monitor.id] ?? []).map((point) => [Math.floor(Date.parse(point.time) / step) * step, bucketLatency(point)])));
  const start = Math.floor(domain[0] / step) * step;
  const rows = Array.from({ length: Math.floor((domain[1] - start) / step) + 1 }, (_, i) => {
    const t = start + i * step;
    return Object.fromEntries([['t', t], ...series.map((_, s) => [`s${s}`, values[s].get(t) ?? null])]) as Record<string, number | null>;
  });
  const curves: Point[][] = series.map((_, s) => rows.map((row) => [row.t as number, row[`s${s}`]]));
  const heroValues = curves[0]?.map(([, value]) => value).filter((value): value is number => value !== null && value !== undefined) ?? [];
  const yAxis = niceYAxis(Math.max(1, ...curves.flat().map(([, value]) => value ?? 0)));
  return { compares, series, rows, curves, heroValues, yAxis };
}

/** 대표 값 아래 보조 줄: 장애 중이면 `21:05부터 6분째, 직전 382 ms`, 아니면 `1시간 평균 210 ms`(불러오는 중과 실패는 부르는 쪽이 말한다). */
function headSub(hero: UptimeMonitor | undefined, down: boolean, last: number | undefined, average: number | undefined, periodLabel: string, now: number): ReactNode {
  if (!down || !hero) return average === undefined ? `${periodLabel} 체크 기록 없음` : `${periodLabel} 평균 ${ms(average)}`;
  const outage = hero.activeIncident;
  const elapsed = outage ? Math.max(0, Math.round((now - Date.parse(outage.startedAt)) / 1000)) : 0;
  return <>{outage && <span className="text-crit-text">{formatIncidentTime(outage.startedAt)}부터 {formatDuration(elapsed)}째</span>}{last !== undefined && <>{outage && ', 장애 '}직전 {ms(last)}</>}</>;
}

/** 주인공 차트의 플롯: 장애 띠와 시작 파선, 비교 선(중립 단계), 주인공 채움·번짐·선, 선 끝 이름표. */
function HeroPlot({ id, hero, compares, rows, curves, yAxis, spans, ends, domain, caption, down, sparse }: {
  id: string;
  hero: UptimeMonitor;
  compares: UptimeMonitor[];
  rows: Record<string, number | null>[];
  curves: Point[][];
  yAxis: ReturnType<typeof niceYAxis>;
  spans: ReturnType<typeof incidentSpans>;
  ends: ComponentProps<typeof ChartAnnotations>['ends'];
  domain: [number, number];
  caption: string;
  /** 주인공이 장애 중이다: 선이 먼저 끊겨 이름표를 오른쪽 자리가 아니라 선 끝에 단다. */
  down: boolean;
  /** 체크 기록이 부족하면 그 까닭(선 대신 이 문장). */
  sparse: string | false;
}) {
  const theme = useChartTheme();
  const kbd = useChartKeyboard(rows.length);
  const picked = kbd.index === null ? undefined : rows[kbd.index];
  const [ref, size] = useBox<HTMLElement>();
  if (sparse) return <ChartEmpty text={sparse} />;
  // 넓으면 오른쪽 이름표 자리에 선 끝 높이로 왼쪽 정렬해 둔다(시안). 장애로 먼저 끊긴 선은 그 자리에서 멀어 선 위에 그대로 단다.
  const wide = size.width >= GUTTER_MIN_WIDTH;
  const margin = wide ? { ...MARGIN, right: GUTTER } : MARGIN;
  const inset = plotInset(margin);
  const valued = (points: Point[]) => points.filter((point): point is [number, number] => point[1] !== null && point[1] !== undefined);
  const last = (points: Point[]) => valued(points)[valued(points).length - 1] as [number, number] | undefined;
  const inGutter = (id: string) => wide && !(down && id === hero.id);
  const gutter = (ends ?? []).filter((end) => inGutter(end.id));
  const onPlot = (ends ?? []).filter((end) => !inGutter(end.id));
  const plotHeight = size.height - inset.top - inset.bottom;
  const [y0, y1] = yAxis.domain;
  const lastValue = (points: Point[]) => last(points)?.[1] ?? y0;
  const tops = stackLabels(gutter.map((end) => plotHeight * (1 - (lastValue(end.points) - y0) / (y1 - y0 || 1)) - LABEL_H / 2), plotHeight, LABEL_H);
  return (
  // 방향키로 시간대를 옮긴다. recharts의 accessibilityLayer는 숫자(시간) 축에서 방향키가 먹지 않는다(useChartKeyboard).
  <figure ref={ref} className="relative flex-1 rounded-lg" style={{ minHeight: CHART_HEIGHT }} role="group" tabIndex={0} data-plot onKeyDown={kbd.onKeyDown} onBlur={kbd.onBlur}
    aria-label={`${hero.name} 체크 응답 시간 추이. 좌우 방향키로 시간대 이동`} aria-describedby={`${id}-caption`}>
    <figcaption id={`${id}-caption`} className="sr-only">
      {caption}
      {compares.length > 0 && ` 비교: ${compares.map((monitor) => monitor.name).join(', ')}.`}
      {spans.length > 0 && ` 장애 ${spans.length}건.`}
    </figcaption>
    <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
      <ComposedChart data={rows} margin={margin} accessibilityLayer={false}>
        {areaGradient(`${id}-fill`, tierStyle('hero').color)}
        <CartesianGrid {...gridProps(theme)} />
        <XAxis {...timeXAxisProps(theme, domain)} />
        <YAxis {...yAxisProps(theme)} {...yAxis} tickFormatter={(tick: number) => formatAxisValue(tick, 'ms', yAxis.ticks)} />
        {incidentBands(spans)}
        {/* 장애 시작은 crit 파선이다(띠만으로는 시작 시각이 흐리다). */}
        {spans.filter((span) => span.x1 > domain[0]).map((span) => (
          <ReferenceLine key={`${span.id}-start`} x={span.x1} stroke="var(--crit)" strokeDasharray="3 3" ifOverflow="hidden" />
        ))}
        <Tooltip cursor={tooltipCursor(theme)} isAnimationActive={false} wrapperStyle={{ zIndex: 1 }}
          content={(props) => <ChartTooltip {...(props as object)} unit="ms" theme={theme as ChartTheme} valueFormatter={(v) => Math.round(v).toLocaleString()} />} />
        {/* 뒤에 그린 선이 위에 온다: 비교 선 → 번짐 → 주인공. */}
        {[...compares.keys()].reverse().map((k) => (
          <Line key={compares[k].id} {...tierLine(compareTier(k), theme)} dataKey={`s${k + 1}`} name={compares[k].name} />
        ))}
        {/* 주인공 선만 아래 채움(accent 20% → 0)과 번짐이 있다(§1.6). 장애 중에도 선은 상태색이 아니라 강조색이라 번짐을 그대로 둔다. */}
        <Area {...areaProps(`${id}-fill`)} dataKey="s0" />
        <HeroGlow id={`${id}-glow`} dataKey="s0" />
        <Line {...tierLine('hero', theme)} dataKey="s0" name={hero.name} />
        {picked && <ReferenceLine x={picked.t as number} stroke="var(--control-border)" strokeDasharray="3 3" />}
      </ComposedChart>
    </ResponsiveContainer>
    <ChartAnnotations inset={inset} x={domain} y={yAxis.domain} curves={curves} spans={spans} ends={onPlot} />
    {gutter.map((end, i) => (
      <Hint key={end.id} content={end.text} overflow>
        <span data-chart-label="" className={`absolute flex items-center type-label-sm ${end.tone === 'strong' ? 'text-text' : 'text-text-muted'}`}
          style={{ left: size.width - GUTTER + 8, width: GUTTER - 8, top: inset.top + tops[i], height: LABEL_H }}>
          {end.swatch && <svg aria-hidden="true" width="12" height="2" className="mr-1 shrink-0"><line x1="0" y1="1" x2="12" y2="1" stroke={end.swatch.color} strokeWidth="2" strokeDasharray={end.swatch.dash} /></svg>}
          <span data-overflow className="truncate">{end.text}</span>
        </span>
      </Hint>
    ))}
    <ChartKeyboardReadout>
      {picked && `${formatTimeLabel(picked.t as number)}, ${[hero, ...compares].map((monitor, s) => `${monitor.name} ${picked[`s${s}`] === null ? '기록 없음' : ms(picked[`s${s}`]!)}`).join(', ')}`}
    </ChartKeyboardReadout>
  </figure>
  );
}

/** 요소의 크기(px). 처음 그릴 때는 0이다. 콜백 ref라 요소가 나중에 생기거나 바뀌어도(기록 부족 → 차트) 다시 잰다. */
function useBox<T extends HTMLElement>() {
  const [el, ref] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const update = () => setSize((prev) => prev.width === el.clientWidth && prev.height === el.clientHeight ? prev : { width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [ref, size] as const;
}
