import { incidentBands, incidentSpans, type ChartIncident } from '../../components/charts/incidentSpans';
import { useCallback, useId, useMemo, useRef, type KeyboardEvent, type ReactNode } from 'react';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import {
  ResponsiveContainer, Area, ComposedChart, Line, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine,
} from 'recharts';
import {
  CHART_MARGIN, CHART_INITIAL_DIMENSION, ChartAnnotations, ChartCard, ChartSpanRow, ChartKeyboardReadout, ChartEmpty, ChartSkeleton, ChartStats, ChartTooltip, LEVEL_MARK, LevelBlock, DEPLOY_COLOR, areaGradient, areaProps,
  fillBuckets, formatAxisValue, formatTimeLabel, gridProps, levelBarShape, levelPatternId, levelPatterns, lineDot, lineProps, niceTicks, niceYAxis, timeXAxisProps,
  cardTooltipProps, CardTooltip, useHoverOwner, useChartKeyboard, useChartTheme, yAxisProps, type LevelMark, type TooltipPayloadItem,
  plotInset, plotWindow, type Point, type SpanLabel, HeroGlow, tierLabel, tierLine, tierStyle, SELECTED_AREA,
} from '../../components/charts';
import { api, type AgentEvent, type ApiRequestStatBucket } from '../../services/api';
import { ContainerName, LoadErrorBanner, type GlobalTimeRange } from '../../components/common';
import { isPast, rangeName } from '../../components/common/timeRange';
import { useRetentionNote } from '../../hooks/useRetentionNote';
import { staleClass, useHeldQuery } from '../../hooks/useHeldQuery';
import { formatDateTimeRange, formatDuration, formatTableTime, hasDatedTimes, withUnit } from '../../utils/incidentFormat';
import { deployEvent } from '../docker/containerValues';
import { useRequestWindow, type RequestWindow } from './useRequestQuery';
import { requestStep, errorRateFigure, errorRateText, fewRequestsText } from './requestInsights';
import { agentSummary, directSummary, type SummaryFetch } from './recentRequestStatus';
import { RecentRequestStrip } from './RecentRequests';
import { X } from 'lucide-react';

/**
 * 요청 상태의 표지 — 로그 레벨과 같은 문법(LEVEL_MARK, DESIGN §1.5): 5xx 채움, 4xx 테두리, 2xx 옅은 채움(`fill-neutral`), 3xx·기타 빗금(`wait`).
 * 2xx는 평소 요청이라 중립색이다: 상태색이면 5xx·4xx가 덜 튀고, 차트 색(파랑)이면 아래 p95 주인공 선과 경쟁했다.
 * 쌓은 막대와 툴팁이 같은 표지를 쓴다. 분류 이름은 플롯 위 단 이름 줄에 견본과 함께 둔다: 막대 위 이름표는 오류 구간을 가렸다.
 */
const STATUS_MARK: Record<ClassKey, LevelMark> = {
  c2: { ...LEVEL_MARK.info, color: 'var(--fill-neutral)' },
  c3: { ...LEVEL_MARK.debug, color: 'var(--wait)' },
  c4: LEVEL_MARK.warn,
  c5: LEVEL_MARK.error,
  other: { ...LEVEL_MARK.trace, color: 'var(--wait)' },
};
type ClassKey = 'c2' | 'c3' | 'c4' | 'c5' | 'other';
// 쌓는 순서: 2xx가 바닥, 5xx가 맨 위라 오류가 막대 꼭대기에서 바로 보인다.
const CLASSES: { key: ClassKey; label: string }[] = [
  { key: 'c2', label: '2xx' }, { key: 'c3', label: '3xx' }, { key: 'c4', label: '4xx' }, { key: 'c5', label: '5xx' }, { key: 'other', label: '기타' },
];

