import { incidentBands, incidentSpans, type ChartIncident } from '../../../components/charts/incidentSpans';
import { thresholdStroke } from '../../../components/charts/chartMarks';
import { Fragment, useId, useState, type ReactNode } from 'react';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import {
  ResponsiveContainer,
  Area,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
} from 'recharts';
import { EmptyState, LoadErrorBanner, Section, StatusLight, type GlobalTimeRange } from '../../../components/common';
import {
  CHART_HEIGHT, CHART_MARGIN, CHART_INITIAL_DIMENSION, areaGradient, areaProps, ChartCard, ChartKeyboardReadout, formatMetricValue, formatTimeLabel, formatTimeTick, ChartAnnotations, ChartEmpty, ChartSkeleton, ChartSpanRow, ChartStats, ChartSummary, ChartTooltip, formatAxisValue,
  gapNote, gridProps, lineProps, niceYAxis, plotInset, rangeAreas, ruleLabels, splitGaps, thresholdLines, timeXAxisProps, cardTooltipProps, CardTooltip, useChartKeyboard, useChartTheme, yAxisProps,
  type ChartTheme, type TooltipPayloadItem,
} from '../../../components/charts';
import { useAlertThresholds } from '../../alerts/useAlertThresholds';
import type { AlertRule } from '../../../services/api';
import type { ChartData } from '../../../types/infra';
import { withUnit } from '../../../utils/incidentFormat';
import { WARNING_PCT, goToInfraTrend, infraTrendId } from '../usage';
import { ChartLine } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ContainerSort } from '../../docker/dockerPaths';

interface InfraTrendsProps {
  /** For the alert rules drawn as threshold lines. 컨테이너의 차트에는 없다. */
  hostId?: string;
  incidents?: ChartIncident[];
  /** useInfraMetrics().charts */
  charts?: ChartData[];
  /** 첫 조회·기간 변경·다시 시도 중. 차트가 이미 있으면 그대로 두고 흐리게 한다(그 차트는 이전 기간의 창으로 그린다). */
  loading: boolean;
  /** Shared chart range from the page-header picker. */
  range: GlobalTimeRange;
  /** 조회 실패 — 빈 차트로 그리면 "데이터 없음"과 구분되지 않는다. */
  error?: string | null;
  onRetry?: () => void;
  /** 한 번도 수신하지 않은 호스트처럼 보여 줄 차트가 없을 때. 없으면 기본 문구. */
  empty?: ReactNode;
  /** `호스트 인프라` 제목과 기간, 확인 필요 메트릭. 서버 탭은 탭 이름과 바로 위의 기간 선택이 같은 말을 하므로 끈다. */
  showHeading?: boolean;
  controls?: ReactNode;
  /** 제목과 그 옆의 보조 정보. 기본은 `호스트 인프라`와 기간이다. */
  title?: string;
  meta?: string;
  /** 불러오는 동안 둘 카드 수. */
  skeletons?: number;
  /** 이 서버의 컨테이너 탭 주소(Docker Collector가 있는 서버만). CPU·메모리 카드에서 그 값으로 정렬한 목록을 연다. */
  containersPath?: string;
}

const RANGE_MS: Record<GlobalTimeRange, number> = { '1h': 3_600_000, '6h': 21_600_000, '24h': 86_400_000 };
// 불러오는 동안의 자리. 실제 카드와 같은 틀·제목·높이라 차트가 들어와도 아래가 밀리지 않는다.
const SKELETON_TITLES = ['CPU', '메모리', '디스크', '네트워크'];
const INSET = plotInset(CHART_MARGIN, 42);

