import { incidentBands, incidentSpans, type ChartIncident } from '../../../components/charts/incidentSpans';
import { Fragment, useContext, useState, useEffect, useCallback, useId, useRef, type ReactNode } from 'react';
import { useLiveSearchParams } from '../../../hooks/useLiveSearchParams';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import {
  ResponsiveContainer, BarChart, Bar, ReferenceArea,
  XAxis, YAxis, CartesianGrid, Tooltip, useActiveTooltipLabel,
} from 'recharts';
import { Button, EmptyState, ExpandToggle, FOLD_SUMMARY, FoldChevron, LoadErrorBanner, Pagination, SegmentedControl, SearchInput, Select, TimeRangePicker, Truncate, type GlobalTimeRange } from '../../../components/common';
import {
  CHART_INITIAL_DIMENSION, CHART_MARGIN, CHART_STRIP_HEIGHT, ChartCard, ChartKeyboardReadout, ChartSkeleton, formatAxisValue, ChartSpanRow, ChartStats, ChartTooltip, cardTooltipProps, CardTooltip, LEVEL_MARK, fillBuckets, gridProps,
  levelBarShape, levelPatternId, levelPatterns, niceYAxis, timeXAxisProps, useChartTheme, yAxisProps, SELECTED_AREA, type TooltipPayloadItem,
} from '../../../components/charts';
import { chartCardClass } from '../../../components/charts/chartTheme';
import { useBreakpoint } from '../../../hooks/useMediaQuery';
import { api, type LogEntry, type LogHistogramBucket, type LogLevel } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { TracePanel } from '../../traces/components/TracePanel';
import { LogLine, LOG_DETAIL_INDENT, LOG_DETAIL_INDENT_DATED, LOG_LIST, LOG_ROW } from './LogLine';
import { LogRangeControl } from '../logRangeControl';
import { repeatLogs } from '../repeatLogs';
import { formatDateTimeRange, hasDatedTimes } from '../../../utils/incidentFormat';
import { ChartGantt, ChevronDown, ScrollText, X } from 'lucide-react';
import { StatusShape } from '../../../components/common/StatusShape';
import { Skeleton } from '../../../components/skeleton';

interface BaseProps {
  refreshKey: number;
  incidents?: ChartIncident[];
  /** Shared range from the page-header picker — drives the list AND the histogram. */
  range: GlobalTimeRange;
  traceId?: string;
  /** 조건 없이 비었을 때 대신 보일 안내(한 번도 받지 못한 앱의 `로그 수신 대기`). 목록·실패 표시는 그대로다. */
  emptyState?: ReactNode;
}

interface AgentSourceProps extends BaseProps {
  agentId: string;
  serviceKey: string;
  observedServiceId?: never;
}

interface DirectSourceProps extends BaseProps {
  observedServiceId: string;
  agentId?: never;
  serviceKey?: never;
}

type Props = AgentSourceProps | DirectSourceProps;

// Histogram window/bucket per header range — same widths as the request trends chart.
const RANGE_BUCKET: Record<GlobalTimeRange, { hours: number; bucketMins: number }> = {
  '1h': { hours: 1, bucketMins: 2 },
  '6h': { hours: 6, bucketMins: 10 },
  '24h': { hours: 24, bucketMins: 30 },
};

// 쌓는 순서(아래부터). 이름은 서버의 소문자 레벨 토큰이고, 표지는 LEVEL_MARK(채움·테두리·옅은 채움·빗금, DESIGN.md §1.5)다.
// 오류를 공통 기준선에 놓아 기간별 높이를 비교한다. 다른 레벨은 필터로 떼어 본다(DESIGN.md §1.5).
const LEVEL_BAR = (['error', 'warn', 'info', 'debug', 'trace'] as const).map((key) => ({ key, name: key, mark: LEVEL_MARK[key] }));

const LOG_LEVELS: { value: LogLevel | ''; label: string }[] = [
  { value: '', label: '전체' },
  { value: 'error', label: 'error' },
  { value: 'warn', label: 'warn' },
  { value: 'info', label: 'info' },
  { value: 'debug', label: 'debug' },
  { value: 'trace', label: 'trace' },
];

const PAGE_SIZE = 25;

function rangeFrom(range: GlobalTimeRange): string {
  return new Date(Date.now() - RANGE_BUCKET[range].hours * 3600 * 1000).toISOString();
}

/**
 * Reports the histogram's hovered/keyboard-focused bucket, so a click or Enter
 * can pick it. The active bucket lives in Recharts' own store, and this hook is
 * the only way to read it — hence the effect instead of lifted state.
 */
