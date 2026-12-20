import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import {
  ResponsiveContainer, ComposedChart, Line, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ReferenceLine,
} from 'recharts';
import {
  CHART_MARGIN, CHART_INITIAL_DIMENSION, ChartAnnotations, ChartCard, ChartSpanRow, ChartKeyboardReadout, ChartSkeleton, ChartStats, ChartTooltip, LEVEL_MARK, SERIES,
  fillBuckets, formatAxisValue, formatTimeLabel, gridProps, levelBarShape, levelPatternId, levelPatterns, lineDot, lineProps, niceTicks, niceYAxis, timeXAxisProps,
  cardTooltipProps, CardTooltip, useHoverOwner, useChartKeyboard, useChartTheme, yAxisProps, type ChartTheme, type EndLabel, type LevelMark, type TooltipPayloadItem,
  plotInset, type Point, type SpanLabel,
} from '../../components/charts';
import { api, type AgentEvent, type ApiRequestStatBucket, type ApiRequestStats } from '../../services/api';
import { TimeRangePicker } from '../../components/common/TimeRangePicker';
import { Button, LoadErrorBanner, type GlobalTimeRange } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { Skeleton } from '../../components/skeleton';
import { getErrorMessage } from '../../utils/errors';
import { formatClock, formatDuration, withUnit } from '../../utils/incidentFormat';
import { useRequestWindow, type RequestWindow } from './useRequestQuery';
import { RANGE_BUCKETS, RANGE_LABEL, RECENT_MINUTES, fewRequestsText, judgeRecent, type RequestIncident } from './requestInsights';
import { Equal, TrendingUp, TriangleAlert } from 'lucide-react';
import { loadRecentRequestStatus, type RecentRequestStatus, type SummaryFetch } from './recentRequestStatus';

/**
 * 요청 상태의 표지 — 로그 레벨과 같은 문법(LEVEL_MARK, DESIGN §1.5): 5xx 채움, 4xx 테두리, 2xx 옅은 채움(info와 같은 `chart-1`), 3xx·기타 빗금(`wait`).
 * 2xx는 평소 요청이라 상태색(초록)이 아니다: 초록이면 차트 폭 전체가 초록 띠가 되어 끝의 5xx·4xx가 덜 튀었다.
 * 쌓은 막대와 툴팁이 같은 표지를 쓴다. 분류 이름은 범례 칩 대신 그 분류의 마지막 막대 위 이름표다(5xx·4xx는 그 상태색 글자).
 */