export function InfraTrends({ hostId, charts, loading, range, error, onRetry, empty, showHeading = true, incidents = [], controls, title = '호스트 인프라', meta, skeletons = SKELETON_TITLES.length, containersPath }: InfraTrendsProps) {
  const rangeLabel: Record<GlobalTimeRange, string> = {
    '1h': '최근 1시간',
    '6h': '최근 6시간',
    '24h': '최근 24시간',
  };

  // 차트의 시간 창은 데이터를 조회한 기간이다(systemTransform). 창이 없는 옛 호출부만 마지막 표본에서 거꾸로 잡는다.
  const lastT = Math.max(0, ...(charts ?? []).flatMap((chart) => chart.data.map((row) => row.t)));
  const domain: [number, number] = charts?.[0]?.window ?? [lastT - RANGE_MS[range], lastT];
  // 기간을 바꿨는데 새 기간을 받지 못했다. 이전 기간의 차트를 지금 기간의 것처럼 두지 않는다.
  const otherRange = domain[1] - domain[0] !== RANGE_MS[range];

  const content = (
    <>
      {loading && !charts?.length ? (
        <div role="status" className={GRID}>
          <span className="sr-only">인프라 추이를 불러오는 중…</span>
          {/* 자리의 제목은 보이기만 한다. 화면 낭독기는 위의 한 문장만 듣는다. */}
          {SKELETON_TITLES.slice(0, skeletons).map((title) => (
            <div key={title} aria-hidden="true" className="contents">
              <ChartCard title={title} description={<span>&nbsp;</span>}><ChartSkeleton /></ChartCard>
            </div>
          ))}
        </div>
      ) : error && (!charts?.length || otherRange) ? (
        <LoadErrorBanner title="인프라 추이를 불러오지 못했습니다" message={error} onRetry={onRetry} retrying={loading} />
      ) : !charts?.length ? (
        empty ?? <EmptyState icon={ChartLine} title="아직 수집된 메트릭이 없습니다" description="호스트 메트릭이 들어오면 여기에 사용률 추이가 표시됩니다." />
      ) : (
        // 새로고침이 실패해도 마지막 차트는 남기고 위에 알린다. 기간을 바꾸는 중에는 이전 기간의 차트를 그 창 그대로 흐리게 둔다.
        <div className="space-y-group">
          {error && <LoadErrorBanner title="인프라 추이를 새로 불러오지 못했습니다" message={error} onRetry={onRetry} retrying={loading} />}
          <TrendGrid containersPath={containersPath} incidents={incidents} hostId={hostId} charts={charts} domain={domain} busy={loading} />
        </div>
      )}
    </>
  );
  // 컨테이너 페이지와 기준 초과 화면은 제목이 무엇의 수치인지 말한다.
  if (!showHeading) return content;
  const over = overUsage(charts);
  return <Section title={title} meta={meta ?? (controls ? undefined : rangeLabel[range])} actions={controls}>{over.length > 0 && <div className="mb-title lg:hidden"><OverUsage over={over} /></div>}{content}</Section>;
}

/** 기준(70%)을 넘은 사용률. 제목 아래에 `메모리 72.8%`로 먼저 보이고, 누르면 그 차트로 간다. 차트가 두 열인 `lg`부터는 바로 아래 카드가 같은 값을 말하므로 좁은 폭에만 둔다. */
function overUsage(charts: ChartData[] = []) {
  return charts.flatMap((chart) => {
    const key = chart.series[0]?.key;
    const current = Number(chart.data[chart.data.length - 1]?.[key ?? '']);
    return chart.unit === '%' && !chart.container && chart.series.length === 1 && key && current >= WARNING_PCT ? [{ key, label: `${chart.title} ${withUnit(formatMetricValue(current), chart.unit)}` }] : [];
  });
}

function OverUsage({ over }: { over: ReturnType<typeof overUsage> }) {
  return (
    <p className="flex flex-wrap gap-x-4 type-body text-text-muted">
      {over.map((item) => (
        <button key={item.key} type="button" onClick={() => goToInfraTrend(item.key)}
          className="relative cursor-pointer link-underline before:absolute before:inset-x-0 before:-inset-y-3.5 before:content-[''] sm:before:-inset-y-1">
          <StatusLight tone="warn" label={item.label} />
        </button>
      ))}
    </p>
  );
}

const GRID = 'grid grid-cols-1 gap-4 lg:grid-cols-2';

