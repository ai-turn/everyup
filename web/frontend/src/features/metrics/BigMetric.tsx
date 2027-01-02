import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { ChartGantt, ChevronDown, Info, Maximize2, Pin } from 'lucide-react';
import { Button, IconButton, StatusLight } from '../../components/common';
import { Skeleton } from '../../components/skeleton';
import { CHART_HEIGHT, ChartStats, ChartStatsLegend, seriesStyle } from '../../components/charts';
import type { ChartIncident } from '../../components/charts/incidentSpans';
import { isPast } from '../../components/common/timeRange';
import { api, type AlertRule, type OtelMetricName, type OtelMetricPoint } from '../../services/api';
import { formatDateTime, formatDateTimeRange, unitGap, withUnit } from '../../utils/incidentFormat';
import { TracePanel } from '../traces/components/TracePanel';
import { MetricExplorerControls } from './MetricExplorerControls';
import { BigPlot } from './OverviewPlots';
import { LINE_KEYS, metricFigure, type Cell, type CellFigure } from './metricOverview';
import { MAX_PINS, metricFlags, metricTitle, momentLinks, momentRange, type MetricBoardTarget } from './metricPresentation';
import type { MetricJudgement } from './metricStatus';
import { NO_FILTER, filterCount, useMetricQuery, type MetricChanges, type MetricWindow } from './useMetricQuery';
import { useMetricRead, type MetricRead, type MetricSource } from './useMetricRead';

/** 누를 수 있는 칸이라는 표시. 자리를 늘 차지해, 나타날 때 글자와 그래프가 움직이지 않는다. 부모는 `group/cell`이다. */
export const EnlargeMark = () =>
  <Maximize2 aria-hidden="true" className="size-3.5 shrink-0 text-text opacity-0 transition-opacity [@media(hover:none)]:opacity-100 group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100" />;

export function MetricTitle({ title, figure, as: Tag = 'span' }: { title: string; figure: CellFigure | null; as?: 'span' | 'h2' | 'h3' }) {
  const text = <span data-overflow className="min-w-0 truncate">{title}{figure?.kind && <span className="ml-1.5 type-caption text-text-faint">{figure.kind}</span>}</span>;
  return Tag === 'span' ? <span className="flex min-w-0 items-center gap-2 type-card-title text-text-muted transition-colors group-hover/cell:text-text group-focus-visible/cell:text-text">{text}<EnlargeMark /></span>
    : <Tag className="flex min-w-0 type-card-title text-text-muted">{text}</Tag>;
}

export function MetricValue({ figure, size }: { figure: CellFigure | null; size: 'kpi' | 'stat' }) {
  return <span className="whitespace-nowrap">
    <span className={`${size === 'kpi' ? 'type-kpi' : 'type-stat'} ${figure?.attn ? 'text-attn-text' : 'text-text'}`}>{figure?.value ?? '-'}</span>
    {figure?.unit && <span className={`${unitGap(figure.unit)} type-caption text-text-faint`}>{figure.unit}</span>}
    {figure?.basis && <span className="ml-1.5 type-caption text-text-muted">{figure.basis}</span>}
  </span>;
}

interface BigMetricProps {
  target: MetricBoardTarget;
  /** 메트릭 목록을 읽기 전의 컨테이너 CPU·메모리는 측정 시각이 없다. */
  meta: Cell['meta'] & Partial<OtelMetricName>;
  /** 사용량 목록으로 그리는 컨테이너 CPU·메모리. 없으면 `read`의 표본으로 그린다. */
  usage?: { figure: CellFigure | null };
  /** 작은 그래프가 이미 받은 표본. 더 촘촘한 값이 오기 전에 이것으로 바로 그린다. */
  read?: MetricRead;
  rules: AlertRule[]; status?: MetricJudgement; trouble?: Cell['trouble'];
  cores?: number; /** 서버가 메트릭의 수신 시각을 잰 때. 지난 기간이면 없다. */ now?: number;
  window: MetricWindow; refreshKey: number;
  restarts: number[]; outages: ChartIncident[];
  /** 주소가 가리키는 그래프의 키. 장애 패널이 처음부터 크게 그린 메트릭에는 없다. */
  opened?: string;
  onOpen: (extra?: MetricChanges) => void;
  /** 고정. 컨테이너 CPU·메모리는 늘 맨 앞이라 전체 보기에서는 주지 않는다. */
  pin?: { on: boolean; full: boolean; toggle: () => void };
  headingAs?: 'h2' | 'h3';
  /** 제목 줄 오른쪽 끝(알림 규칙 추가, 접기). */
  actions?: ReactNode;
}