// Week-over-week overlay: a slow regression never trips an alert, but it stands out
// against the same hours last week. A week is a whole number of buckets for every
// range, so shifted buckets land on the same slots.
const WEEK_MS = 7 * 24 * 3600_000;
/** 응답 시간 단은 공용 시간 눈금까지 포함한다. */
const LINE_HEIGHT = 120;
const ERROR_HEIGHT = 76;
/** 세 단(요청·오류율·응답 시간)을 모두 그린 높이. 불러오는 동안 같은 높이를 잡아 아래 표가 밀리지 않는다. */
const PANES_HEIGHT = 414;
const PANE_TITLE_CLASS = 'mb-intra type-label-sm text-text-muted';
/** 요청 수 축의 최소 상한(건). 1건이 플롯을 꽉 채운 막대가 되어 큰 사건처럼 보였다(표의 `TrendCells` minScale과 같은 생각). */
const MIN_COUNT_SCALE = 4;
/** 모든 단의 시간축과 장애 띠를 같은 X 위치에 맞춘다. */
const Y_WIDTH = 60;
/** 위 두 단은 공용 시간 눈금 없이 그린다. */
const BAR_MARGIN = { ...CHART_MARGIN, bottom: 6 } as const;
const LINE_MARGIN = CHART_MARGIN;
const BAR_INSET = plotInset(BAR_MARGIN, Y_WIDTH, 0);
const LINE_INSET = plotInset(LINE_MARGIN, Y_WIDTH);

interface SharedProps {
  refreshKey?: number;
  range: GlobalTimeRange;
  /** 기간 고르기를 이 카드의 머리에 두는 화면(장애)에서 넘긴다. 합계는 제목 아래로 내려간다. */
  controls?: ReactNode;
  window?: RequestWindow;
  /** 요청이 하나도 없을 때 그린다. 없으면 아무것도 그리지 않는다(아래 요청 목록이 빈 상태를 맡는 화면). */
  empty?: ReactNode;
  /** 같은 서버의 업타임 장애나 이 앱의 규칙 위반. 차트에 띠로 그려 요청 오류와 같은 축에서 보인다. */
  incidents?: ChartIncident[];
  /** 차트에서 고른 구간의 시작(epoch ms). 아래 목록이 이 구간으로 좁아진다. */
  selectedAt?: number;
  onSelectBucket?: (at: number | undefined) => void;
}

interface AgentProps extends SharedProps {
  agentId: string;
  /** Omit for a project-level rollup across all of the agent's services. */
  serviceKey?: string;
}

interface DirectProps extends SharedProps {
  observedServiceId: string;
}

type RequestTrendSource =
  | { kind: 'agent'; agentId: string; serviceKey?: string }
  | { kind: 'direct'; observedServiceId: string };

interface ChartPoint {
  t: number;
  count: number;
  c2: number;
  c3: number;
  c4: number;
  c5: number;
  other: number;
  errors: number;
  errorRate: number | null; // percent; null when the bucket had no requests
  p50: number | null;
  p95: number | null;
  // Same slot one week earlier.
  prevCount: number | null;
  prevP95: number | null;
}

const NO_BUCKETS: ApiRequestStatBucket[] = [];