function TrendGrid({ hostId, charts, domain, busy, incidents, containersPath }: { containersPath?: string; incidents: ChartIncident[]; hostId?: string; charts: ChartData[]; domain: [number, number]; busy: boolean }) {
  // Charts share a crosshair (syncId); only the hovered one shows its tooltip box.
  const [hovered, setHovered] = useState<string | null>(null);
  const theme = useChartTheme();
  // Usage rules are %, like the three usage charts. Network (MB/s) has no rule.
  const rules = useAlertThresholds({ kind: 'infrastructure', resourceId: hostId ?? '' }, ['cpu', 'memory', 'disk']);
  const metricBySeries: Record<string, AlertRule['metric']> = { cpu: 'cpu', memUsage: 'memory', diskUsage: 'disk' };
  return (
    <div aria-busy={busy} className={`${GRID} transition-opacity ${busy ? 'opacity-60' : ''}`}>
      {charts.map((chart) => (
        <TrendCard
          key={chart.title}
          chart={chart}
          domain={domain}
          theme={theme}
          incidents={incidents}
          containersPath={containersPath && CONTAINER_SORT[chart.series[0]?.key] && `${containersPath}?sort=${CONTAINER_SORT[chart.series[0].key]}`}
          showTooltip={hovered === chart.title}
          onHover={setHovered}
          thresholds={rules.filter((rule) => rule.metric === metricBySeries[chart.series[0]?.key])}
        />
      ))}
    </div>
  );
}

/** 서버의 차트와 컨테이너 목록의 정렬. */
const CONTAINER_SORT: Record<string, ContainerSort> = { cpu: 'cpu', memUsage: 'memory' };