/**
 * 크게 보는 메트릭 하나(DESIGN.md §4.2 메트릭 탐색): 전체 보기의 패널과 펼친 줄, 카드 격자의 펼친 카드가 함께 쓴다.
 * 처음에는 수치와 그래프, 시리즈별 표, 값 분포만 보인다. 조회 조건은 `필터`, 이름과 측정·수집 정보는 정보 버튼을 눌러야 열린다.
 */
export function BigMetric({ target, meta, usage, read: boardRead, rules, status, trouble, cores = 0, now, window, refreshKey, restarts, outages, opened, onOpen, pin, headingAs = 'h3', actions }: BigMetricProps) {
  const { source, name } = target;
  const query = useMetricQuery();
  const [panel, setPanel] = useState<'filter' | 'info' | null>(null);
  const [traceId, setTraceId] = useState<string | null>(null);
  const panelId = useId();
  const full = meta as OtelMetricName;
  const title = metricTitle(meta);
  const named = `${name} ${title}`.trim();
  const past = isPast(window.range);
  const sum = !usage && meta.metricType === 'sum';
  const histogram = !usage && meta.metricType === 'histogram';
  const filter = opened && !usage ? { attributes: query.attributes, series: query.series, mode: query.mode } : NO_FILTER;
  const change = (changes: MetricChanges) => { if (opened) query.tune(changes); else onOpen(changes); };

  // 촘촘한 표본은 누른 그래프만 읽는다. 처음부터 크게 그린 분포는 p50·p95·p99가 여기에만 있어 함께 읽는다.
  const wanted = !usage && (Boolean(opened) || histogram);
  const own = useMetricRead(source, full, window, filter.attributes, filter.series, true, refreshKey, wanted);
  const read = wanted && (own.data || filter.attributes || filter.series) ? own : boardRead ?? own;
  const { mode } = filter;
  const key = JSON.stringify([meta, cores, past, rules, status?.rank, status?.lead?.id, status?.hit?.id, target.service?.memoryLimit, read.displayedWindow, now !== undefined && meta.lastReceivedAt, mode, trouble]);
  const built = useMemo(() => usage || !status ? null
    : metricFigure({ meta: full, read, rules, status, trouble, now, cores, memoryLimit: target.service?.memoryLimit, whole: { mode } }),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- key가 나머지 값을 모두 담는다.
  [Boolean(usage), key, read.data]);
  const figure = usage ? usage.figure : built;
  const points = read.data?.points;
  const failed = !usage && (own.error ?? (wanted ? null : boardRead?.error));
  const retry = own.error ? own.retry : boardRead?.retry ?? own.retry;

  const [signals, reach] = useSignals(target);
  const links = (t: number, step: number) => momentLinks(target, momentRange(t, step), signals);

  const options = read.options;
  const filters = filterCount(filter);
  const toggle = (next: 'filter' | 'info') => ({ 'aria-expanded': panel === next, 'aria-controls': panel === next ? panelId : undefined, onClick: () => setPanel(now => now === next ? null : next) });
  const empty = points?.length && mode === 'rate' ? '초당 증가량을 계산할 수 없습니다. monotonic sum이어야 하고, 시작 시각이 있는 포인트가 연속으로 있어야 합니다.'
    : filter.series === '[]' ? '선택한 시리즈가 없습니다. 시리즈를 선택하거나 기본값으로 되돌리세요.' : '이 기간에 받은 값이 없습니다';
  const labels = figure?.labels ?? [];
  const total = options?.series.length ?? 0;
  const more = read.data?.seriesTruncated ? `${total}개 이상` : `${total}개`;
  const notes = [
    labels.length > 0 && !filter.series && total > labels.length && `시리즈 ${more} 중 ${labels.length}개를 표시합니다.`,
    read.data?.pointsTruncated && `선택한 시리즈의 최근 포인트 ${read.data.pointLimit.toLocaleString()}개만 표시합니다. 기간을 줄이거나 Attribute 필터를 추가하세요.${histogram ? ' 값 분포는 조회 기간 전체로 계산합니다.' : ''}`,
  ].filter(Boolean);

  return <div data-metric-open={opened} className="flex min-w-0 flex-1 flex-col gap-inline">
    <div>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
        <MetricTitle as={headingAs} title={title} figure={figure} />
        {pin && <IconButton icon={Pin} tone="quiet" size="sm" className={`ml-1 ${pin.on ? 'bg-text/10 text-text' : ''}`} label={`${named} ${pin.on ? '고정 해제' : '고정'}`} title={pin.full ? `메트릭은 ${MAX_PINS}개까지 고정할 수 있습니다` : undefined} aria-pressed={pin.on} aria-disabled={pin.full || undefined} onClick={pin.toggle} />}
        <IconButton icon={Info} tone="quiet" size="sm" label={`${named} 정보`} {...toggle('info')} />
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          {(sum || filters > 0 || (!usage && total > 1)) && <Button variant="ghost" size="sm" className="text-text-muted" {...toggle('filter')}>
            필터{filters ? ` (${filters})` : ''}<ChevronDown className={`transition-transform motion-reduce:transition-none ${panel === 'filter' ? 'rotate-180' : ''}`} /></Button>}
          {actions}
        </div>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-3"><MetricValue figure={figure} size="kpi" />{figure?.note && <span className={`type-body ${figure.attn ? 'text-attn-text' : 'text-text-muted'}`}>{figure.note}</span>}</p>
    </div>
    {panel && <div id={panelId}>{panel === 'filter'
      ? <MetricExplorerControls data={options} pending={read.pending} sum={sum} mode={mode ?? figure?.mode ?? 'rate'} filter={filter} onChange={change} />
      : <MetricInfo source={source} meta={meta} window={window} points={points} status={status} figure={figure} />}</div>}
    {figure?.rows.length ? <BigPlot title={named} figure={figure} restarts={restarts} outages={outages} links={links} onReach={reach} />
      : failed ? <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-label surface-sunken px-4 text-center" style={{ minHeight: CHART_HEIGHT }}>
          <p className="type-label text-text">메트릭을 불러오지 못했습니다</p>
          <p className="type-body text-text-muted">{failed}</p>
          <Button variant="secondary" size="sm" onClick={retry}>다시 시도</Button>
        </div>
      : read.data || (usage && figure) ? <p className="flex flex-1 items-center justify-center surface-sunken px-4 text-center type-body text-text-muted" style={{ minHeight: CHART_HEIGHT }}>{empty}</p>
      : <div className="flex-1" style={{ minHeight: CHART_HEIGHT }}><Skeleton className="w-full" height="100%" /></div>}
    {figure && failed && <p role="status" className="type-body text-text-muted">최신 메트릭을 불러오지 못했습니다 <button type="button" className="cursor-pointer link-underline text-text" onClick={retry}>다시 시도</button></p>}
    {figure && labels.length > 1 && <div data-scroll-x className="overflow-x-auto">
      <ChartStatsLegend unit="" valueFormatter={figure.text} currentLabel={past ? '마지막' : undefined}
        series={labels.map((label, i) => ({ label, ...seriesStyle(i), values: figure.rows.map(row => Number(row[LINE_KEYS[i]])) }))} />
    </div>}
    {notes.length > 0 && <p role="status" className="type-caption text-text-muted">{notes.join(' ')}</p>}
    {histogram && !(failed && !figure) && <Distribution read={own} figure={figure} onTrace={setTraceId} />}
    {traceId && <TracePanel traceId={traceId} target={source.kind === 'direct' ? { kind: 'direct', observedServiceId: source.observedServiceId } : { kind: 'agent', agentId: source.agentId, serviceKey: source.serviceKey }} onClose={() => setTraceId(null)} />}
  </div>;
}