const STATUS_MARK: Record<ClassKey, LevelMark> = {
  c2: LEVEL_MARK.info,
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
/**
 * 두 단의 높이: 요청 수 막대(130px)가 주인공이고 p95 선(120px, 시간 눈금 포함)은 그 아래 보조 단이다.
 * p95 단이 92px일 때 플롯이 48px이라 급등이 납작했다(2026-12-19).
 */
const LINE_HEIGHT = 120;
/** 요청 수 축의 최소 상한(건). 1건이 플롯을 꽉 채운 막대가 되어 큰 사건처럼 보였다(표의 `TrendCells` minScale과 같은 생각). */
const MIN_COUNT_SCALE = 4;
/** 두 단의 Y축 폭. 같아야 두 플롯의 시간축이 한 줄에 선다(장애 띠 라벨의 위치 계산도 이 값을 쓴다). */
const Y_WIDTH = 52;
/** 위 단의 0 눈금과 아래 단의 맨 위 눈금 사이에는 아래 단 이름(`p95 응답 시간 · ms`) 줄이 선다. */
const BAR_MARGIN = { ...CHART_MARGIN, bottom: 6 } as const;
const LINE_MARGIN = CHART_MARGIN;
const BAR_INSET = plotInset(BAR_MARGIN, Y_WIDTH, 0);
const LINE_INSET = plotInset(LINE_MARGIN, Y_WIDTH);

interface SharedProps {
  refreshKey?: number;
  /** Controlled range from the page-header picker; when set, own buttons hide. */
  range?: GlobalTimeRange;
  window?: RequestWindow;
  /** 요청이 하나도 없을 때 그린다. 없으면 아무것도 그리지 않는다(아래 요청 목록이 빈 상태를 맡는 화면). */
  empty?: ReactNode;
  /** 같은 서버의 업타임 장애. 차트에 띠로 그려 요청 오류와 같은 축에서 보인다. */
  incidents?: RequestIncident[];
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
  p95: number | null;
  // Same slot one week earlier.
  prevCount: number | null;
  prevP95: number | null;
}

type StatsFetch = (params: { from: string; to?: string; bucketMins: number }) => Promise<ApiRequestStats>;

function ServiceRequestTrends({
  source,
  refreshKey,
  range: controlledRange,
  window: controlledWindow,
  empty = null,
  incidents = [],
  selectedAt,
  onSelectBucket,
}: SharedProps & { source: RequestTrendSource }) {
  const [localRange, setLocalRange] = useState<GlobalTimeRange>('6h');
  const range = controlledRange ?? localRange;
  const [buckets, setBuckets] = useState<ApiRequestStatBucket[]>([]);
  const [prevBuckets, setPrevBuckets] = useState<ApiRequestStatBucket[]>([]);
  const [deploys, setDeploys] = useState<AgentEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const fallbackWindow = useRequestWindow(range, refreshKey);
  const window = controlledWindow ?? fallbackWindow;
  const timeWindow = useMemo<[number, number]>(() => [Date.parse(window.from), Date.parse(window.to)], [window]);
  const bucketMins = RANGE_BUCKETS[range];
  const bucketMs = bucketMins * 60_000;
  const patterns = useId().replace(/[^\w-]/g, '');
  const syncId = useId();
  const hover = useHoverOwner<'count' | 'latency'>();
  const sourceKind = source.kind;
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : undefined;
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';
  const fetchStats = useMemo<StatsFetch>(() => (params) => (sourceKind === 'direct'
    ? api.getObservedServiceRequestStats(observedServiceId, params)
    : serviceKey
      ? api.getAgentServiceRequestStats(agentId, serviceKey, params)
      : api.getAgentRequestStats(agentId, params)), [sourceKind, observedServiceId, serviceKey, agentId]);
  const fetchSummary = useMemo<SummaryFetch>(() => (params) => sourceKind === 'direct'
    ? api.getObservedServiceRequestStatusSummary(observedServiceId, params)
    : api.getRequestStatusSummary(agentId, serviceKey, params), [sourceKind, observedServiceId, serviceKey, agentId]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      // A refresh keeps the previous chart until the new data lands instead of flashing the skeleton.
      setError(null);
      const { from, to } = window;
      const current = fetchStats({ from, to, bucketMins });
      // Non-critical — no overlay when last week is missing or fails.
      fetchStats({
        from: new Date(Date.parse(from) - WEEK_MS).toISOString(),
        to: new Date(Date.parse(to) - WEEK_MS).toISOString(),
        bucketMins,
      }).then(result => { if (active) setPrevBuckets(result.truncated ? [] : result.buckets); }, () => { if (active) setPrevBuckets([]); });
      // Deploy markers: "did this start before or after the rollout?" Agent sources only.
      if (sourceKind === 'agent') {
        api.getAgentDeploys(agentId, { from, key: serviceKey }).then(d => { if (active) setDeploys(d ?? []); }, () => { if (active) setDeploys([]); });
      }
      try {
        const result = await current;
        if (active) {
          setBuckets(result.buckets);
          setTruncated(result.truncated);
        }
      } catch (error) {
        if (active) setError(getErrorMessage(error));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [agentId, serviceKey, sourceKind, window, bucketMins, fetchStats, retryKey]);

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
        p95: b.timed > 0 ? b.p95 : null,
      })),
      timeWindow,
      bucketMs,
      (t) => ({ t, count: 0, c2: 0, c3: 0, c4: 0, c5: 0, other: 0, errors: 0, errorRate: null, p95: null }),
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
  const kbd = useChartKeyboard(data.length);
  const kbdPoint = kbd.index === null ? undefined : data[kbd.index];

  const pick = onSelectBucket && ((t: number) => onSelectBucket(selectedAt === t ? undefined : t));
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && kbdPoint && pick) { event.preventDefault(); pick(kbdPoint.t); return; }
    kbd.onKeyDown(event);
  };
  // 차트 어디를 눌러도 그 열의 구간이다(막대 사이 빈 자리 포함). activeLabel은 그 열의 시각이다.
  const onChartClick = pick && ((next: { activeLabel?: unknown } | null | undefined) => {
    const t = Number(next?.activeLabel);
    if (Number.isFinite(t) && t > 0) pick(t);
  });

  const nowLine = <RequestNowLine fetchSummary={fetchSummary} refreshKey={refreshKey} />;
  const title = '요청 추이';
  if (loading) {
    return <div className="page-stack">{nowLine}<ChartCard as="h2" title={title}><ChartSkeleton /></ChartCard></div>;
  }
  if (error) {
    return <div className="page-stack">{nowLine}<ChartCard as="h2" title={title}><LoadErrorBanner inline title="요청 추이를 불러오지 못했습니다" message={error}
      onRetry={() => { setLoading(true); setRetryKey(key => key + 1); }} /></ChartCard></div>;
  }
  if (truncated) {
    return <div className="page-stack">{nowLine}<ChartCard as="h2" title={title}><LoadErrorBanner inline role="status" title="조회 범위의 요청이 많아 추이를 표시하지 못했습니다"
      message="기간을 줄여 다시 확인하세요. 일부 요청만으로 전체 기간의 통계를 표시하지 않습니다.">
      {!controlledRange && <TimeRangePicker value={range} onChange={setLocalRange} />}
    </LoadErrorBanner></ChartCard></div>;
  }
  if (buckets.length === 0) {
    // 자기 기간 선택을 가진 차트(Docker 전체 추이)는 비어도 선택을 남긴다. 선택이 차트와 함께 사라져 6시간이 비면 넓혀 볼 길이 없었다.
    return <div className="page-stack">{nowLine}{empty && !controlledRange
      ? <div className="space-y-label"><div className="flex justify-end"><TimeRangePicker value={range} onChange={setLocalRange} /></div>{empty}</div>
      : empty}</div>;
  }

  // Latency only exists when some bucket has timed requests — access-log-only
  // services (no duration) get the volume panel alone.
  const anyLatency = buckets.some((b) => b.timed > 0);
  const totalCount = buckets.reduce((sum, b) => sum + b.count, 0);
  const totalErrors = buckets.reduce((sum, b) => sum + b.errorCount, 0);
  const errorRate = totalCount > 0 ? (totalErrors / totalCount) * 100 : 0;
  // 요청이 적으면 오류율 대신 오류 건수다(상태 줄과 같은 기준, `fewRequestsText`). 1건 중 1건이 `오류율 100.0%`로 읽혔다.
  const fewRequests = fewRequestsText(totalCount, totalErrors) !== null;
  const maxP95 = Math.max(0, ...buckets.filter((b) => b.timed > 0).map((b) => b.p95));
  const classTotals = CLASSES.map((cls) => ({ ...cls, total: data.reduce((sum, row) => sum + row[cls.key], 0) })).filter((cls) => cls.total > 0);
  const prevCounts = data.flatMap((d) => (d.prevCount === null ? [] : [d.prevCount]));
  const prevP95s = data.flatMap((d) => (d.prevP95 === null ? [] : [d.prevP95]));
  const maxCount = Math.max(0, ...data.map((d) => d.count), ...prevCounts);
  const maxLatency = Math.max(0, ...data.flatMap((d) => (d.p95 === null ? [] : [d.p95])), ...prevP95s);
  // 기간 합계는 차트 머리의 통계다. 상태 줄의 "최근 10분"과 기준이 다르다는 것을 수치 앞의 기간 이름이 말한다.
  const stats = <ChartStats period={`${RANGE_LABEL[range]} 합계`} items={[
    { label: '요청', value: totalCount.toLocaleString(), unit: '건' },
    fewRequests ? { label: '오류', value: totalErrors.toLocaleString(), unit: '건' } : { label: '오류율', value: errorRate.toFixed(1), unit: '%' },
    ...(anyLatency ? [{ label: 'p95 최고', value: maxP95.toLocaleString(), unit: 'ms' }] : []),
  ]} />;
  const countAxis = niceYAxis(Math.max(maxCount, MIN_COUNT_SCALE), '건');
  // 이름표(범례 칩 대신): 플롯 위 줄에 업타임 장애·배포, 지난주 점선 끝에 `지난주`, 상태 분류는 그 분류가 있는 마지막 막대 위.
  const prevCount = data.map((d): Point => [d.t, d.prevCount]);
  const classEnds: EndLabel[] = classTotals.map((cls) => {
    const below = CLASSES.slice(0, CLASSES.findIndex((other) => other.key === cls.key) + 1);
    return {
      id: cls.key, text: cls.label, tone: cls.key === 'c5' ? 'crit' : cls.key === 'c4' ? 'attn' : 'muted',
      points: data.map((d): Point => [d.t, d[cls.key] > 0 ? below.reduce((sum, other) => sum + d[other.key], 0) : null]),
    };
  });
  const prevP95 = data.map((d): Point => [d.t, d.prevP95]);
  const spans: SpanLabel[] = [
    ...incidents.map((incident) => ({
      id: incident.id, x1: Math.max(timeWindow[0], Date.parse(incident.startedAt)), x2: timeWindow[1], tone: 'crit' as const, to: incident.to,
      text: `업타임 장애 · ${formatDuration(Math.max(0, Math.round((timeWindow[1] - Date.parse(incident.startedAt)) / 1000)))}`,
      hint: `${incident.name} 응답 없음 · ${formatClock(incident.startedAt)} 시작`,
    })),
    ...deploys.map((d) => ({ id: `deploy-${d.id}`, x1: Date.parse(d.time), text: '배포', tone: 'muted' as const })),
  ];
  // 두 단은 syncId로 커서를 나눠 갖는다: 상자는 마우스가 올라간 단에만 하나, 다른 단은 세로 기준선만 그린다.
  const tooltip = (pane: 'count' | 'latency') => (
    <Tooltip
      {...cardTooltipProps(theme)}
      content={({ active, label, payload, coordinate }) => hover.shows(pane) && (
        <CardTooltip coordinate={coordinate}><ChartTooltip
          active={active}
          label={label}
          payload={bucketRows((payload?.[0] as { payload?: ChartPoint } | undefined)?.payload, theme)}
          unit=""
          theme={theme}
          valueFormatter={(v) => (Math.round(v * 10) / 10).toLocaleString('en-US')}
          footer={<>
            {deployFooter((payload?.[0] as { payload?: ChartPoint } | undefined)?.payload, deploys, bucketMs, !serviceKey)}
            {pick && <span className="block">{selectedAt === Number(label) ? '누르면 구간 선택을 풉니다' : '누르면 이 구간만 봅니다'}</span>}
          </>}
        /></CardTooltip>
      )}
    />
  );
  // 고른 구간은 강조색 바탕과 테두리로 감싼다(로그 발생량 차트와 같다). 장애 띠는 업타임 장애 구간이다.
  const marks = <>
    {incidents.map((incident) => (
      <ReferenceArea key={incident.id} x1={Math.max(timeWindow[0], Date.parse(incident.startedAt))} x2={timeWindow[1]} ifOverflow="hidden"
        fill="var(--incident-band)" fillOpacity={1} strokeOpacity={0} />
    ))}
    {selectedAt !== undefined && (
      <ReferenceArea x1={selectedAt} x2={selectedAt + bucketMs} ifOverflow="hidden" fill="var(--accent)" fillOpacity={0.12} stroke="var(--accent)" strokeWidth={1} />
    )}
    {kbdPoint && <ReferenceLine x={kbdPoint.t + bucketMs / 2} stroke={theme.tickColor} strokeDasharray="3 3" />}
    {deploys.map((d) => (
      <ReferenceLine key={d.id} x={Date.parse(d.time)} stroke={SERIES.deploy} strokeWidth={1.5} ifOverflow="hidden" />
    ))}
  </>;

  return (
    <div className="page-stack">
      {nowLine}
      <ChartCard as="h2" title={title} compactHeader={Boolean(controlledRange)} unit={`건 / ${bucketMins}분`} right={controlledRange ? stats : <TimeRangePicker value={range} onChange={setLocalRange} />}
        description={controlledRange ? undefined : stats}>
        <div className="space-y-label">
          <div tabIndex={0} role="group" aria-label={`요청 추이. 좌우 방향키로 시점별 값을 읽습니다.${pick ? ' Enter로 그 구간만 봅니다.' : ''}`}
            className="relative rounded-lg" style={pick ? { cursor: 'pointer' } : undefined} onKeyDown={onKeyDown} onBlur={kbd.onBlur}>
            {spans.length > 0 && <ChartSpanRow left={Y_WIDTH + BAR_MARGIN.left} right={BAR_MARGIN.right} x={timeWindow} spans={spans} />}
            <div className="relative h-28 sm:h-[130px]" data-plot {...hover.bind('count')}>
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
                {prevCounts.length > 0 && <Line {...lineProps(theme.tickColor, theme)} dataKey="prevCount" name="요청 · 지난주" strokeDasharray="4 3" dot={lineDot(theme.tickColor, data.map((d) => d.prevCount), { hollow: true })} />}
              </ComposedChart>
            </ResponsiveContainer>
            <ChartAnnotations inset={BAR_INSET} x={timeWindow} y={countAxis.domain} curves={prevCounts.length > 0 ? [prevCount] : []}
              areas={[data.map((d) => [d.t, d.count])]} ends={[...classEnds, ...(prevCounts.length > 0 ? [{ id: 'prev', text: '지난주', points: prevCount }] : [])]} />
            </div>
            {anyLatency && (
              <div className="relative" {...hover.bind('latency')}>
              {/* 단 이름: 두 단의 눈금(건과 ms)이 이어 붙어 `0` 바로 아래 `10,000`이 같은 축처럼 읽혔다. 단위도 여기에 한 번 쓴다. */}
              <p className="type-label-sm text-text-muted" style={{ marginLeft: Y_WIDTH + LINE_MARGIN.left }}>p95 응답 시간 · ms</p>
              <ResponsiveContainer width="100%" height={LINE_HEIGHT} minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
                <ComposedChart data={data} margin={LINE_MARGIN} syncId={syncId} accessibilityLayer={false} onClick={onChartClick}>
                  <CartesianGrid {...gridProps(theme)} />
                  <XAxis {...timeXAxisProps(theme, timeWindow)} />
                  {/* 낮은 단이라 눈금은 셋(0·중간·최대)이다. 넷이면 글자가 겹쳤다.
                      눈금은 차트 머리의 `p95 최고 1,032ms`와 같은 쉼표 숫자이고 단위는 단 이름(`p95 응답 시간 · ms`)에 한 번만 쓴다. `2.0k ms`는 단위를 바꿔 읽게 했다. */}
                  <YAxis {...yAxisProps(theme, Y_WIDTH)} {...latencyAxis(maxLatency)} tickFormatter={(v: number) => v.toLocaleString()} />
                  {tooltip('latency')}
                  {marks}
                  {/* 앞뒤 구간에 요청이 없는 값은 선이 생기지 않는다 — 점을 찍는다(요청 1건의 p95 5,001ms가 보이지 않았다).
                      지난주는 고리이고 먼저 그린다: 같은 자리의 지금 값 점을 덮어 지난주 점만 보였다. */}
                  {prevP95s.length > 0 && <Line {...lineProps(theme.tickColor, theme)} dataKey="prevP95" name="p95 · 지난주" strokeDasharray="4 3" dot={lineDot(theme.tickColor, data.map((d) => d.prevP95), { hollow: true })} />}
                  <Line {...lineProps(theme.primaryColor, theme)} dataKey="p95" name="p95" dot={lineDot(theme.primaryColor, data.map((d) => d.p95))} />
                </ComposedChart>
              </ResponsiveContainer>
              {prevP95s.length > 0 && <ChartAnnotations inset={LINE_INSET} x={timeWindow} y={latencyAxis(maxLatency).domain}
                curves={[data.map((d) => [d.t, d.p95]), prevP95]} ends={[{ id: 'prev', text: '지난주', points: prevP95 }]} />}
              </div>
            )}
            <ChartKeyboardReadout>{kbdPoint && pointText(kbdPoint, Boolean(pick))}</ChartKeyboardReadout>
          </div>
        </div>
      </ChartCard>
    </div>
  );
}

