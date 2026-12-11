import { useState, useEffect, useId, useMemo, type ReactNode } from 'react';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import {
  ResponsiveContainer, ComposedChart, Area, Line, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts';
import {
  CHART_HEIGHT, CHART_MARGIN, CHART_INITIAL_DIMENSION, ChartCard, ChartKeyboardReadout, ChartLegend, ChartSkeleton, ChartTooltip, LEVEL_MARK, LevelBlock, SERIES, areaGradient, areaProps, fillBuckets,
  formatAxisValue, formatTimeLabel, gridProps, levelBarShape, levelPatternId, levelPatterns, lineProps, niceYAxis, timeXAxisProps, tooltipCursor, useChartKeyboard, useChartTheme, yAxisProps,
  type ChartTheme, type LevelMark, type TooltipPayloadItem,
} from '../../components/charts';
import { api, type AgentEvent, type ApiRequestStatBucket, type ApiRequestStatusSummary } from '../../services/api';
import { TimeRangePicker } from '../../components/common/TimeRangePicker';
import { LoadErrorBanner, Stat, Tooltip as Hint, Truncate } from '../../components/common';
import { getErrorMessage } from '../../utils/errors';
import { useRequestWindow, type RequestWindow, type StatusClass } from './useRequestQuery';
import { formatClock } from '../../utils/incidentFormat';

/**
 * 요청 상태의 표지 — 로그 레벨과 같은 문법(LEVEL_MARK, DESIGN §1.5): 오류·5xx 채움, 4xx 테두리, 성공·2xx 옅은 채움(info),
 * 3xx·기타 빗금. 색은 각 상태의 색 그대로다(성공 chart-1, 2xx ok, 3xx·기타 wait).
 */
const REQUEST_MARK = { success: LEVEL_MARK.info, errors: LEVEL_MARK.error };
const STATUS_MARK = {
  '2xx': { ...LEVEL_MARK.info, color: 'var(--ok)' },
  '3xx': { ...LEVEL_MARK.debug, color: 'var(--wait)' },
  '4xx': LEVEL_MARK.warn,
  '5xx': LEVEL_MARK.error,
  other: { ...LEVEL_MARK.trace, color: 'var(--wait)' },
};

type TimeRange = '1h' | '6h' | '24h';
// Bucket width per range keeps ~30-60 points on the chart.
const RANGES: { value: TimeRange; hours: number; bucketMins: number }[] = [
  { value: '1h', hours: 1, bucketMins: 2 },
  { value: '6h', hours: 6, bucketMins: 10 },
  { value: '24h', hours: 24, bucketMins: 30 },
];
// Week-over-week overlay: a slow regression never trips an alert, but it stands out
// against the same hours last week. A week is a whole number of buckets for every
// range, so shifted buckets land on the same slots.
const WEEK_MS = 7 * 24 * 3600_000;
// 응답 시간 백분위: 한 색에 선 모양(실선·파선·점선)으로 가른다. 지난주 선(회색 4 3)과도 모양이 다르다.
const PERCENTILES = [
  { key: 'p50', dash: undefined },
  { key: 'p95', dash: '6 3' },
  { key: 'p99', dash: '2 2' },
] as const;

interface SharedProps {
  refreshKey?: number;
  /** Controlled range from the page-header picker; when set, own buttons hide. */
  range?: TimeRange;
  window?: RequestWindow;
  /** 분포 띠의 2xx~5xx를 아래 요청 목록의 필터로 쓴다. 없으면 띠는 읽기 전용. */
  status?: StatusClass;
  onStatusChange?: (status?: StatusClass) => void;
  /** 대상을 부르는 이름. 서버 화면은 앱이라고 부른다. */
  noun?: string;
  /** 요청이 하나도 없을 때 그린다. 없으면 아무것도 그리지 않는다(아래 요청 목록이 빈 상태를 맡는 화면). */
  empty?: ReactNode;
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
  success: number;
  errors: number;
  errorRate: number | null; // percent; null when the bucket had no requests
  p50: number | null;
  p95: number | null;
  p99: number | null;
  // Same slot one week earlier.
  prevCount: number | null;
  prevErrorRate: number | null;
  prevP99: number | null;
}

type Metric = 'count' | 'error' | 'latency';

function ServiceRequestTrends({
  source,
  refreshKey,
  range: controlledRange,
  window: controlledWindow,
  status: statusFilter,
  onStatusChange,
  noun = '컨테이너',
  empty = null,
}: SharedProps & { source: RequestTrendSource }) {
  const title = `${noun} 전체 추이`;
  const [localRange, setLocalRange] = useState<TimeRange>('6h');
  const range = controlledRange ?? localRange;
  const [buckets, setBuckets] = useState<ApiRequestStatBucket[]>([]);
  const [prevBuckets, setPrevBuckets] = useState<ApiRequestStatBucket[]>([]);
  const [deploys, setDeploys] = useState<AgentEvent[]>([]);
  const [summary, setSummary] = useState<ApiRequestStatusSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const fallbackWindow = useRequestWindow(range, refreshKey);
  const window = controlledWindow ?? fallbackWindow;
  const timeWindow = useMemo<[number, number]>(() => [Date.parse(window.from), Date.parse(window.to)], [window]);
  const [metric, setMetric] = useState<Metric>('count');
  const gradientId = useId().replace(/[^\w-]/g, '');
  const sourceKind = source.kind;
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : undefined;
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';

  useEffect(() => {
    let active = true;
    const load = async () => {
      // A refresh keeps the previous chart until the new data lands instead of flashing the skeleton.
      setError(null);
      setSummaryError(false);
      const r = RANGES.find((x) => x.value === range)!;
      const { from, to } = window;
      const fetchStats = (params: { from: string; to?: string; bucketMins: number }) => (sourceKind === 'direct'
        ? api.getObservedServiceRequestStats(observedServiceId, params)
        : serviceKey
          ? api.getAgentServiceRequestStats(agentId, serviceKey, params)
          : api.getAgentRequestStats(agentId, params));
      const current = fetchStats({ from, to, bucketMins: r.bucketMins });
      // Non-critical — no overlay when last week is missing or fails.
      fetchStats({
        from: new Date(Date.parse(from) - WEEK_MS).toISOString(),
        to: new Date(Date.parse(to) - WEEK_MS).toISOString(),
        bucketMins: r.bucketMins,
      }).then(result => { if (active) setPrevBuckets(result.truncated ? [] : result.buckets); }, () => { if (active) setPrevBuckets([]); });
      // Deploy markers: "did this start before or after the rollout?" Agent sources only.
      if (sourceKind === 'agent') {
        api.getAgentDeploys(agentId, { from, key: serviceKey }).then(d => { if (active) setDeploys(d ?? []); }, () => { if (active) setDeploys([]); });
      }
      const summaryRequest = sourceKind === 'direct'
        ? api.getObservedServiceRequestStatusSummary(observedServiceId, { from, to })
        : api.getRequestStatusSummary(agentId, serviceKey, { from, to });
      void summaryRequest.then(value => { if (active) setSummary(value); }, () => { if (active) { setSummary(null); setSummaryError(true); } });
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
  }, [agentId, observedServiceId, range, refreshKey, serviceKey, sourceKind, window, retryKey]);

  const theme = useChartTheme();
  const bucketMs = (RANGES.find((x) => x.value === range) ?? RANGES[0]).bucketMins * 60_000;

  // The server only returns buckets that had requests; an absent bucket is zero
  // requests, not missing data, so the volume bars must show it as such.
  const data: ChartPoint[] = useMemo(() => {
    const prevBySlot = new Map(prevBuckets.map((b) => [Math.floor((Date.parse(b.time) + WEEK_MS) / bucketMs) * bucketMs, b]));
    return fillBuckets(
      buckets.map((b) => ({
        t: Date.parse(b.time),
        count: b.count,
        success: b.count - b.errorCount,
        errors: b.errorCount,
        errorRate: b.count > 0 ? errorRatePct(b) : null,
        p50: b.timed > 0 ? b.p50 : null,
        p95: b.timed > 0 ? b.p95 : null,
        p99: b.timed > 0 ? b.p99 : null,
      })),
      timeWindow,
      bucketMs,
      (t) => ({ t, count: 0, success: 0, errors: 0, errorRate: null, p50: null, p95: null, p99: null }),
    ).map((row) => {
      const prev = prevBySlot.get(row.t);
      return {
        ...row,
        // An empty slot last week had zero requests — same rule as the current bars.
        prevCount: prevBuckets.length > 0 ? prev?.count ?? 0 : null,
        prevErrorRate: prev && prev.count > 0 ? errorRatePct(prev) : null,
        prevP99: prev && prev.timed > 0 ? prev.p99 : null,
      };
    });
  }, [buckets, prevBuckets, timeWindow, bucketMs]);
  const kbd = useChartKeyboard(data.length);
  const kbdPoint = kbd.index === null ? undefined : data[kbd.index];

  if (loading) {
    return <ChartCard as="h2" title={title}><ChartSkeleton /></ChartCard>;
  }
  if (error) {
    return <ChartCard as="h2" title={title}><LoadErrorBanner inline title="요청 추이를 불러오지 못했습니다" message={error}
      onRetry={() => { setLoading(true); setRetryKey(key => key + 1); }} /></ChartCard>;
  }
  if (truncated) {
    return <ChartCard as="h2" title={title}><LoadErrorBanner inline role="status" title="조회 범위의 요청이 많아 추이를 표시하지 못했습니다"
      message="기간을 줄여 다시 확인하세요. 일부 요청만으로 전체 기간의 통계를 표시하지 않습니다.">
      {!controlledRange && <TimeRangePicker value={range} onChange={setLocalRange} />}
    </LoadErrorBanner></ChartCard>;
  }
  if (buckets.length === 0) {
    // 자기 기간 선택을 가진 차트(Docker 전체 추이)는 비어도 선택을 남긴다. 선택이 차트와 함께 사라져 6시간이 비면 넓혀 볼 길이 없었다.
    return empty && !controlledRange
      ? <div className="space-y-label"><div className="flex justify-end"><TimeRangePicker value={range} onChange={setLocalRange} /></div>{empty}</div>
      : empty;
  }

  // Latency only exists when some bucket has timed requests — access-log-only
  // services (no duration) get the count and error-rate views alone.
  const anyLatency = buckets.some((b) => b.timed > 0);
  const shown: Metric = metric === 'latency' && !anyLatency ? 'count' : metric;
  const totalCount = buckets.reduce((sum, b) => sum + b.count, 0);
  const totalErrors = buckets.reduce((sum, b) => sum + b.errorCount, 0);
  const latestPoint = [...data].reverse().find(d => d.p95 !== null);
  const latestP95 = latestPoint?.p95 ?? 0;
  const values = (key: Exclude<keyof ChartPoint, 't'>) =>
    data.flatMap((d) => (d[key] === null ? [] : [d[key]]));

  const tiles: { id: Metric; label: string; value: string; unit: string }[] = [
    { id: 'count', label: '요청 수', value: totalCount.toLocaleString(), unit: '건' },
    { id: 'error', label: '오류율', value: (totalCount > 0 ? (totalErrors / totalCount) * 100 : 0).toFixed(1), unit: '%' },
    // 기간 합계인 옆 두 타일과 달리 마지막 구간의 값이다. 라벨이 그 기준을 말하고, 아래 줄이 구간 시각을 적는다.
    ...(anyLatency ? [{ id: 'latency' as const, label: '최근 응답 시간 p95', value: Math.round(latestP95).toLocaleString(), unit: 'ms' }] : []),
  ];
  const view = {
    count: {
      caption: `건 / ${bucketMs / 60_000}분`,
      legend: [{ label: '성공', mark: REQUEST_MARK.success }, { label: '오류', mark: REQUEST_MARK.errors }],
      prevKey: 'prevCount' as const,
      prevLabel: '지난주',
      max: Math.max(0, ...values('count')),
    },
    error: { caption: '%', legend: [], prevKey: 'prevErrorRate' as const, prevLabel: '지난주', max: Math.max(0, ...values('errorRate')) },
    latency: {
      caption: 'ms',
      // 백분위는 한 색(chart-1)에 선 모양으로 가른다. chart-2·3은 정상·확인 필요와 같은 색이라 p95 선이 상태로 읽혔다.
      legend: PERCENTILES.map(({ key, dash }) => ({ label: key, color: theme.primaryColor, dash })),
      prevKey: 'prevP99' as const,
      prevLabel: 'p99 · 지난주',
      max: Math.max(0, ...values('p99'), ...values('p95'), ...values('p50')),
    },
  }[shown];
  const prevValues = values(view.prevKey);
  const legend = [
    ...view.legend,
    ...(prevValues.length > 0 ? [{ label: view.prevLabel, color: theme.tickColor }] : []),
    ...(deploys.length > 0 ? [{ label: '배포', color: SERIES.deploy, shape: 'line' as const }] : []),
  ];

  return (
    <ChartCard as="h2" title={title} right={!controlledRange && <TimeRangePicker value={range} onChange={setLocalRange} />}>

      {/* 오류 → 상태 코드 분포 8px(label), 그 묶음 → 수치 타일 16px(heading).
          범위 설명 문장은 뺐다: 어떤 필터가 걸리는지 틀리게 말했다. 상태 코드 버튼이 무엇을 거르는지는 버튼 툴팁이 말한다. */}
      <div className="mb-heading space-y-label empty:hidden">
      {summaryError && <LoadErrorBanner inline role="status" title="상태 코드 분포를 불러오지 못했습니다" retryLabel="분포 다시 시도" onRetry={() => setRetryKey(key => key + 1)} />}

      {/* Status-class distribution + top 5xx endpoint (1a 콘솔 prototype) */}
      {summary && (summary.count2xx + summary.count3xx + summary.count4xx + summary.count5xx + summary.countOther) > 0 && (() => {
        const total = summary.count2xx + summary.count3xx + summary.count4xx + summary.count5xx + summary.countOther;
        const classes: { label: string; status?: StatusClass; count: number; mark: LevelMark; text: string }[] = [
          { label: '2xx', status: '2xx' as const, count: summary.count2xx, mark: STATUS_MARK['2xx'], text: 'text-ok-text' },
          { label: '3xx', status: '3xx' as const, count: summary.count3xx, mark: STATUS_MARK['3xx'], text: 'text-text-muted' },
          { label: '4xx', status: '4xx' as const, count: summary.count4xx, mark: STATUS_MARK['4xx'], text: 'text-attn-text' },
          { label: '5xx', status: '5xx' as const, count: summary.count5xx, mark: STATUS_MARK['5xx'], text: 'text-crit-text' },
          { label: '기타', count: summary.countOther, mark: STATUS_MARK.other, text: 'text-text-muted' },
        ].filter((c) => c.count > 0);
        // 서비스 상세에서는 아래 Endpoint 표가 "5xx 최다" 한 줄을 대신한다. 표가 없는 Docker 환경 전체 추이에만 남긴다.
        const rollup = sourceKind === 'agent' && !serviceKey;
        return (
          <div>
            {/* 1px 틈: 이웃 칸의 색 대비가 낮아(2xx 초록 · 3xx 회색) 경계가 보이지 않았다. 칸은 상태 표지(STATUS_MARK)라 색 없이도 5xx·4xx가 갈린다. */}
            <div className="flex h-2 gap-px rounded-full overflow-hidden bg-surface-hover">
              {classes.map((c) => (
                <LevelBlock key={c.label} mark={c.mark} className="h-full" style={{ width: `${(c.count / total) * 100}%` }} />
              ))}
            </div>
            <div role={onStatusChange ? 'group' : undefined} aria-label={onStatusChange ? '상태 코드 필터' : undefined} className="flex flex-wrap items-center gap-x-lead gap-y-1 mt-label type-caption tabular-nums">
              {classes.map((c) => {
                const text = `${c.label} ${((c.count / total) * 100).toFixed(1)}%`;
                // 띠의 칸과 같은 표지 견본 — 범례 칩과 같다. inline-block이라 버튼의 밑줄이 견본 밑으로 지나가지 않는다.
                const swatch = <LevelBlock mark={c.mark} className="me-1.5 inline-block size-2.5" />;
                if (!onStatusChange || !c.status) return <span key={c.label} className={c.text}>{swatch}{text}</span>;
                const pressed = statusFilter === c.status;
                // 쉴 때도 밑줄(link-underline): 범례 글자와 갈리지 않아 누를 수 있는 줄 몰랐다. 눌림은 채움 + 안쪽 선이다.
                return (
                  <Hint key={c.label} content={pressed ? `${c.label} 필터 해제` : `아래 요청 결과를 ${c.label}로 거르기`}>
                    <button type="button" aria-pressed={pressed} onClick={() => onStatusChange(pressed ? undefined : c.status)}
                      className={`-mx-1.5 rounded px-1.5 py-0.5 tabular-nums link-underline transition-colors aria-pressed:bg-surface-hover aria-pressed:shadow-[inset_0_0_0_1px_var(--control-border)] ${c.text}`}>
                      {swatch}{text}
                    </button>
                  </Hint>
                );
              })}
              {rollup && summary.top5xxPath && (
                <span className="flex min-w-0 max-w-full items-baseline gap-1 text-text-muted">
                  <span className="shrink-0">5xx 최다:</span>
                  <Truncate text={`${summary.top5xxMethod} ${summary.top5xxPath}`} className="font-mono text-crit-text" />
                  <span className="shrink-0">×{summary.top5xxCount}</span>
                </span>
              )}
            </div>
          </div>
        );
      })()}
      </div>

      {/* One chart, one measure at a time: ms, counts and % can't share an axis
          (a fixed 0–100% second axis once flattened a 5% error spike). The tiles
          keep all three numbers in view and the tooltip shows every measure. */}
      <div role="group" aria-label="표시할 지표" className={`grid grid-cols-2 gap-2 ${tiles.length === 3 ? 'sm:grid-cols-3' : ''}`}>
        {tiles.map((tile) => {
          const active = tile.id === shown;
          return (
            <Hint key={tile.id} content={tile.id === 'latency' ? '이 구간 요청의 95%가 이 시간 안에 끝났습니다' : undefined}>
            <button
              type="button"
              aria-pressed={active}
              onClick={() => setMetric(tile.id)}
              // flex-col: 버튼은 내용을 세로 가운데에 두어, 보조 줄이 없는 타일의 숫자가 아래로 내려앉았다.
              // 고른 타일은 강조 테두리 + 안쪽 1px 외곽선(2px 선). box-shadow ring과 달리 강제 색상 모드에서도 선이 남는다.
              className={`flex min-w-0 flex-col rounded-lg border p-4 text-left transition-colors ${tile.id === 'latency' ? 'max-sm:col-span-2' : ''} ${
                active ? 'border-accent outline -outline-offset-2 outline-accent' : 'border-border hover:bg-surface-hover'
              }`}
            >
              {/* 타일 안쪽 16px, 라벨 → 값 4px(Stat, DESIGN.md §3.7 수치 타일) */}
              <Stat labelTone={active ? 'secondary' : 'muted'} label={tile.label}
                value={<>{tile.value}<span className="-ml-1.5 type-caption text-text-faint">{tile.unit}</span></>}
                detail={tile.id === 'latency' && latestPoint && <>{formatClock(latestPoint.t)}~{formatClock(Math.min(latestPoint.t + bucketMs, timeWindow[1]))}</>} />
            </button>
            </Hint>
          );
        })}
      </div>

      <div className="mt-heading mb-label flex min-h-6 items-center justify-between gap-3">
        <span className="type-caption text-text-faint">{view.caption}</span>
        {legend.length > 0 && <ChartLegend items={legend} />}
      </div>
      <div tabIndex={0} role="group" aria-label="요청 추이. 좌우 방향키로 시점별 값을 읽습니다." className="relative rounded-lg" onKeyDown={kbd.onKeyDown} onBlur={kbd.onBlur}>
      <ResponsiveContainer width="100%" height={CHART_HEIGHT} minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
        <ComposedChart data={data} margin={CHART_MARGIN} accessibilityLayer={false}>
          {shown === 'error' && areaGradient(gradientId, theme.errorColor)}
          {shown === 'count' && levelPatterns(gradientId, REQUEST_MARK)}
          <CartesianGrid {...gridProps(theme)} />
          <XAxis {...timeXAxisProps(theme, timeWindow)} />
          <YAxis {...yAxisProps(theme, 52)} {...niceYAxis(Math.max(view.max, ...prevValues))} tickFormatter={(v) => formatAxisValue(v)} />
          <Tooltip
            isAnimationActive={false}
            cursor={tooltipCursor(theme)}
            content={({ active, label, payload }) => (
              <ChartTooltip
                active={active}
                label={label}
                payload={bucketRows((payload?.[0] as { payload?: ChartPoint } | undefined)?.payload, theme, shown)}
                unit=""
                theme={theme}
                valueFormatter={(v) => String(Math.round(v * 10) / 10)}
                footer={deployFooter((payload?.[0] as { payload?: ChartPoint } | undefined)?.payload, deploys, bucketMs, !serviceKey)}
              />
            )}
          />
          {shown === 'count' && [
            // 막대는 레벨 표지(성공 옅은 채움, 오류 채움)이고 쌓인 칸 사이에 1px 틈이 있다(levelBarShape).
            <Bar key="success" dataKey="success" stackId="requests" name="성공" fill={REQUEST_MARK.success.color} shape={levelBarShape(REQUEST_MARK.success, levelPatternId(gradientId, 'success'))} isAnimationActive={false} />,
            <Bar key="errors" dataKey="errors" stackId="requests" name="오류" fill={REQUEST_MARK.errors.color} shape={levelBarShape(REQUEST_MARK.errors)} isAnimationActive={false} />,
          ]}
          {shown === 'error' && [
            <Area key="fill" {...areaProps(gradientId)} dataKey="errorRate" />,
            <Line key="line" {...lineProps(theme.errorColor, theme)} dataKey="errorRate" name="오류율" />,
          ]}
          {shown === 'latency' && [
            PERCENTILES.map(({ key, dash }) => <Line key={key} {...lineProps(theme.primaryColor, theme)} dataKey={key} name={key} strokeDasharray={dash} />),
          ]}
          {deploys.map((d) => (
            <ReferenceLine key={d.id} x={Date.parse(d.time)} stroke={SERIES.deploy} strokeWidth={1.5} ifOverflow="hidden" />
          ))}
          {prevValues.length > 0 && (
            <Line {...lineProps(theme.tickColor, theme)} dataKey={view.prevKey} name={view.prevLabel} strokeDasharray="4 3" />
          )}
          {kbdPoint && <ReferenceLine x={kbdPoint.t} stroke={theme.tickColor} strokeDasharray="3 3" />}
        </ComposedChart>
      </ResponsiveContainer>
      <ChartKeyboardReadout>{kbdPoint && pointText(kbdPoint)}</ChartKeyboardReadout>
      </div>
    </ChartCard>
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
function pointText(p: ChartPoint) {
  const latency = (['p50', 'p95', 'p99'] as const).flatMap((key) => (p[key] === null ? [] : [`${key} ${p[key]}ms`]));
  return [`${formatTimeLabel(p.t)}: 요청 ${p.count}건`, `오류 ${p.errors}건${p.errorRate === null ? '' : ` (${p.errorRate}%)`}`, ...latency].join(', ');
}

function errorRatePct(b: ApiRequestStatBucket): number {
  return Math.round((b.errorCount / b.count) * 1000) / 10;
}

/** Every measure of the hovered bucket, whichever one the chart is drawing, plus last week's value of the drawn one. */
function bucketRows(row: ChartPoint | undefined, theme: ChartTheme, shown: Metric): TooltipPayloadItem[] {
  if (!row) return [];
  const rows: TooltipPayloadItem[] = [
    { name: '요청', value: row.count, unit: '건', color: theme.primaryColor },
    { name: '오류', value: row.errors, unit: row.errorRate === null ? '건' : `건 · ${row.errorRate}%`, color: theme.errorColor },
  ];
  for (const { key } of PERCENTILES) {
    const value = row[key];
    if (value !== null) rows.push({ name: key, value, unit: 'ms', color: theme.primaryColor });
  }
  const prev = {
    count: { name: '요청 · 지난주', value: row.prevCount, unit: '건' },
    error: { name: '오류율 · 지난주', value: row.prevErrorRate, unit: '%' },
    latency: { name: 'p99 · 지난주', value: row.prevP99, unit: 'ms' },
  }[shown];
  if (prev.value !== null) rows.push({ ...prev, value: prev.value, color: theme.tickColor });
  return rows.map((item) => ({ ...item, dataKey: item.name }));
}

export function AgentServiceRequestTrends({ agentId, serviceKey, ...props }: AgentProps) {
  return <ServiceRequestTrends {...props} source={{ kind: 'agent', agentId, serviceKey }} />;
}

export function DirectServiceRequestTrends({ observedServiceId, ...props }: DirectProps) {
  return <ServiceRequestTrends noun="앱" {...props} source={{ kind: 'direct', observedServiceId }} />;
}