/** 선택한 시리즈의 p50·p95·p99와 값이 큰 트레이스. 자리를 먼저 잡아 두어, 와도 아래가 밀리지 않는다. */
function Distribution({ read: { quantiles, quantilesError, retry }, figure, onTrace }: { read: MetricRead; figure: CellFigure | null; onTrace: (traceId: string) => void }) {
  if (quantilesError) return <p role="alert" className="flex min-h-8 flex-wrap items-center gap-x-3 type-body text-text-muted">값 분포를 불러오지 못했습니다 <Button variant="secondary" size="sm" onClick={retry}>값 분포 다시 불러오기</Button></p>;
  if (!quantiles || !figure) return <div role="status" aria-label="값 분포 조회 중" className="flex min-h-8 items-center"><Skeleton className="h-5 w-72 max-w-full" /></div>;
  if (quantiles.truncated) return <p role="status" className="type-body text-text-muted">포인트가 50,000개를 넘어 값 분포를 계산하지 못했습니다. 기간을 줄이거나 Attribute 필터를 추가하세요.</p>;
  const text = (value: number) => figure.text(value * figure.factor);
  return <div role="group" aria-label="값 분포" className="flex min-h-8 flex-wrap items-center gap-x-6 gap-y-1">
    <ChartStats items={[
      { label: 'p50', value: text(quantiles.p50) },
      { label: 'p95', value: text(quantiles.p95) },
      { label: 'p99', value: text(quantiles.p99) },
      { label: '표본', value: withUnit(quantiles.count.toLocaleString(), '건') },
    ]} />
    {quantiles.exemplars && quantiles.exemplars.length > 0 && <div className="flex flex-wrap items-center gap-x-1">
      <span className="type-caption text-text-muted">값이 큰 트레이스</span>
      {quantiles.exemplars.map(exemplar => <Button key={exemplar.traceId} variant="ghost" size="sm" onClick={() => onTrace(exemplar.traceId)} title={`${exemplar.traceId} 트레이스 열기`}>
        <ChartGantt />{text(exemplar.value)}
      </Button>)}
    </div>}
  </div>;
}