function ServiceRequestTrends({
  source,
  refreshKey,
  range,
  controls,
  window: controlledWindow,
  empty = null,
  incidents = [],
  selectedAt,
  onSelectBucket,
}: SharedProps & { source: RequestTrendSource }) {
  const fallbackWindow = useRequestWindow(range, refreshKey);
  const window = controlledWindow ?? fallbackWindow;
  const patterns = useId().replace(/[^\w-]/g, '');
  const syncId = useId();
  const hover = useHoverOwner<'count' | 'errors' | 'latency'>();
  const sourceKind = source.kind;
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : undefined;
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';
  const fetchSummary = useMemo<SummaryFetch>(() => sourceKind === 'direct' ? directSummary(observedServiceId) : agentSummary(agentId, serviceKey),
    [sourceKind, observedServiceId, serviceKey, agentId]);

  const load = useCallback(async () => {
    const { from, to } = window;
    const stats = (params: { from: string; to: string }) => sourceKind === 'direct'
      ? api.getObservedServiceRequestStats(observedServiceId, params)
      : serviceKey
        ? api.getAgentServiceRequestStats(agentId, serviceKey, params)
        : api.getAgentRequestStats(agentId, params);
    const lastWeek = (time: string) => new Date(Date.parse(time) - WEEK_MS).toISOString();
    // 지난주와 배포는 없어도 차트를 그린다. 함께 기다려야 기간을 바꿀 때 막대·지난주·배포가 한꺼번에 바뀐다.
    const [current, previous, deploys] = await Promise.all([
      stats({ from, to }),
      // 7일이 넘으면 지난주가 이번 기간과 겹친다.
      Date.parse(to) - Date.parse(from) > WEEK_MS ? NO_BUCKETS : stats({ from: lastWeek(from), to: lastWeek(to) }).then(result => result.buckets, () => NO_BUCKETS),
      // Deploy markers: "did this start before or after the rollout?" Agent sources only.
      sourceKind === 'agent' ? api.getAgentDeploys(agentId, { from, to, key: serviceKey }).then(d => d ?? [], (): AgentEvent[] => []) : [],
    ]);
    return { buckets: current.buckets, prevBuckets: previous, deploys, window, range };
  }, [agentId, serviceKey, observedServiceId, sourceKind, window, range]);
  const { data: held, stale, error, retry, retrying } = useHeldQuery(load, JSON.stringify([sourceKind, agentId, serviceKey, observedServiceId]), range);
  const plotRef = useRef<HTMLDivElement>(null);

  // 축·간격·기간 이름은 지금 고른 기간이 아니라 받은 자료의 것이다. 응답을 기다리는 동안 이전 합계에 새 기간 이름이 붙었다.
  const { buckets, prevBuckets } = held ?? { buckets: NO_BUCKETS, prevBuckets: NO_BUCKETS };
  const shownWindow = held?.window ?? window;
  const timeWindow = useMemo<[number, number]>(() => [Date.parse(shownWindow.from), Date.parse(shownWindow.to)], [shownWindow]);
  const bucketMs = requestStep(shownWindow);

  const theme = useChartTheme();

  // The server only returns buckets that had requests; an absent bucket is zero
  // requests, not missing data, so the volume bars must show it as such.
  const data: ChartPoint[] = useMemo(() => {
    const prevBySlot = new Map(prevBuckets.map((b) => [Math.floor((Date.parse(b.time) + WEEK_MS) / bucketMs) * bucketMs, b]));
    return fillBuckets(
      buckets.map((b) => ({
        t: Date.parse(b.time),
        count: b.count,
        c2: b.count2xx, c3: b.count3xx, c4: b.count4xx, c5: b.count5xx,
        other: Math.max(0, b.count - b.count2xx - b.count3xx - b.count4xx - b.count5xx),
        errors: b.errorCount,
        errorRate: b.count > 0 ? errorRatePct(b) : null,
        p50: b.timed > 0 ? b.p50 : null,
        p95: b.timed > 0 ? b.p95 : null,
      })),
      timeWindow,
      bucketMs,
      (t) => ({ t, count: 0, c2: 0, c3: 0, c4: 0, c5: 0, other: 0, errors: 0, errorRate: null, p50: null, p95: null }),
    ).map((row) => {
      const prev = prevBySlot.get(row.t);
      return {
        ...row,
        // An empty slot last week had zero requests — same rule as the current bars.
        prevCount: prevBuckets.length > 0 ? prev?.count ?? 0 : null,
        prevP95: prev && prev.timed > 0 ? prev.p95 : null,
      };
    });
  }, [buckets, prevBuckets, timeWindow, bucketMs]);
  const retention = useRetentionNote('requests', timeWindow, buckets.length ? Date.parse(buckets[0].time) : undefined);
  const kbd = useChartKeyboard(data.length);
  const kbdPoint = kbd.index === null ? undefined : data[kbd.index];

  // 이전 기간의 막대는 간격이 달라 고르지 못한다.
  const pick = stale || !onSelectBucket ? undefined : (t: number) => onSelectBucket(selectedAt === t ? undefined : t);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && kbdPoint && pick) { event.preventDefault(); pick(kbdPoint.t); return; }
    kbd.onKeyDown(event);
  };
  // 차트 어디를 눌러도 그 열의 구간이다(막대 사이 빈 자리 포함). activeLabel은 그 열의 시각이다.
  const onChartClick = pick && ((next: { activeLabel?: unknown } | null | undefined) => {
    const t = Number(next?.activeLabel);
    if (Number.isFinite(t) && t > 0) pick(t);
  });

  const nowLine = <RecentRequestStrip fetchSummary={fetchSummary} refreshKey={refreshKey} range={range} window={window} />;
  const title = '요청 추이';
  const failure = error !== null && <LoadErrorBanner inline title={held ? '최신 요청 추이를 불러오지 못했습니다' : '요청 추이를 불러오지 못했습니다'} message={held ? '이전에 불러온 정보입니다.' : error}
    retryLabel="요청 추이 다시 불러오기" onRetry={retry} retrying={retrying} />;
  // 이전 기간에 요청이 없었으면 남길 그림이 없다. 새 기간도 비었다고 말하지 않게 자리만 둔다.
  if (!held || (stale && buckets.length === 0)) {
    return <div className="page-stack">{nowLine}<ChartCard as="h2" title={title} right={controls}>{failure || <ChartSkeleton height={PANES_HEIGHT} />}</ChartCard></div>;
  }
  if (buckets.length === 0) {
    // 자기 기간 선택을 가진 차트(장애 화면)는 비어도 선택을 남긴다. 선택이 차트와 함께 사라져 6시간이 비면 넓혀 볼 길이 없었다.
    return <div className="page-stack">{nowLine}{failure}{controls
      ? <ChartCard as="h2" title={title} right={controls}><ChartEmpty text={retention?.text} /></ChartCard>
      : empty}</div>;
  }
  const { deploys } = held;

  // Latency only exists when some bucket has timed requests — access-log-only
  // services (no duration) get the volume panel alone.
  const anyLatency = buckets.some((b) => b.timed > 0);
  const totalCount = buckets.reduce((sum, b) => sum + b.count, 0);
  const totalErrors = buckets.reduce((sum, b) => sum + b.errorCount, 0);
  // 요청이 적으면 오류율 대신 오류 건수다(상태 줄과 같은 기준, `fewRequestsText`). 1건 중 1건이 `오류율 100.0%`로 읽혔다.
  const fewRequests = fewRequestsText(totalCount, totalErrors) !== null;
  const maxP95 = Math.max(0, ...buckets.filter((b) => b.timed > 0).map((b) => b.p95));
  // 막대에 쌓인 순서대로 위(5xx)부터.
  const shownClasses = CLASSES.filter((cls) => data.some((row) => row[cls.key] > 0)).reverse();
  const prevCounts = data.flatMap((d) => (d.prevCount === null ? [] : [d.prevCount]));
  const prevP95s = data.flatMap((d) => (d.prevP95 === null ? [] : [d.prevP95]));
  const maxCount = Math.max(0, ...data.map((d) => d.count), ...prevCounts);
  const maxLatency = Math.max(0, ...data.flatMap((d) => (d.p95 === null ? [] : [d.p95])), ...prevP95s);
  // 기간 합계는 차트 머리의 통계다. 위 띠의 "최근 10분"과 기준이 다르다는 것을 수치 앞의 기간 이름이 말한다(띠는 24px, 이 줄은 13px).
  // 지난 시간을 보면 위 띠가 같은 합계를 말하므로 쓰지 않는다.
  const stats = !isPast(held.range) && <ChartStats period={rangeName(held.range)} items={[
    { label: '요청', value: totalCount.toLocaleString(), unit: '건' },
    fewRequests ? { label: '오류', value: totalErrors.toLocaleString(), unit: '건' } : { label: '오류율', ...errorRateFigure(totalErrors, totalCount) },
    ...(anyLatency ? [{ label: 'p95 최대', value: maxP95.toLocaleString(), unit: 'ms' }] : []),
  ]} />;
  // 구간을 고르면 같은 자리가 그 구간의 시각과 값이 된다. 아래 표와 목록도 이 구간으로 좁아진다.
  const picked = selectedAt === undefined ? undefined : data.find((row) => row.t === selectedAt);
  const selection = selectedAt !== undefined && <div role="group" aria-label="선택한 구간" className="flex items-start gap-2 @md:items-center">
    <ChartStats period={`선택한 구간 ${formatDateTimeRange(selectedAt, selectedAt + bucketMs)}`} items={picked ? [
      { label: '요청', value: picked.count.toLocaleString(), unit: '건' },
      picked.count === 0 || fewRequestsText(picked.count, picked.errors) !== null ? { label: '오류', value: picked.errors.toLocaleString(), unit: '건' } : { label: '오류율', ...errorRateFigure(picked.errors, picked.count) },
      ...(picked.p95 === null ? [] : [{ label: 'p95', value: picked.p95.toLocaleString(), unit: 'ms' }]),
    ] : []} />
    {/* 누르면 버튼이 사라진다. 포커스를 차트로 옮겨 다른 구간을 바로 고를 수 있다. */}
    <button type="button" aria-label="구간 선택 해제" onClick={() => { onSelectBucket?.(undefined); plotRef.current?.focus(); }}
      className="-my-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-hover-fill hover:text-text"><X className="size-3.5" /></button>
  </div>;
  const countAxis = niceYAxis(Math.max(maxCount, MIN_COUNT_SCALE), '건');
  // 이름표(범례 칩 대신): 플롯 위 줄에 업타임 장애·배포·재시작, 지난주 점선 끝에 `지난주`. 상태 분류는 단 이름 줄에 있다.
  const prevCount = data.map((d): Point => [d.t, d.prevCount]);
  const p50 = data.map((d): Point => [d.t, d.p50]);
  const p95 = data.map((d): Point => [d.t, d.p95]);
  const errorAxis = niceTicks(Math.max(5, ...data.map((d) => d.errorRate ?? 0)));
  const maxErrorRate = errorAxis[errorAxis.length - 1];
  const prevP95 = data.map((d): Point => [d.t, d.prevP95]);
  const outages = incidentSpans(incidents, timeWindow, -bucketMs / 2);
  // 선과 이름표는 구간마다 하나다. 하루 100번 배포하는 서버에서 하나씩 그리면 차트가 바뀌는 데 0.6초가 걸렸다.
  const byBucket = new Map<number, AgentEvent[]>();
  for (const event of deploys) {
    const t = Math.floor(Date.parse(event.time) / bucketMs) * bucketMs;
    byBucket.set(t, [...(byBucket.get(t) ?? []), event]);
  }
  const deployBuckets = [...byBucket];
  const spans: SpanLabel[] = [
    ...outages,
    ...(deployBuckets.length > DEPLOY_LABELS
      ? [{ id: 'deploys', x1: timeWindow[0], x2: timeWindow[1], text: deployCount(deploys), tone: 'muted' as const, band: true }]
      : deployBuckets.map(([t, events]) => ({ id: `deploy-${t}`, x1: t, text: events.length > 1 ? deployCount(events) : deployEvent(events[0]).label, tone: 'muted' as const }))),
  ];
  // 두 단은 syncId로 커서를 나눠 갖는다: 상자는 마우스가 올라간 단에만 하나, 다른 단은 세로 기준선만 그린다.
  const tooltip = (pane: 'count' | 'errors' | 'latency') => (
    <Tooltip
      {...cardTooltipProps(theme)}
      content={({ active, label, payload, coordinate }) => hover.shows(pane) && (
        <CardTooltip coordinate={coordinate}><ChartTooltip
          active={active}
          label={label}
          payload={bucketRows(point(payload))}
          unit=""
          theme={theme}
          valueFormatter={(v) => (Math.round(v * 10) / 10).toLocaleString('en-US')}
          footer={(pick || deployFooter(point(payload), deploys, bucketMs, !serviceKey)) && <>
            {deployFooter(point(payload), deploys, bucketMs, !serviceKey)}
            {pick && <span className="block">{selectedAt === Number(label) ? '누르면 구간 선택을 해제합니다' : '누르면 이 구간만 표시합니다'}</span>}
          </>}
        /></CardTooltip>
      )}
    />
  );
  // 막대와 점은 구간의 시작 시각에 선다. 띠·배포 선·고른 구간도 같은 만큼(구간의 절반) 옮겨 그 막대를 감싼다(incidentSpans shift).
  // 고른 구간은 중립 채움과 테두리로 감싼다(SELECTED_AREA, 로그 발생량 차트와 같다). 장애 띠는 업타임 장애 구간이다.
  const marks = <>
    {incidentBands(outages)}
    {selectedAt !== undefined && (
      <ReferenceArea x1={selectedAt - bucketMs / 2} x2={selectedAt + bucketMs / 2} ifOverflow="hidden" {...SELECTED_AREA} />
    )}
    {kbdPoint && <ReferenceLine x={kbdPoint.t} stroke={theme.tickColor} strokeDasharray="3 3" />}
    {deployBuckets.map(([t]) => (
      <ReferenceLine key={t} x={t} stroke={DEPLOY_COLOR} strokeWidth={1.5} ifOverflow="hidden" />
    ))}
  </>;

  return (
    <div className="page-stack">
      {nowLine}
      <ChartCard as="h2" title={title} compactHeader={!controls} unit={`건 / ${formatDuration(bucketMs / 1000)}`} right={controls || selection || stats}
        description={controls ? stats : undefined}>
        <div className="space-y-label">
          {failure}
          <div ref={plotRef} tabIndex={0} role="group" aria-busy={stale} aria-label={`요청 추이. 좌우 방향키로 시점별 값을 읽습니다.${pick ? ' Enter로 그 구간만 표시합니다.' : ''}`}
            className={`relative rounded-lg ${staleClass(stale)}`} style={pick ? { cursor: 'pointer' } : undefined} onKeyDown={onKeyDown} onBlur={kbd.onBlur}>
            <div className={`${PANE_TITLE_CLASS} flex flex-wrap gap-x-3`} style={{ marginLeft: Y_WIDTH + BAR_MARGIN.left }}>
              <p>요청(건)</p>
              {shownClasses.map((cls) => <span key={cls.key} className={`inline-flex items-center gap-1 ${cls.key === 'c5' ? 'text-crit-text' : cls.key === 'c4' ? 'text-attn-text' : ''}`}>
                <LevelBlock mark={STATUS_MARK[cls.key]} className="size-2.5" />{cls.label}
              </span>)}
            </div>
            {spans.length > 0 && <ChartSpanRow left={Y_WIDTH + BAR_MARGIN.left} right={BAR_MARGIN.right} x={timeWindow} spans={spans} />}
            <div className="relative h-28 sm:h-[120px]" {...plotWindow(timeWindow)} {...hover.bind('count')}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
              <ComposedChart data={data} margin={BAR_MARGIN} syncId={syncId} accessibilityLayer={false} onClick={onChartClick}>
                {levelPatterns(patterns, STATUS_MARK)}
                <CartesianGrid {...gridProps(theme)} />
                <XAxis {...timeXAxisProps(theme, timeWindow)} hide />
                <YAxis {...yAxisProps(theme, Y_WIDTH)} {...countAxis} tickFormatter={(v) => formatAxisValue(v)} allowDecimals={false} />
                {tooltip('count')}
                {marks}
                {CLASSES.map((cls) => (
                  // 막대는 상태 표지(STATUS_MARK)로 그리고 쌓인 칸 사이에 1px 틈이 있다(levelBarShape). 값 상자 견본도 같은 표지다(bucketRows).
                  <Bar key={cls.key} dataKey={cls.key} stackId="requests" name={cls.label} fill={STATUS_MARK[cls.key].color}
                    shape={levelBarShape(STATUS_MARK[cls.key], levelPatternId(patterns, cls.key))} isAnimationActive={false} />
                ))}
                {prevCounts.length > 0 && <Line {...tierLine('past', theme)} dataKey="prevCount" name="요청 · 지난주" dot={lineDot(tierStyle('past').color, data.map((d) => d.prevCount), { hollow: true })} />}
              </ComposedChart>
            </ResponsiveContainer>
            <ChartAnnotations inset={BAR_INSET} x={timeWindow} y={countAxis.domain} curves={prevCounts.length > 0 ? [prevCount] : []}
              areas={[data.map((d) => [d.t, d.count])]} spans={retention ? [retention] : []} ends={prevCounts.length > 0 ? [{ id: 'prev', text: '지난주', points: prevCount, ...tierLabel('past') }] : []} />
            </div>
            <div className="relative mt-heading" {...hover.bind('errors')}>
              <p className={PANE_TITLE_CLASS} style={{ marginLeft: Y_WIDTH + LINE_MARGIN.left }}>오류율(%)</p>
              <div className="relative" {...plotWindow(timeWindow)}>
                <ResponsiveContainer width="100%" height={anyLatency ? ERROR_HEIGHT : LINE_HEIGHT} minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
                  <ComposedChart data={data} margin={anyLatency ? BAR_MARGIN : LINE_MARGIN} syncId={syncId} accessibilityLayer={false} onClick={onChartClick}>
                    <CartesianGrid {...gridProps(theme)} />
                    <XAxis {...timeXAxisProps(theme, timeWindow)} hide={anyLatency} />
                    <YAxis {...yAxisProps(theme, Y_WIDTH)} domain={[0, maxErrorRate]} ticks={[0, maxErrorRate]} interval={0} />
                    {tooltip('errors')}
                    {marks}
                    <Line {...lineProps(theme.errorColor, theme)} dataKey="errorRate" name="오류율"
                      dot={lineDot(theme.errorColor, data.map((d) => d.errorRate))} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
            {anyLatency && (
              <div className="relative mt-heading" {...hover.bind('latency')}>
              <p className={PANE_TITLE_CLASS} style={{ marginLeft: Y_WIDTH + LINE_MARGIN.left }}>응답 시간(ms)</p>
              <div className="relative" {...plotWindow(timeWindow)}>
              <ResponsiveContainer width="100%" height={LINE_HEIGHT} minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
                <ComposedChart data={data} margin={LINE_MARGIN} syncId={syncId} accessibilityLayer={false} onClick={onChartClick}>
                  <CartesianGrid {...gridProps(theme)} />
                  <XAxis {...timeXAxisProps(theme, timeWindow)} />
                  {/* 낮은 단이라 눈금은 셋(0·중간·최대)이다. 넷이면 글자가 겹쳤다.
                      눈금은 차트 머리의 `p95 최대 1,032ms`와 같은 쉼표 숫자이고 단위는 단 이름(`응답 시간(ms)`)에 한 번만 쓴다. `2.0k ms`는 단위를 바꿔 읽게 했다. */}
                  <YAxis {...yAxisProps(theme, Y_WIDTH)} {...latencyAxis(maxLatency)} tickFormatter={(v: number) => v.toLocaleString()} />
                  {tooltip('latency')}
                  {marks}
                  {/* 앞뒤 구간에 요청이 없는 값은 선이 생기지 않는다 — 점을 찍는다(요청 1건의 p95 5,001ms가 보이지 않았다).
                      지난주는 고리이고 먼저 그린다: 같은 자리의 지금 값 점을 덮어 지난주 점만 보였다. */}
                  {prevP95s.length > 0 && <Line {...tierLine('past', theme)} dataKey="prevP95" name="p95 · 지난주" dot={lineDot(tierStyle('past').color, data.map((d) => d.prevP95), { hollow: true })} />}
                  <Line {...tierLine(1, theme)} dataKey="p50" name="p50" dot={lineDot(tierStyle(1).color, data.map((d) => d.p50))} />
                  {areaGradient(`${patterns}-fill`)}
                  <Area {...areaProps(`${patterns}-fill`)} dataKey="p95" />
                  <HeroGlow id={`${patterns}-glow`} dataKey="p95" />
                  <Line {...tierLine('hero', theme)} dataKey="p95" name="p95" dot={lineDot(tierStyle('hero').color, data.map((d) => d.p95))} />
                </ComposedChart>
              </ResponsiveContainer>
              <ChartAnnotations inset={LINE_INSET} x={timeWindow} y={latencyAxis(maxLatency).domain}
                curves={[p50, p95, prevP95]} ends={[
                  { id: 'p95', text: 'p95', points: p95, ...tierLabel('hero') },
                  { id: 'p50', text: 'p50', points: p50, ...tierLabel(1) },
                  ...(prevP95s.length > 0 ? [{ id: 'prev', text: '지난주', points: prevP95, ...tierLabel('past') }] : []),
                ]} />
              </div>
              </div>
            )}
            <ChartKeyboardReadout>{kbdPoint && pointText(kbdPoint, pick && (selectedAt === kbdPoint.t ? 'Enter로 구간 선택 해제' : 'Enter로 이 구간만 보기'))}</ChartKeyboardReadout>
          </div>
        </div>
      </ChartCard>
    </div>
  );
}