function TrendCard({
  chart,
  domain,
  theme,
  showTooltip,
  onHover,
  thresholds,
  incidents,
  containersPath,
}: {
  containersPath?: string;
  chart: ChartData;
  domain: [number, number];
  theme: ChartTheme;
  showTooltip: boolean;
  onHover: (title: string | null) => void;
  thresholds: AlertRule[];
  incidents: ChartIncident[];
}) {

  const allValues = chart.series.flatMap((s) =>
    chart.data.map((p) => Number(p[s.key])).filter(Number.isFinite)
  );
  const maxVal = allValues.length > 0 ? Math.max(...allValues) : 0;
  // 값이 0에 가까워도 측정한 값이다. 비어 있는 것은 측정값이 하나도 없을 때뿐이다.
  const isEmpty = allValues.length === 0;
  const { rows, gaps } = splitGaps(chart.data, chart.step);
  const single = chart.series.length === 1 ? chart.series[0] : null;
  const gradientId = useId().replace(/[^\w-]/g, '');
  const kbd = useChartKeyboard(chart.data.length);
  const kbdPoint = kbd.index === null ? undefined : chart.data[kbd.index];

  // One series: its numbers sit in the title row. Several: their names do, as chips.
  // 사용률 차트는 서버 상태와 같은 말을 쓴다: 기준(WARNING_PCT) 이상이면 확인 필요다. 사용률만으로는 장애가 되지 않는다(serverStatus).
  const { container } = chart;
  const usage = chart.unit === '%' && !container;
  const format = container?.format ?? formatMetricValue;
  const limit = container?.limit;
  const current = single ? Number(chart.data[chart.data.length - 1]?.[single.key]) : NaN;
  const overBase = usage && current >= WARNING_PCT;
  // 같은 값의 알림 규칙이 있으면 그 선이 기준선을 겸한다(라벨이 겹치지 않게).
  const baseLine = usage && !thresholds.some((rule) => rule.threshold === WARNING_PCT);
  // 겹친 표시의 이름은 선 위 이름표다(ChartAnnotations가 곡선·다른 선을 피해 자리를 고른다). 시리즈가 여럿이면(네트워크)
  // 선마다 끝에 이름을 달고, 머리 오른쪽에는 다른 카드처럼 지금 값을 둔다.
  const yAxis = niceYAxis(Math.max(chart.yMax ?? maxVal, ...thresholds.map((r) => r.threshold), limit?.value ?? 0, baseLine ? WARNING_PCT : 0));
  const curves = chart.series.map((s) => rows.map((row) => [row.t, (row as Record<string, number | undefined>)[s.key]] as [number, number | undefined]));
  const lineLabels = [
    ...(baseLine ? [{ id: 'base', y: WARNING_PCT, text: `확인 필요 ${WARNING_PCT}%`, tone: 'attn' as const }] : []),
    ...ruleLabels(thresholds, chart.unit),
    ...(limit ? [{ id: 'limit', y: limit.value, text: limit.label, tone: 'attn' as const }] : []),
  ];
  // 선 끝 이름표는 선 모양 견본 + 이름 + 끝 값(`수신 3.20`)이다. 단위는 제목 옆에 한 번 쓴다.
  const endLabels = chart.series.map((s, i) => {
    const last = lastValue(chart.data, s.key);
    return { id: s.key, text: Number.isFinite(last) ? `${s.label} ${format(last)}` : s.label, points: curves[i], swatch: { color: s.color, dash: s.dash } };
  });
  const peak = single && usage && maxVal > current ? curves[0].find(([, value]) => value === maxVal) : undefined;
  const peaks = peak ? [{ id: 'peak', text: `최대 ${withUnit(formatMetricValue(maxVal), chart.unit)} · ${formatTimeTick(peak[0])}`, points: [peak] }] : [];
  const outages = incidentSpans(incidents, domain);
  const stroke = single && usage ? thresholdStroke(`${gradientId}-stroke`, allValues, [
    ...thresholds,
    { id: 'usage-warning', operator: 'gte', threshold: WARNING_PCT, severity: 'warning' },
  ], single.color) : null;
  const gap = gapNote(gaps, domain);
  const marks = spacedMarks(container?.marks ?? [], domain);
  const right = isEmpty
    ? null
    : single
      ? <div className="flex flex-wrap items-center justify-start gap-x-3 gap-y-1 @md:justify-end">{overBase && <StatusLight tone="warn" label="확인 필요" />}<ChartSummary showMax={false} values={chart.data.map((p) => Number(p[single.key]))} unit={chart.unit} valueFormatter={format} /></div>
      : <ChartStats items={chart.series.map((s) => ({ label: s.label, value: formatMetricValue(Number(lastValue(chart.data, s.key))), unit: chart.unit }))} />;

  return (
    <ChartCard alignRows id={infraTrendId(chart.series[0]?.key ?? chart.title)} title={chart.title} unit={chart.unit} right={right}
      description={!chart.caption?.length && !containersPath ? undefined : <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <div>{chart.caption?.map(({ text, warning, code }, index) => (
          <Fragment key={text}>
            {index > 0 && <span className="whitespace-pre"> · </span>}
            {warning ? <StatusLight tone="warn" label={text} /> : text}{code && <> <code className="wrap-anywhere">{code}</code></>}
          </Fragment>
        ))}</div>
        {containersPath && <Link to={containersPath} aria-label={`${chart.title} 컨테이너별로 보기`} className="relative link-underline before:absolute before:inset-x-0 before:-inset-y-3.5 before:content-[''] sm:before:-inset-y-1">컨테이너별로 보기</Link>}
      </div>}>
      {isEmpty ? (
        <ChartEmpty />
      ) : (
        <div
          tabIndex={0}
          role="group"
          aria-label={`${chart.title} 추이. 좌우 방향키로 시점마다 값을 들을 수 있습니다.`}
          className="relative rounded-lg"
          onKeyDown={kbd.onKeyDown}
          onBlur={kbd.onBlur}
          onMouseEnter={() => onHover(chart.title)}
          onMouseLeave={() => onHover(null)}
        >
          {outages.length > 0 && <ChartSpanRow left={INSET.left} right={INSET.right} x={domain} spans={outages} />}
          {/* 그림의 눈금 숫자는 읽히지 않는다. 값은 아래 글 줄(방향키)이 읽는다. */}
          <div aria-hidden="true" className="relative" data-plot>
          <ResponsiveContainer width="100%" height={CHART_HEIGHT} minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
            <ComposedChart data={rows} syncId={container ? 'container-usage' : 'infra-trends'} margin={CHART_MARGIN} accessibilityLayer={false}>
              <CartesianGrid {...gridProps(theme)} />
              <XAxis {...timeXAxisProps(theme, domain)} />
              <YAxis
                {...yAxisProps(theme, 42)}
                {...yAxis}
                tickFormatter={(value) => formatAxisValue(Number(value), chart.unit, yAxis.ticks)}
              />
              {rangeAreas(gaps, theme.tickColor, 0.06)}
              {incidentBands(outages)}
              {/* 확인 필요 기준(서버 상태 판정)은 실선, 알림 규칙은 점선이다. 이름은 선 위 이름표가 말한다(옅게 두면 회색 그리드처럼 보였다). 둘은 다른 기준이라 함께 보인다. */}
              {baseLine && <ReferenceLine y={WARNING_PCT} stroke={theme.warnColor} />}
              {thresholdLines(thresholds)}
              {limit && <ReferenceLine y={limit.value} stroke={theme.warnColor} />}
              {marks.map(({ t }) => <ReferenceLine key={t} x={t} stroke="var(--control-border)" strokeDasharray="2 3" ifOverflow="hidden" />)}
              {stroke?.gradient}
              <Tooltip
                {...cardTooltipProps(theme)}
                content={({ active, label, payload, coordinate }) => showTooltip && (
                  <CardTooltip coordinate={coordinate}><ChartTooltip active={active} label={label} unit={chart.unit} theme={theme} valueFormatter={format}
                    // 견본은 그 시리즈의 선 모양이다(송신 파선, DESIGN.md §7 차트 값 상자).
                    payload={(payload as TooltipPayloadItem[] | undefined)?.map((item) => ({ ...item, dash: chart.series.find((s) => s.key === item.dataKey)?.dash }))} /></CardTooltip>
                )}
              />
              {areaGradient(gradientId)}
              <Area {...areaProps(gradientId)} dataKey={chart.series[0].key} />
              {chart.series.map((s) => (
                <Line key={`${s.key}-line`} {...lineProps(s.color, theme)} stroke={stroke?.color ?? s.color} strokeDasharray={s.dash} dataKey={s.key} name={s.label} />
              ))}
              {/* 키보드로 고른 시점. 3:1이 되는 조작 경계 색이다(글자 색으로 그리면 데이터 선처럼 보였다). */}
              {peak && <ReferenceDot x={peak[0]} y={maxVal} r={3} fill={single?.color} stroke={theme.surfaceColor} />}
              {kbdPoint && <ReferenceLine x={kbdPoint.t} stroke="var(--control-border)" strokeDasharray="3 3" />}
            </ComposedChart>
          </ResponsiveContainer>
          <ChartAnnotations inset={INSET} x={domain} y={yAxis.domain} curves={curves} lines={lineLabels} ends={single ? peaks : endLabels} spans={[...(gap ? [gap] : []), ...marks.map(({ t, label }) => ({ id: `mark-${t}`, x1: t, text: label, tone: 'muted' as const, band: true, bottom: true }))]} />
          </div>
          <ChartKeyboardReadout>
            {kbdPoint && `${formatTimeLabel(kbdPoint.t)}, ${chart.series.map((s) => `${s.label} ${kbdPoint[s.key] === undefined ? '값 없음' : withUnit(format(Number(kbdPoint[s.key])), chart.unit)}`).join(', ')}`}
          </ChartKeyboardReadout>
        </div>
      )}
    </ChartCard>
  );
}

/** 재시작을 반복하면 표시가 선을 덮는다. 창의 1/120(6시간이면 3분) 안에 든 것은 하나로 그린다. */
function spacedMarks(marks: { t: number; label: string }[], [from, to]: [number, number]) {
  const kept: typeof marks = [];
  for (const mark of marks.filter(({ t }) => t >= from && t <= to).sort((a, b) => a.t - b.t)) {
    if (!kept.length || mark.t - kept[kept.length - 1].t >= (to - from) / 120) kept.push(mark);
  }
  return kept;
}

/** The latest finite sample of one series (a gap leaves undefined rows at the end). */
function lastValue(data: ChartData['data'], key: string) {
  for (let i = data.length - 1; i >= 0; i--) if (Number.isFinite(Number(data[i][key]))) return Number(data[i][key]);
  return NaN;
}