/** 정보 버튼을 눌러야 보이는 것: 설명, 원래 이름, 기준, 측정·수신 시각, 수집 정보. */
function MetricInfo({ source, meta, window, points, status, figure }: {
  source: MetricSource; meta: BigMetricProps['meta']; window: MetricWindow; points?: OtelMetricPoint[]; status?: MetricJudgement; figure: CellFigure | null;
}) {
  // 사용량 목록으로 그린 컨테이너 CPU·메모리는 표본을 읽은 적이 없다. 여기서만 읽는다.
  const own = useMetricRead(source, meta as OtelMetricName, window, '', '', false, 0, !points);
  const samples = points ?? own.data?.points ?? [];
  const last: OtelMetricPoint | undefined = samples[samples.length - 1];
  const values = figure?.labels.length === 1 ? figure.rows.map(row => row.v).filter((value): value is number => Number.isFinite(value)) : [];
  const time = (at?: string) => at ? <time dateTime={at}>{formatDateTime(at)}</time> : '기록 없음';
  const resource = Object.entries(last?.resource ?? {});
  const flags = meta.lastAt ? metricFlags(meta as OtelMetricName) : [];
  const rows: [string, ReactNode][] = [
    ['원래 이름', <span key="name" className="font-mono">{meta.metricName}</span>],
    ...(status ? [['알림 기준', status.label] as [string, ReactNode]] : []),
    ...(values.length && figure ? [['평균', figure.text(values.reduce((total, value) => total + value, 0) / values.length)], ['최대', figure.text(Math.max(...values))]] as [string, ReactNode][] : []),
    ...(meta.lastAt ? [['마지막 측정', time(meta.lastAt)], ['마지막 수신', time(meta.lastReceivedAt)]] as [string, ReactNode][] : []),
    ['조회 기간', formatDateTimeRange(Date.parse(window.from), Date.parse(window.to))],
    ...(last?.scope?.name ? [['Scope', `${last.scope.name} ${last.scope.version ?? ''}`.trim()] as [string, ReactNode]] : []),
    ...resource.map(([key, value]): [string, ReactNode] => [key, value]),
  ];
  return <div className="space-y-label surface-sunken p-4">
    {meta.description && <p className="type-body text-text">{meta.description}</p>}
    {flags.length > 0 && <p className="flex flex-wrap gap-x-4 type-body">{flags.map(flag => <StatusLight key={flag.label} {...flag} />)}</p>}
    <dl aria-label="메트릭 정보" className="grid gap-x-8 gap-y-1 type-body @3xl:grid-cols-2">
      {rows.map(([label, value]) => <div key={label} className={`grid gap-3 ${label === '원래 이름' ? 'grid-cols-[minmax(6rem,2fr)_3fr] @3xl:col-span-full @3xl:grid-cols-[calc((50%-1.75rem)*0.4)_1fr]' : 'grid-cols-[minmax(6rem,2fr)_3fr]'}`}><dt className={`wrap-anywhere text-text-muted ${label.includes('.') ? 'font-mono' : ''}`}>{label}</dt><dd className="min-w-0 wrap-anywhere text-text">{value}</dd></div>)}
    </dl>
    {Boolean(figure?.skipped) && <p className="type-body text-text-muted">{`시작 시각이 없거나, 재시작됐거나, 구간이 겹친 포인트 ${figure!.skipped}개는 증가량을 계산하지 않았습니다.`}</p>}
  </div>;
}

/**
 * 대상이 보내는 데이터. 앱은 이미 알고, 컨테이너는 Docker Collector가 받은 기록으로 안다. 큰 그래프에 마우스나 포커스가 들어올 때
 * 한 번만 읽어, 보기만 할 때는 요청이 늘지 않는다. 모르는 동안과 실패했을 때는 undefined다.
 */
function useSignals({ source, name, service, signals: known }: MetricBoardTarget) {
  const [signals, setSignals] = useState<string[]>();
  const [asked, setAsked] = useState(false);
  const agentId = source.kind === 'agent' ? source.agentId : undefined;
  const container = service?.name ?? name;
  const reach = useCallback(() => {
    if (!agentId || asked) return;
    setAsked(true);
    api.getCollectorSetupStatus(agentId).then(status => setSignals(status.signals.filter(item => item.serviceName === container).map(item => item.signal)), () => {});
  }, [agentId, asked, container]);
  return [known ?? signals, reach] as const;
}