/** Rollouts inside the hovered bucket — the marker line is too thin to hover on its own. */
/** recharts 값 상자의 payload에서 그 시점의 행. */
const point = (payload: unknown) => (payload as { payload?: ChartPoint }[] | undefined)?.[0]?.payload;

function deployFooter(row: ChartPoint | undefined, deploys: AgentEvent[], bucketMs: number, withService: boolean) {
  if (!row) return null;
  const hits = deploys.filter((d) => {
    const t = Date.parse(d.time);
    return t >= row.t && t < row.t + bucketMs;
  });
  if (hits.length === 0) return null;
  const shown = hits.slice(0, 3);
  const dated = hasDatedTimes(shown.map((d) => d.time));
  return <>{shown.map((d) => {
    const at = formatTableTime(d.time, dated);
    const { label, detail } = deployEvent(d);
    return <span key={d.id} className="block">{at} {withService && d.serviceName && <><ContainerName name={d.serviceName} wrap /> · </>}{label} {detail}</span>;
  })}{hits.length > shown.length && <span className="block">그 밖 {hits.length - shown.length}개</span>}</>;
}

/** 이름표를 하나씩 다는 가장 많은 구간 수. 넘으면 `배포 84회 · 재시작 16회` 하나다. */
const DEPLOY_LABELS = 6;
function deployCount(events: AgentEvent[]) {
  const labels = events.map((event) => deployEvent(event).label);
  return (['배포', '재시작'] as const).flatMap((label) => { const n = labels.filter((l) => l === label).length; return n ? [`${label} ${n}회`] : []; }).join(' · ');
}