function ActiveBucketSync({ onChange }: { onChange: (t: number | undefined) => void }) {
  const label = useActiveTooltipLabel();
  useEffect(() => { onChange(typeof label === 'number' ? label : undefined); }, [label, onChange]);
  return null;
}

/** Stacked per-level log volume over the header range; a picked bar narrows the list to its bucket. */
function LogVolumeHistogram({ buckets, window: span, bucketMs, activeBucket, onPick, incidents = [] }: {
  incidents?: ChartIncident[];
  buckets: LogHistogramBucket[];
  window: [number, number];
  bucketMs: number;
  activeBucket: number | null;
  onPick: (bucketStart: number) => void;
}) {
  const theme = useChartTheme();
  const patterns = useId();
  const hovered = useRef<number | undefined>(undefined);
  const syncHovered = useCallback((t: number | undefined) => { hovered.current = t; }, []);
  const pick = () => { if (hovered.current !== undefined) onPick(hovered.current); };

  // The server returns only buckets that had logs; an absent one is zero logs.
  const data = fillBuckets(
    buckets.map((b) => ({ ...b, t: Date.parse(b.time) })),
    span,
    bucketMs,
    (t) => ({ t, time: '', error: 0, warn: 0, info: 0, debug: 0, trace: 0 }),
  );
  const totals = LEVEL_BAR.map((l) => ({ ...l, count: data.reduce((sum, b) => sum + b[l.key], 0) }));
  // Recharts의 accessibilityLayer는 숫자(시간) X축에서 현재 인덱스를 못 구해 화살표가 먹지 않고,
  // Enter는 툴팁을 끄기만 했다 — 키보드 구간 이동을 직접 둔다. null = 키보드로 고르는 중 아님.
  const [kbd, setKbd] = useState<number | null>(null);
  const kbdBucket = kbd === null ? undefined : data[kbd];
  const emphasized = kbdBucket ? kbdBucket.t : activeBucket;
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const step = e.key === 'ArrowRight' ? 1 : -1;
      setKbd((i) => i === null ? data.length - 1 : Math.min(data.length - 1, Math.max(0, i + step)));
    } else if (e.key === 'Enter') {
      if (kbdBucket) onPick(kbdBucket.t); else pick();
    } else if (e.key === 'Escape') {
      setKbd(null);
    }
  };
  const outages = incidentSpans(incidents, span, -bucketMs / 2);
  const peak = Math.max(0, ...data.map((b) => LEVEL_BAR.reduce((sum, l) => sum + b[l.key], 0)));
  // 레벨별 기간 합계 — 요청 추이의 `6시간 합계`와 같은 글자 줄이다. 위 레벨 필터와 같은 낱말이라 칩이면 눌리는 것처럼 보였다.
  const legend = <ChartStats period={`${Math.round((span[1] - span[0]) / 3_600_000)}시간 합계`}
    items={totals.filter((l) => l.count > 0).map((l) => ({ label: l.name, value: l.count.toLocaleString(), mark: l.mark }))} />;

  // 휴대폰에서는 차트를 접어 둔다: 제목과 레벨별 합계 한 줄(카드 76px)이고, 누르면 펼친다. 펼쳐 두면 첫 로그가 첫 화면 아래(y≈950)로 밀렸다(2026-12-18 점검).
  // 고른 구간이 있으면 그 구간을 보여야 하므로 펼친다.
  const wide = useBreakpoint('sm');
  const [open, setOpen] = useState(false);
  const collapsible = !wide && activeBucket === null;
  const toggle = (expanded: boolean) => (
    <button type="button" aria-expanded={expanded} onClick={() => setOpen(!expanded)}
      className="-my-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-left">
      로그 발생량<ChevronDown className={`text-text-muted transition-transform ${expanded ? 'rotate-180' : ''}`} />
    </button>
  );
  if (collapsible && !open) {
    return (
      <section className={`flex flex-wrap items-center justify-between gap-x-3 px-4 py-2 ${chartCardClass}`}>
        <h2 className="type-card-title text-text">{toggle(false)}</h2>
        {legend}
      </section>
    );
  }

  return (
    // 대상 상세에서 탭 패널은 h1 바로 아래다. 로그 탭의 첫 구역 제목이라 h2다(예전 서버 탭의 앱 패널은 h2 제목 아래라 h3였다).
    <ChartCard
      as="h2"
      title={collapsible ? toggle(true) : '로그 발생량'}
      unit={`건 / ${bucketMs / 60_000}분`}
      // 오른쪽은 기간 합계 한 줄뿐이라 40px 제목 줄이 필요 없다. 줄인 16px만큼 첫 로그가 첫 화면에 더 들어온다.
      compactHeader
      right={legend}
    >
      {outages.length > 0 && <ChartSpanRow left={CHART_MARGIN.left + 50} right={CHART_MARGIN.right + 6} x={span} spans={outages} />}
      <div
        tabIndex={0}
        role="group"
        aria-label="로그 발생량 차트. 좌우 방향키로 구간을 선택하고 Enter로 그 구간의 로그만 표시합니다."
        className="relative rounded-lg focus-visible:-outline-offset-2"
        data-plot
        onKeyDown={onKeyDown}
        onBlur={() => setKbd(null)}
      >
        <ResponsiveContainer width="100%" height={CHART_STRIP_HEIGHT} initialDimension={CHART_INITIAL_DIMENSION}>
          <BarChart data={data} margin={CHART_MARGIN} onClick={pick} style={{ cursor: 'pointer' }} accessibilityLayer={false}>
            {levelPatterns(patterns, LEVEL_MARK)}
            <CartesianGrid {...gridProps(theme)} />
            {incidentBands(outages)}
            <XAxis {...timeXAxisProps(theme, span)} padding={{ left: 6, right: 6 }} />
            <YAxis {...yAxisProps(theme)} {...niceYAxis(peak, '건')} tickFormatter={(v) => formatAxisValue(v)} allowDecimals={false} />
            {/* 막대의 커서는 고른 구간(SELECTED_AREA)과 같은 옅은 채움이다. recharts 기본 회색은 불투명해 격자를 가렸다. */}
            <Tooltip {...cardTooltipProps(theme)} cursor={{ fill: SELECTED_AREA.fill, fillOpacity: SELECTED_AREA.fillOpacity, stroke: 'none' }} content={({ active, label, payload, coordinate }) => (
              <CardTooltip coordinate={coordinate}><ChartTooltip
                active={active}
                label={label}
                // 견본은 막대와 같은 레벨 표지다(DESIGN.md §7 차트 값 상자).
                payload={(payload as TooltipPayloadItem[] | undefined)?.filter((item) => Number(item.value) > 0)
                  .map((item) => ({ ...item, mark: LEVEL_BAR.find((l) => l.key === item.dataKey)?.mark }))}
                unit="건"
                theme={theme}
                valueFormatter={(v) => v.toLocaleString('en-US')}
                // The hint lives where the pointer already is, not as a sentence under the chart.
                footer="누르면 이 구간의 로그만 표시합니다"
              /></CardTooltip>
            )} />
            <ActiveBucketSync onChange={syncHovered} />
            {/* 고른 구간은 중립 채움과 테두리로 감싼다(SELECTED_AREA). 다른 막대를 흐리게(0.35) 하던 때는 흐린 막대가 3:1 아래로 떨어져 읽히지 않았다. */}
            {emphasized !== null && emphasized !== undefined && (
              <ReferenceArea x1={emphasized - bucketMs / 2} x2={emphasized + bucketMs / 2} ifOverflow="hidden" {...SELECTED_AREA} />
            )}
            {LEVEL_BAR.map((l) => (
              // 막대는 shape가 레벨 표지로 그리고, 쌓인 칸 사이에 1px 틈을 둔다. 값 상자 견본도 같은 표지다.
              <Bar key={l.key} dataKey={l.key} stackId="lv" fill={l.mark.color} shape={levelBarShape(l.mark, levelPatternId(patterns, l.key))} name={l.name} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
        {/* 키보드로 고른 구간 — 보이는 사용자와 스크린리더 모두에게 같은 문장 */}
        <ChartKeyboardReadout>
          {kbdBucket && `${formatDateTimeRange(kbdBucket.t, kbdBucket.t + bucketMs)} · ${
            LEVEL_BAR.filter((l) => kbdBucket[l.key] > 0).map((l) => `${l.name} ${kbdBucket[l.key]}`).join(', ') || '0건'}. Enter로 이 구간만 보기`}
        </ChartKeyboardReadout>
      </div>
    </ChartCard>
  );
}

// Scalar entries of one metadata section. Nested values stay in the raw JSON —
// only a scalar makes sense as an exact-match filter or a key=value line.
function scalarEntries(log: LogEntry, section: 'attributes' | 'resource'): [string, string][] {
  const values = (log.metadata as Record<string, Record<string, unknown> | undefined> | undefined)?.[section];
  if (!values) return [];
  return Object.entries(values)
    .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
    .map(([key, value]) => [key, String(value)]);
}

function LogRow({ logs, dated, onOpenTrace, onFilterAttribute }: {
  logs: [LogEntry, ...LogEntry[]];
  dated: boolean;
  onOpenTrace: (traceId: string) => void;
  onFilterAttribute: (key: string, value: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [log] = logs;
  const repeated = logs.length > 1;
  const canExpand = repeated || Boolean(log.metadata && Object.keys(log.metadata).length);

  // 행 전체를 role=button으로 두면 안의 트레이스 버튼이 중첩 인터랙티브가 된다(axe nested-interactive).
  // 마우스는 행 어디를 눌러도 펼치고, 키보드·스크린리더는 끝의 펼침 버튼을 쓴다.
  // hover 채움은 접힌 행에만: 펼친 행 안의 칩·JSON 상자는 자기 면이 있어, 행까지 채우면 라이트에서 그 경계와 hover가 사라진다.
  return (
    <div
      className={`${LOG_ROW} ${canExpand ? 'cursor-pointer' : ''} ${canExpand && !expanded ? 'hover:bg-surface-hover active:not-has-[:is(a,button):active]:bg-surface-active' : ''}`}
      onClick={canExpand ? () => setExpanded(v => !v) : undefined}
    >
      {/* 시각이 앞서 목록이 시간순으로 읽힌다. 개요의 최근 로그와 같은 한 줄 행이다(LogLine). 줄 끝의 트레이스·펼침 자리는
          펼칠 것이 없는 행도 비워 두어 열이 맞는다. */}
      <LogLine time={log.createdAt} dated={dated} level={log.level} message={log.message} repeat={logs.length} wrap>
        <span className="ml-auto flex shrink-0 items-start justify-end gap-1 @lg:min-w-8">
          {log.traceId && (
            <Button
              variant="ghost"
              size="sm"
              onClick={(e) => { e.stopPropagation(); onOpenTrace(log.traceId!); }}
              title="트레이스 보기"
              // 펼침 버튼처럼 행 높이를 키우지 않는다 — 트레이스가 있는 행만 높아져 목록이 들쭉날쭉했다.
              // 터치 화면에서는 둘 다 44px(Button·IconButton sm)이라 당기는 양도 같다: 위아래 중심이 맞는다.
              className="-my-1.5 max-sm:-my-3"
            >
              <ChartGantt />
              트레이스
            </Button>
          )}
          {canExpand && (
            <ExpandToggle expanded={expanded} label="로그 상세 보기" className="-my-1.5 pressable:hover:bg-text/10 max-sm:-my-3"
              onClick={(e) => { e.stopPropagation(); setExpanded(v => !v); }} />
          )}
        </span>
      </LogLine>
      {expanded && (
        // Clicks and keys inside stay here — only the summary line collapses the row.
        // 요약 줄 → 펼친 내용 8px(label), 묶음 사이 8px(label), 묶음 라벨 → 내용 4px(intra).
        <div className={`mt-label cursor-auto space-y-label ${dated ? LOG_DETAIL_INDENT_DATED : LOG_DETAIL_INDENT}`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {repeated ? <ol className="space-y-label">{logs.map((entry, index) => <li key={entry.id} className="space-y-intra border-t border-border pt-label">
            <div className="flex flex-wrap items-center gap-inline">
              <span className="type-caption tabular-nums text-text-muted">{index + 1}번째 로그</span>
              {entry.traceId && <Button variant="ghost" size="sm" onClick={() => onOpenTrace(entry.traceId!)}><ChartGantt />트레이스</Button>}
            </div>
            <LogDetails log={entry} onFilterAttribute={onFilterAttribute} />
          </li>)}</ol> : <LogDetails log={log} onFilterAttribute={onFilterAttribute} />}
        </div>
      )}
    </div>
  );
}

function LogDetails({ log, onFilterAttribute }: { log: LogEntry; onFilterAttribute: (key: string, value: string) => void }) {
  const attributes = scalarEntries(log, 'attributes');
  const resource = scalarEntries(log, 'resource');
  return (
    <>
      {attributes.length > 0 && (
        <div className="space-y-intra">
        <p className="type-caption text-text-faint">Attributes</p>
        <div className="flex flex-wrap gap-1.5">
          {attributes.map(([key, value]) => (
            <Button
              key={key}
              variant="secondary"
              size="sm"
              onClick={() => onFilterAttribute(key, value)}
              title={`${key}=${value}인 로그만 보기`}
              // 긴 키도 칩 안에서 줄을 바꾼다(320px에서 키가 칩 밖으로 넘쳤다). 키 → = → 값 순서는 그대로다.
              className="h-auto min-h-8 max-w-full flex-wrap max-sm:h-auto max-sm:min-h-11 justify-start gap-x-0 py-1 text-left font-mono"
            >
              <span className="max-w-full wrap-anywhere text-text-faint">{key}</span>
              <span>=</span>
              <span className="min-w-0 break-all">{value}</span>
            </Button>
          ))}
        </div>
        </div>
      )}
      {resource.length > 0 && (
        <div className="space-y-intra">
        <p className="type-caption text-text-faint">Resource</p>
        <dl className="grid gap-x-4 gap-y-1 font-mono text-xs/5 sm:grid-cols-[max-content_1fr]">
          {resource.map(([key, value]) => (
            <Fragment key={key}><dt className="text-text-faint">{key}</dt><dd className="break-all text-text">{value}</dd></Fragment>
          ))}
        </dl>
        </div>
      )}
      {/* The same fields again plus anything nested — closed, since the lists above already read it. */}
      {log.metadata && <details className="group">
        <summary className={FOLD_SUMMARY}>원본 JSON<FoldChevron /></summary>
        <pre className="mt-intra text-xs/5 font-mono text-text-muted surface-sunken px-3 cell whitespace-pre-wrap break-all">
          {JSON.stringify(log.metadata, null, 2)}
        </pre>
      </details>}
    </>
  );
}

function ServiceLogsPanel(props: Props) {
  const { refreshKey, range, traceId } = props;
  const directServiceId = 'observedServiceId' in props ? props.observedServiceId : undefined;
  const agentId = 'agentId' in props ? props.agentId : undefined;
  const serviceKey = 'serviceKey' in props ? props.serviceKey : undefined;
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [inputValue, setInputValue] = useState('');
  // Exact match on one structured attribute, set by clicking it on a row.
  const [attrFilter, setAttrFilter] = useState<{ key: string; value: string } | null>(null);
  // One recurring error, set by following it from the logs page (?pattern=).
  const [searchParams, setSearchParams] = useLiveSearchParams();
  const pattern = searchParams.get('pattern') ?? undefined;
  // 레벨도 주소에 둔다: 장애 화면이 오류 로그만 거른 목록을 연다(?level=error).
  const level = LOG_LEVELS.find(({ value }) => value === searchParams.get('level'))?.value ?? '';
  const clearParam = (name: 'pattern' | 'traceId') => {
    setSearchParams(params => { params.delete(name); return params; }, { replace: true });
    setPage(1);
  };
  const [histogram, setHistogram] = useState<{ buckets: LogHistogramBucket[]; window: [number, number] }>({ buckets: [], window: [0, 1] });
  // A histogram bucket picked by click/Enter narrows the list to that slice.
  // Tied to the range it was picked in, so switching range drops it.
  const [picked, setPicked] = useState<{ from: number; range: GlobalTimeRange } | null>(null);
  const activeBucket = picked?.range === range ? picked.from : null;
  const bucketMs = RANGE_BUCKET[range].bucketMins * 60_000;
  const [live, setLive] = useState(false);
  const [page, setPage] = useState(1);
  // 조회 실패를 따로 둔다 — 실패 후 빈 목록이 '수집된 로그가 없습니다'로 읽혀 장애를 가렸다.
  // stale = 실시간 갱신 실패: 이전 행은 남기되 최신이 아님을 표시한다.
  const [loadError, setLoadError] = useState<{ message: string; stale: boolean } | null>(null);
  const [histogramFailed, setHistogramFailed] = useState(false);

  // One filter set for the list and the histogram — built twice, traceId reached
  // only the list and the histogram counted every log.
  const filters = {
    level: level || undefined,
    search: search || undefined,
    attrKey: attrFilter?.key,
    attrValue: attrFilter?.value,
    traceId,
    fingerprint: pattern,
  };

  const searchRef = useRef<HTMLInputElement>(null);
  // 지금 화면의 조건. 먼저 보낸 조회가 늦게 오면 이전 조건의 결과이므로 버린다. 요청마다 버리지 않고 조건으로 견준다:
  // 5초마다 다시 받는 실시간에서는 5초보다 느린 응답이 다음 요청에 밀려 끝내 보이지 않는다.
  const volumeKey = JSON.stringify([directServiceId, agentId, serviceKey, level, search, attrFilter, range, traceId, pattern]);
  const queryKey = JSON.stringify([volumeKey, page, activeBucket]);
  const lastQuery = useRef<string | null>(null);
  const lastVolume = useRef<string | null>(null);
  const fetch = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = {
        ...filters,
        // A trace's logs are found by id, not by time — a trace older than the
        // header range would otherwise come up empty.
        from: traceId ? undefined : activeBucket === null ? rangeFrom(range) : new Date(activeBucket).toISOString(),
        to: traceId || activeBucket === null ? undefined : new Date(activeBucket + bucketMs).toISOString(),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      };
      const res = directServiceId
        ? await api.getObservedServiceLogs(directServiceId, params)
        : await api.getAgentServiceLogs(agentId!, serviceKey!, params);
      if (lastQuery.current !== queryKey) return;
      // The header range is a prop, so a narrower window can strand us past the
      // last page; fall back to the first rather than showing an empty table.
      if ((res?.data?.length ?? 0) === 0 && (res?.total ?? 0) > 0 && page > 1) {
        setPage(1);
        return;
      }
      setLogs(res?.data ?? []);
      setTotal(res?.total ?? 0);
      setLoadError(null);
    } catch (err) {
      if (lastQuery.current !== queryKey) return;
      // 화면 안에 실패 상태를 그리므로 토스트는 쓰지 않는다. 조건·기간이 바뀐 조회가 실패하면
      // 이전 행은 다른 조건의 결과라 비운다.
      if (!silent) { setLogs([]); setTotal(0); }
      setLoadError({ message: getErrorMessage(err), stale: silent });
    } finally {
      if (lastQuery.current === queryKey) setLoading(false);
    }
  }, [agentId, directServiceId, serviceKey, refreshKey, level, search, attrFilter, range, page, traceId, pattern, activeBucket]); // eslint-disable-line react-hooks/exhaustive-deps

  // 머리말의 30초 갱신(refreshKey만 바뀜)은 조용히 다시 받는다. 뼈대로 바꾸면 펼친 행이 접히고 목록이 뛰었다.
  // 조건·기간·쪽이 바뀐 조회만 뼈대를 보인다(이전 행은 다른 조건의 결과다).
  useEffect(() => {
    const silent = lastQuery.current === queryKey;
    lastQuery.current = queryKey;
    fetch(silent);
  }, [fetch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Volume histogram — follows the header range and the view filters. One trace's
  // logs fall in a bar or two of a range-wide chart, so it is left out then.
  const fetchHistogram = useCallback(() => {
    const r = RANGE_BUCKET[range];
    const to = Date.now();
    const from = to - r.hours * 3600 * 1000;
    if (traceId) {
      setHistogram({ buckets: [], window: [from, to] });
      return;
    }
    const params = { ...filters, from: new Date(from).toISOString(), bucketMins: r.bucketMins };
    const request = directServiceId
      ? api.getObservedServiceLogHistogram(directServiceId, params)
      : api.getAgentServiceLogHistogram(agentId!, serviceKey!, params);
    request
      .then((b) => { if (lastVolume.current !== volumeKey) return; setHistogram({ buckets: b ?? [], window: [from, to] }); setHistogramFailed(false); })
      .catch(() => { if (lastVolume.current !== volumeKey) return; setHistogram({ buckets: [], window: [from, to] }); setHistogramFailed(true); });
  }, [agentId, directServiceId, serviceKey, level, search, attrFilter, pattern, traceId, range, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    lastVolume.current = volumeKey;
    fetchHistogram();
  }, [fetchHistogram]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live tail: 5s silent polling of both list and histogram.
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => {
      fetch(true);
      fetchHistogram();
    }, 5_000);
    return () => clearInterval(id);
  }, [live, fetch, fetchHistogram]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const dated = hasDatedTimes(logs.map((log) => log.createdAt));
  const wide = useBreakpoint('sm');
  // 휴대폰은 필터 줄이 44px 한 줄로 꽉 차서 기간은 범위 줄에 남는다(ServerAppTab).
  const onRangeChange = useContext(LogRangeControl);

  const hasConditions = !!(search || level || attrFilter || pattern || traceId || activeBucket !== null);
  // 필터 해제를 누르면 그 버튼이 사라진다. 포커스를 검색창으로 옮겨 다음 검색을 바로 이어 간다.
  const clearConditions = () => {
    setSearch(''); setInputValue(''); setAttrFilter(null); setPicked(null); setPage(1);
    if (pattern || traceId || level) setSearchParams(params => { ['pattern', 'traceId', 'level'].forEach(name => params.delete(name)); return params; }, { replace: true });
    searchRef.current?.focus();
  };
  // 칩을 눌러 필터 하나를 풀면 칩이 사라진다. 포커스를 검색창으로 옮긴다.
  const afterChipRemoved = () => searchRef.current?.focus();

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearch(inputValue);
    setPage(1);
  };

  const pickLevel = (v: LogLevel | '') => {
    setSearchParams(params => { if (v) params.set('level', v); else params.delete('level'); return params; }, { replace: true });
    setPage(1);
  };
  return (
    <div className="space-y-heading">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        {/* Level filter */}
        {/* 보기 필터임을 라벨로 밝힌다 — 위 '수집 레벨'(저장 설정)과 같은 표기라 혼동됐다. */}
        {/* 휴대폰에서는 레벨을 선택 상자로 바꿔 검색·실시간과 44px 한 줄에 둔다. 여섯 칸 버튼 줄과 그 라벨이 두 줄을 차지했다(2026-12-18 점검). */}
        {wide ? (
          <div className="flex items-center gap-label">
            <span className="whitespace-nowrap type-caption text-text-faint">레벨 필터</span>
            <SegmentedControl size="md" options={LOG_LEVELS} value={level} onChange={pickLevel} ariaLabel="레벨 필터" />
          </div>
        ) : (
          <Select aria-label="레벨 필터" value={level} onChange={(e) => pickLevel(e.target.value as LogLevel | '')} wrapperClassName="order-2 w-28 shrink-0">
            {LOG_LEVELS.map((o) => <option key={o.value} value={o.value}>{o.value ? o.label : '전체 레벨'}</option>)}
          </Select>
        )}

        {/* Search */}
        <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-1.5 max-sm:order-1 max-sm:min-w-32 sm:min-w-48">
          <SearchInput
            ref={searchRef}
            wrapperClassName="flex-1"
            aria-label="로그 메시지 검색"
            value={inputValue}
            onChange={e => setInputValue(e.target.value)}
            onClear={() => { setSearch(''); setInputValue(''); setPage(1); }}
            // 휴대폰의 검색창은 레벨·실시간과 한 줄이라 약 110px이다. 예시 문구는 잘려 `예: connection r…`가 되었다.
            placeholder={wide ? '예: connection refused' : '메시지 검색'}
          />
        </form>

        {/* Active attribute filter, set by clicking an attribute on a row */}
        {attrFilter && (
          // 칩의 이름은 보이는 조건 + ` 필터 해제`다. title은 이름이 되지 않아 화면 낭독기에는 `key=value`만 읽혔다.
          <Button
            variant="ghost"
            size="sm"
            className="max-w-full min-w-0 font-mono max-sm:order-last"
            onClick={() => { setAttrFilter(null); setPage(1); afterChipRemoved(); }}
          >
            <Truncate text={`${attrFilter.key}=${attrFilter.value}`} /><span className="sr-only"> 필터 해제</span>
            <X />
          </Button>
        )}

        {/* Active pattern filter, set by following a recurring error from the logs page */}
        {pattern && (
          <Button variant="ghost" size="sm" className="max-sm:order-last" onClick={() => { clearParam('pattern'); afterChipRemoved(); }}>
            <span>선택한 패턴만</span><span className="sr-only"> 필터 해제</span>
            <X />
          </Button>
        )}

        {/* Active trace filter, set by following a trace's logs link */}
        {traceId && (
          <Button variant="ghost" size="sm" className="max-sm:order-last" onClick={() => { clearParam('traceId'); afterChipRemoved(); }}>
            <span>트레이스 <span className="font-mono">{traceId.slice(0, 8)}</span>의 로그만</span><span className="sr-only"> 필터 해제</span>
            <X />
          </Button>
        )}

        {/* Active time-slice filter, set by picking a histogram bar */}
        {activeBucket !== null && (
          <Button
            variant="ghost"
            size="sm"
            className="max-sm:order-last"
            onClick={() => { setPicked(null); setPage(1); afterChipRemoved(); }}
          >
            <span className="tabular-nums">{formatDateTimeRange(activeBucket, activeBucket + bucketMs)}</span><span className="sr-only"> 구간 필터 해제</span>
            <X />
          </Button>
        )}

        {/* Live tail: 5s silent polling while on. 눌림은 Button의 aria-pressed 모양(SELECTED_CELL)과 점의 모양(꽉 찬 원 / 점선 원)으로 말한다. 점 색만으로는 갈리지 않았다. */}
        {wide && onRangeChange && <TimeRangePicker value={range} onChange={onRangeChange} />}
        <Button variant="secondary" className="max-sm:order-3" aria-pressed={live} onClick={() => { setLive(v => !v); setPage(1); }} title="5초마다 자동 갱신">
          <StatusShape tone={live ? 'healthy' : 'idle'} size={8} />
          실시간
        </Button>
      </div>

      {/* Volume histogram — stacked per-level counts over the header range */}
      {histogramFailed && (
        <LoadErrorBanner role="status" title="로그 발생량을 불러오지 못했습니다" retryLabel="로그 발생량 다시 불러오기" onRetry={fetchHistogram} />
      )}
      {/* 첫 로드: 차트 자리를 미리 둔다. 장애가 있으면 플롯 위 이름표 줄(22px)까지다. 휴대폰은 접힌 한 줄이라 두지 않는다. */}
      {histogram.window[0] === 0 && !histogramFailed && !traceId && (
        <div aria-hidden="true" className="max-sm:hidden"><ChartCard as="h2" title="로그 발생량" compactHeader><ChartSkeleton height={CHART_STRIP_HEIGHT + (props.incidents?.length ? 22 : 0)} /></ChartCard></div>
      )}
      {histogram.buckets.length > 0 && (
        <LogVolumeHistogram
          incidents={props.incidents}
          buckets={histogram.buckets}
          window={histogram.window}
          bucketMs={bucketMs}
          activeBucket={activeBucket}
          onPick={(from) => { setPicked({ from, range }); setPage(1); }}
        />
      )}

      {/* 개수·불러오는 중을 늘 있는 한 줄(role=status)이 말한다. 불러오는 동안에도 보여서 개수가 온 뒤 목록이 밀리지 않는다. 줄을 상태마다 새로 끼우면 화면 낭독기가 바뀐 결과를 읽지 않았다.
          빈 결과와 실패는 아래 빈 상태·배너가 말한다. */}
      <div className="space-y-label">
        <p role="status" className={`type-caption tabular-nums text-text-faint ${loading || total > 0 ? '' : 'sr-only'}`}>
          {loading
            ? '로그를 불러오는 중…'
            : total > 0
              ? `${total.toLocaleString()}건 중 ${((page - 1) * PAGE_SIZE + 1).toLocaleString()}~${Math.min(page * PAGE_SIZE, total).toLocaleString()}`
              : ''}
        </p>

        {/* Live refresh failed — keep the rows, say they are no longer current */}
        {loadError?.stale && logs.length > 0 && (
          <LoadErrorBanner role="status" title="최신 로그를 불러오지 못했습니다" message="아래는 이전 조회 결과입니다." onRetry={() => void fetch()} />
        )}

        {/* List */}
        {loading ? (
          <div aria-hidden="true" className="space-y-label">
            {[1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="h-10 rounded-md" />
            ))}
          </div>
        ) : logs.length === 0 && loadError ? (
          <LoadErrorBanner title="로그를 불러오지 못했습니다" message={loadError.message} onRetry={() => void fetch()} />
        ) : logs.length === 0 && !hasConditions && props.emptyState ? (
          props.emptyState
        ) : logs.length === 0 ? (
          <EmptyState icon={ScrollText}
            title={search ? `'${search}'에 맞는 로그가 없습니다` : hasConditions ? '조건에 맞는 로그가 없습니다' : '이 기간에 받은 로그가 없습니다'}
            description={hasConditions ? undefined : '기간을 바꾸거나 앱의 로그 전송 설정을 확인하세요.'}
            action={hasConditions ? { label: '필터 해제', onClick: clearConditions } : undefined} />
        ) : (
          // 개요의 최근 로그와 같은 목록 틀이다(LogLine): 행 사이 선, 글자는 본문 정렬선에서 시작한다.
          <div className={LOG_LIST}>
            {repeatLogs(logs).map(group => (
              <LogRow
                key={group[0].id}
                logs={group}
                dated={dated}
                onOpenTrace={setActiveTraceId}
                onFilterAttribute={(key, value) => { setAttrFilter({ key, value }); setPage(1); }}
              />
            ))}
            {totalPages > 1 && (
              <div className="flex items-center justify-end cell">
                {/* Live tail only ever shows the newest page, so leaving page 1 turns it off. */}
                <Pagination
                  page={page}
                  totalPages={totalPages}
                  onChange={p => { setPage(p); if (p > 1) setLive(false); }}
                  previousLabel="이전"
                  nextLabel="다음"
                />
              </div>
            )}
          </div>
        )}
      </div>
      {activeTraceId && (
        <TracePanel traceId={activeTraceId} target={props.observedServiceId ? { kind: 'direct', observedServiceId: props.observedServiceId } : { kind: 'agent', agentId: props.agentId!, serviceKey: props.serviceKey! }} onClose={() => setActiveTraceId(null)} />
      )}
    </div>
  );
}

export function AgentServiceLogsTab(props: AgentSourceProps) {
  return <ServiceLogsPanel {...props} />;
}

export function DirectServiceLogsTab(props: DirectSourceProps) {
  return <ServiceLogsPanel {...props} />;
}