/**
 * "지금 이 API 서버가 정상인가" 한 줄. 기간 선택과 무관한 최근 10분의 오류율·p95와, 지난주 같은 시간과 견준 판정이다.
 * 업타임 장애는 여기 적지 않는다(머리말이 이미 말한다): 차트의 장애 띠가 요청 오류와 같은 축에서 잇는다.
 */
function RequestNowLine({ fetchSummary, refreshKey }: { fetchSummary: SummaryFetch; refreshKey?: number }) {
  const [result, setResult] = useState<RecentRequestStatus | null | 'failed'>(null);
  const [retryKey, setRetryKey] = useState(0);
  useEffect(() => {
    let active = true;
    loadRecentRequestStatus(fetchSummary)
      .then((next) => { if (active) setResult(next); }, () => { if (active) setResult('failed'); });
    return () => { active = false; };
  }, [fetchSummary, refreshKey, retryKey]);

  if (result === null) return <Skeleton className="h-6 w-72 max-w-full rounded-md" label="최근 10분 상태를 불러오는 중" />;
  if (result === 'failed') {
    return (
      <p role="status" className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-2"><StatusShape tone="idle" /><span className="type-label text-text">최근 10분 확인 불가</span></span>
        <Button variant="ghost" size="sm" onClick={() => { setResult(null); setRetryKey((key) => key + 1); }}>다시 시도</Button>
      </p>
    );
  }
  const { recent, baseline } = result;
  const { verdict, errorRate } = judgeRecent(recent, baseline);
  // 요청이 적으면 오류율 대신 `1건 중 1건 실패`다(판정도 없다, judgeRecent).
  const errors = fewRequestsText(recent.count, recent.errorCount) ?? (recent.errorCount === 0 ? '오류 0건' : `오류율 ${errorRate}%`);
  const figures = recent.count === 0 ? ['요청 없음']
    : [errors, ...(recent.p95 === null ? [] : [`p95 ${withUnit(recent.p95.toLocaleString(), 'ms')}`])];
  const VerdictIcon = verdict === '평소보다 높음' ? TrendingUp : verdict === '오류율 높음' ? TriangleAlert : Equal;
  return (
    // 기간이 수치보다 먼저다: 아래 차트 머리의 `6시간 합계 · 오류율`과 기준이 다르다는 것을 숫자를 읽기 전에 안다.
    <p role="status" className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1">
      <span className="type-label tabular-nums text-text">{[`최근 ${RECENT_MINUTES}분`, ...figures].join(' · ')}</span>
      {/* 평소와 견준 판정은 임계 판정이 아니라 상태 모양 대신 중립 아이콘이다. 초록 원이 오류율 25%를 정상처럼 보이게 했다(DESIGN.md §5.2). */}
      {verdict && <span className="inline-flex items-center gap-1.5 type-body text-text-muted"><VerdictIcon aria-hidden="true" />{verdict}</span>}
    </p>
  );
}