/** 키보드로 고른 구간의 값. 가운뎃점 대신 쉼표로 잇는다(ADR 0009). */
function pointText(p: ChartPoint, hint: string | undefined) {
  const classes = CLASSES.filter((cls) => p[cls.key] > 0).map((cls) => `${cls.label} ${p[cls.key]}건`);
  return [`${formatTimeLabel(p.t)}: 요청 ${p.count}건`, ...classes, `오류 ${p.errors}건${p.errorRate === null ? '' : ` (${errorRateText(p.errors, p.count)})`}`,
    ...(p.p50 === null ? [] : [`p50 ${withUnit(String(p.p50), 'ms')}`]),
    ...(p.p95 === null ? [] : [`p95 ${withUnit(String(p.p95), 'ms')}`]), ...(hint ? [hint] : [])].join(', ');
}

/**
 * p95 단의 Y축: 눈금 셋(0·중간·상한). 상한은 넷으로 나눈 nice 눈금의 맨 위라 최댓값 바로 위다(5,001 → 6,000).
 * 둘로 나누면 5,001이 10,000 축의 절반 높이였다.
 */
function latencyAxis(max: number) {
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  return { domain: [0, top] as [number, number], ticks: [0, top / 2, top], interval: 0 } as const;
}

function errorRatePct(b: ApiRequestStatBucket): number {
  return Math.round((b.errorCount / b.count) * 1000) / 10;
}