/** Rollouts inside the hovered bucket — the marker line is too thin to hover on its own. */
function deployFooter(row: ChartPoint | undefined, deploys: AgentEvent[], bucketMs: number, withService: boolean) {
  if (!row) return null;
  const hits = deploys.filter((d) => {
    const t = Date.parse(d.time);
    return t >= row.t && t < row.t + bucketMs;
  });
  if (hits.length === 0) return null;
  return hits.map((d) => {
    const at = formatClock(d.time);
    const previous = typeof d.metadata?.previousImage === 'string' ? d.metadata.previousImage : '';
    // Same image ref = recreated on the same tag or restarted by hand.
    const what = previous && previous !== d.message ? `배포 ${previous} → ${d.message}` : `재시작 ${d.message ?? ''}`;
    return <span key={d.id} className="block">{at} {withService && d.serviceName ? `${d.serviceName} · ` : ''}{what}</span>;
  });
}

/** 키보드로 고른 구간의 값. 가운뎃점 대신 쉼표로 잇는다(ADR 0009). */
function pointText(p: ChartPoint, pickable: boolean) {
  const classes = CLASSES.filter((cls) => p[cls.key] > 0).map((cls) => `${cls.label} ${p[cls.key]}건`);
  return [`${formatTimeLabel(p.t)}: 요청 ${p.count}건`, ...classes, `오류 ${p.errors}건${p.errorRate === null ? '' : ` (${p.errorRate}%)`}`,
    ...(p.p95 === null ? [] : [`p95 ${withUnit(String(p.p95), 'ms')}`]), ...(pickable ? ['Enter로 이 구간만 보기'] : [])].join(', ');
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
 * 상태 분류는 막대 표지(쌓인 순서대로 5xx가 위), `요청 · 지난주`는 파선. 헤어라인 뒤 지연 단: `p95` 실선, `p95 · 지난주` 파선.
 */
function bucketRows(row: ChartPoint | undefined, theme: ChartTheme): TooltipPayloadItem[] {
  if (!row) return [];
  const rows: TooltipPayloadItem[] = [
    { name: '요청', value: row.count, unit: '건', indicator: 'none' },
    { name: '오류', value: row.errors, unit: row.errorRate === null ? '건' : `건 · ${row.errorRate}%`, indicator: 'none' },
    ...CLASSES.filter((cls) => row[cls.key] > 0).reverse().map((cls) => ({ name: cls.label, value: row[cls.key], unit: '건', mark: STATUS_MARK[cls.key] })),
  ];
  if (row.prevCount !== null) rows.push({ name: '요청 · 지난주', value: row.prevCount, unit: '건', color: theme.tickColor, indicator: 'dashed', dash: '4 3' });
  const latency: TooltipPayloadItem[] = [];
  if (row.p95 !== null) latency.push({ name: 'p95', value: row.p95, unit: 'ms', color: theme.primaryColor, indicator: 'line' });
  if (row.prevP95 !== null) latency.push({ name: 'p95 · 지난주', value: row.prevP95, unit: 'ms', color: theme.tickColor, indicator: 'dashed', dash: '4 3' });
  if (latency.length) latency[0].divider = true;
  return [...rows, ...latency].map((item) => ({ ...item, dataKey: item.name }));
}

export function AgentServiceRequestTrends({ agentId, serviceKey, ...props }: AgentProps) {
  return <ServiceRequestTrends {...props} source={{ kind: 'agent', agentId, serviceKey }} />;
}

export function DirectServiceRequestTrends({ observedServiceId, ...props }: DirectProps) {
  return <ServiceRequestTrends {...props} source={{ kind: 'direct', observedServiceId }} />;
}