/** Every measure of the hovered bucket, whichever panel the pointer is on, plus last week's values. */
/**
 * 값 상자의 항목 — 견본은 그림의 표지다(DESIGN.md §7 차트 값 상자). 막대 단: 합계 `요청`·`오류`(그림에 그 표지가 없어 견본 없음),
 * 상태 분류는 막대 표지(쌓인 순서대로 5xx가 위), `요청 · 지난주`는 파선. 헤어라인 뒤 지연 단: `p95` 실선, `p50`과 `p95 · 지난주` 파선.
 */
function bucketRows(row: ChartPoint | undefined): TooltipPayloadItem[] {
  if (!row) return [];
  const rows: TooltipPayloadItem[] = [
    { name: '요청', value: row.count, unit: '건', indicator: 'none' },
    { name: '오류', value: row.errors, unit: row.errorRate === null ? '건' : `건 · ${errorRateText(row.errors, row.count)}`, indicator: 'none' },
    ...CLASSES.filter((cls) => row[cls.key] > 0).reverse().map((cls) => ({ name: cls.label, value: row[cls.key], unit: '건', mark: STATUS_MARK[cls.key] })),
  ];
  if (row.prevCount !== null) rows.push({ name: '요청 · 지난주', value: row.prevCount, unit: '건', color: tierStyle('past').color, indicator: 'dashed', dash: tierStyle('past').dash });
  const latency: TooltipPayloadItem[] = [];
  if (row.p50 !== null) latency.push({ name: 'p50', value: row.p50, unit: 'ms', color: tierStyle(1).color, indicator: 'dashed', dash: tierStyle(1).dash });
  if (row.p95 !== null) latency.push({ name: 'p95', value: row.p95, unit: 'ms', color: tierStyle('hero').color, indicator: 'line' });
  if (row.prevP95 !== null) latency.push({ name: 'p95 · 지난주', value: row.prevP95, unit: 'ms', color: tierStyle('past').color, indicator: 'dashed', dash: tierStyle('past').dash });
  if (latency.length) latency[0].divider = true;
  return [...rows, ...latency].map((item) => ({ ...item, dataKey: item.name }));
}

export function AgentServiceRequestTrends({ agentId, serviceKey, ...props }: AgentProps) {
  return <ServiceRequestTrends {...props} source={{ kind: 'agent', agentId, serviceKey }} />;
}

export function DirectServiceRequestTrends({ observedServiceId, ...props }: DirectProps) {
  return <ServiceRequestTrends {...props} source={{ kind: 'direct', observedServiceId }} />;
}
