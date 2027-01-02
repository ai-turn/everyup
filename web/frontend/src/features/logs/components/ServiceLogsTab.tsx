import { incidentBands, incidentSpans, type ChartIncident } from '../../../components/charts/incidentSpans';
import { useContext, useState, useEffect, useCallback, useId, useMemo, useRef, type ReactNode } from 'react';
import type { To } from 'react-router-dom';
import { useLiveSearchParams } from '../../../hooks/useLiveSearchParams';
import { useRetentionNote } from '../../../hooks/useRetentionNote';
import { useTimeRange } from '../../../hooks/useTimeRange';
import { isPast, lengthLabel, stepOf, windowOf } from '../../../components/common/timeRange';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import {
  ResponsiveContainer, BarChart, Bar, ReferenceArea,
  XAxis, YAxis, CartesianGrid, Tooltip, useActiveTooltipLabel,
} from 'recharts';
import { Button, EmptyState, LoadErrorBanner, Pagination, SegmentedControl, SearchInput, Select, TimeRangePicker, Truncate, type GlobalTimeRange } from '../../../components/common';
import {
  CHART_INITIAL_DIMENSION, CHART_MARGIN, CHART_STRIP_HEIGHT, ChartCard, ChartKeyboardReadout, ChartSkeleton, formatAxisValue, ChartSpanRow, ChartStats, ChartTooltip, cardTooltipProps, CardTooltip, LEVEL_MARK, fillBuckets, gridProps, plotInset, plotWindow, ChartAnnotations,
  levelBarShape, levelPatternId, levelPatterns, niceYAxis, timeXAxisProps, useChartTheme, yAxisProps, SELECTED_AREA, type TooltipPayloadItem,
} from '../../../components/charts';
import { chartCardClass } from '../../../components/charts/chartTheme';
import { useBreakpoint } from '../../../hooks/useMediaQuery';
import { api, type LogEntry, type LogHistogramBucket, type LogLevel, type LogPattern, type LogQuery, type LogTargetCount, type TrafficSource } from '../../../services/api';
import { staleClass, useHeldQuery } from '../../../hooks/useHeldQuery';
import { TracePanel, type TraceTarget } from '../../traces/components/TracePanel';
import { ownerOf, type ServerTarget } from '../../servers/serverTargets';
import { LOG_LIST } from './LogLine';
import { LogPatternTable } from './LogPatternTable';
import { LogRow } from './LogRow';
import { LogTargets } from './LogTargets';
import { LogRangeControl } from '../logRangeControl';
import { repeatLogs } from '../repeatLogs';
import { logRequest } from '../logFields';
import { formatDateTimeRange, formatDuration, hasDatedTimes } from '../../../utils/incidentFormat';
import { ChevronDown, ScrollText, X } from 'lucide-react';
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

/** 서버의 모든 앱과 컨테이너를 함께 볼 때의 대상. */
interface ServerTargets {
  targets: ServerTarget[];
  /** 대상별 로그에서 하나를 골랐다. */
  onPickTarget: (id: string) => void;
}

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
/** 서버 전체에서는 차트 옆에 대상별 로그가 선다. */
const BESIDE_TARGETS = 'grid items-start gap-4 [&>:first-child]:h-auto xl:grid-cols-[minmax(0,1fr)_21rem]';
const VOLUME_INSET = plotInset(CHART_MARGIN);

/** 조회할 시간. 최근이면 끝을 보내지 않아 방금 온 로그도 받는다. */
function bounds(range: GlobalTimeRange) {
  const [from, to] = windowOf(range).map((time) => new Date(time).toISOString());
  return isPast(range) ? { from, to } : { from };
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
  /** 이전 기간의 막대가 남아 있는 동안에는 없다. */
  onPick?: (bucketStart: number) => void;
}) {
  const theme = useChartTheme();
  const patterns = useId();
  const hovered = useRef<number | undefined>(undefined);
  const syncHovered = useCallback((t: number | undefined) => { hovered.current = t; }, []);
  const pick = () => { if (hovered.current !== undefined) onPick?.(hovered.current); };

  // The server returns only buckets that had logs; an absent one is zero logs.
  const first = buckets.find((b) => LEVEL_BAR.some((l) => b[l.key] > 0));
  const retention = useRetentionNote('logs', span, first && Date.parse(first.time));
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
      if (kbdBucket) onPick?.(kbdBucket.t); else pick();
    } else if (e.key === 'Escape') {
      setKbd(null);
    }
  };
  const outages = incidentSpans(incidents, span, -bucketMs / 2);
  const peak = Math.max(0, ...data.map((b) => LEVEL_BAR.reduce((sum, l) => sum + b[l.key], 0)));
  // 레벨별 기간 합계 — 요청 추이의 `6시간 합계`와 같은 글자 줄이다. 위 레벨 필터와 같은 낱말이라 칩이면 눌리는 것처럼 보였다.
  const legend = <ChartStats period={`${lengthLabel(span[1] - span[0])} 합계`}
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
      unit={`건 / ${formatDuration(bucketMs / 1000)}`}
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
        {...plotWindow(span)}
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
                // 이미 고른 구간은 눌러도 바뀌는 것이 없어 안내하지 않는다. 해제는 위의 구간 칩이 한다.
                footer={activeBucket === Number(label) ? undefined : '누르면 이 구간의 로그만 표시합니다'}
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
        {retention && <ChartAnnotations inset={VOLUME_INSET} x={span} y={[0, peak || 1]} spans={[retention]} areas={[data.map((b) => [b.t, LEVEL_BAR.reduce((sum, l) => sum + b[l.key], 0)])]} />}
        {/* 키보드로 고른 구간 — 보이는 사용자와 스크린리더 모두에게 같은 문장 */}
        <ChartKeyboardReadout>
          {kbdBucket && `${formatDateTimeRange(kbdBucket.t, kbdBucket.t + bucketMs)} · ${
            LEVEL_BAR.filter((l) => kbdBucket[l.key] > 0).map((l) => `${l.name} ${kbdBucket[l.key]}`).join(', ') || '0건'}${kbdBucket.t === activeBucket ? '' : '. Enter로 이 구간만 보기'}`}
        </ChartKeyboardReadout>
      </div>
    </ChartCard>
  );
}

function ServiceLogsPanel(props: BaseProps & { source: TrafficSource; server?: ServerTargets }) {
  const { refreshKey, range, traceId, server } = props;
  const subject = JSON.stringify(props.source);
  const [activeTrace, setActiveTrace] = useState<{ traceId: string; target: TraceTarget } | null>(null);
  // Exact match on one structured attribute, set by clicking it on a row.
  const [attrFilter, setAttrFilter] = useState<{ key: string; value: string } | null>(null);
  // One recurring error, set by following it from the logs page (?pattern=).
  const [searchParams, setSearchParams] = useLiveSearchParams();
  const pattern = searchParams.get('pattern') ?? undefined;
  // 레벨도 주소에 둔다: 장애 화면이 오류 로그만 거른 목록을 연다(?level=error).
  const level = LOG_LEVELS.find(({ value }) => value === searchParams.get('level'))?.value ?? '';
  // 검색어와 쪽도 주소에 둔다: 새로고침해도 남고 링크로 넘길 수 있다. API 요청 탭의 `q`·`page`와 한 주소를 나눠 쓰므로(앱·컨테이너 페이지) 이름을 가른다.
  const search = searchParams.get('logQ') ?? '';
  const requestedPage = Number(searchParams.get('logPage'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 1 ? requestedPage : 1;
  // 조건을 바꾸면 쪽은 처음으로 돌아간다(changes가 쪽을 정하지 않으면).
  const update = useCallback((changes: Record<string, string | null> = {}) => setSearchParams(params => {
    for (const [name, value] of Object.entries({ logPage: null, ...changes })) {
      if (value) params.set(name, value); else params.delete(name);
    }
    return params;
  }, { replace: true }), [setSearchParams]);
  // 검색창은 입력을 스스로 쥐고, 주소의 검색어가 바뀌면(필터 해제) 따라간다.
  const [inputValue, setInputValue] = useState(search);
  const [shownSearch, setShownSearch] = useState(search);
  if (shownSearch !== search) { setShownSearch(search); setInputValue(search); }
  // 시간순 목록 대신 자주 발생한 오류·경고를 본다.
  const frequent = searchParams.get('logView') === 'frequent';
  // 차트에서 고른 구간의 시작(epoch ms)은 API 요청의 `at`처럼 주소에 둔다. 폭은 기간이 정하므로, 기간을 바꾸면 그 막대에 맞추고 벗어나면 없는 것으로 본다.
  const span = useMemo(() => { void refreshKey; return windowOf(range); }, [range, refreshKey]);
  const bucketMs = stepOf(span);
  const slot = Math.floor((Number(searchParams.get('logAt')) || NaN) / bucketMs) * bucketMs;
  const activeBucket = slot + bucketMs > span[0] && slot < span[1] ? slot : null;
  // 새로고침하면 꺼진다. 지난 시간을 보는 동안에는 새 로그가 없어 꺼져 있고, 켜면 최근으로 돌아온다.
  const { past, goRecent } = useTimeRange();
  const [liveOn, setLive] = useState(false);
  const live = liveOn && !past;
  // One filter set for the list and the histogram — built twice, traceId reached
  // only the list and the histogram counted every log.
  const filters = JSON.stringify({
    level: level || undefined,
    search: search || undefined,
    attrKey: attrFilter?.key,
    attrValue: attrFilter?.value,
    traceId,
    fingerprint: pattern,
  });

  const searchRef = useRef<HTMLInputElement>(null);
  // 목록과 자주 발생한 오류·경고는 같은 로그를 본다.
  const listParams = useCallback((): LogQuery => {
    // A trace's logs are found by id, not by time — a trace older than the
    // header range would otherwise come up empty.
    const all = bounds(range);
    return { ...JSON.parse(filters), ...(traceId ? {} : activeBucket === null ? all
      // 첫 막대는 기간이 시작하는 시각부터 센다.
      : { from: new Date(Math.max(activeBucket, Date.parse(all.from))).toISOString(), to: new Date(activeBucket + bucketMs).toISOString() }) };
  }, [filters, traceId, range, activeBucket, bucketMs]);
  const loadLogs = useCallback(async () => {
    const res = await api.getLogs(JSON.parse(subject), { ...listParams(), limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
    return { logs: res?.data ?? [], total: res?.total ?? 0, page };
  }, [subject, listParams, page]);
  const list = useHeldQuery(loadLogs, subject, JSON.stringify([filters, range, page, activeBucket]), refreshKey);
  const { logs, total, page: shownPage } = list.data ?? { logs: [], total: 0, page: 1 };
  // 이전 조건의 결과가 비었으면 남길 행이 없다. 새 조건도 비었다고 말하지 않게 뼈대를 둔다.
  const loading = list.error === null && (!list.data || (list.stale && logs.length === 0));
  // 기간이 좁아지거나 로그가 지워져 마지막 쪽을 넘었으면 첫 쪽으로 간다.
  const pastEnd = !list.stale && page > 1 && list.data?.logs.length === 0;
  useEffect(() => { if (pastEnd) update(); }, [pastEnd, update]);

  const loadPatterns = useCallback(async () => {
    const window = windowOf(range);
    const found = await api.getFrequentLogs(JSON.parse(subject), listParams());
    return { patterns: found?.patterns ?? [], total: found?.total ?? 0, window };
  }, [subject, listParams, range]);
  const patterns = useHeldQuery<{ patterns: LogPattern[]; total: number; window: [number, number] }>(loadPatterns, subject, JSON.stringify([filters, range, activeBucket]), refreshKey);

  // Volume histogram — follows the header range and the view filters. One trace's
  // logs fall in a bar or two of a range-wide chart, so it is left out then.
  const loadVolume = useCallback(async () => {
    const window = windowOf(range);
    const params = { ...JSON.parse(filters), ...bounds(range) };
    const volume = traceId ? null : await api.getLogHistogram(JSON.parse(subject), params);
    return { buckets: volume?.buckets ?? [], targets: volume?.targets ?? [], window, bucketMs: volume ? volume.stepSeconds * 1000 : stepOf(window) };
  }, [subject, filters, traceId, range]);
  const volume = useHeldQuery<{ buckets: LogHistogramBucket[]; targets: LogTargetCount[]; window: [number, number]; bucketMs: number }>(loadVolume, subject, JSON.stringify([filters, range]), refreshKey);

  // Live tail: 5s silent polling of the list, the patterns and the histogram.
  const refreshList = list.refresh, refreshVolume = volume.refresh, refreshPatterns = patterns.refresh;
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => { refreshList(); refreshVolume(); refreshPatterns(); }, 5_000);
    return () => clearInterval(id);
  }, [live, refreshList, refreshVolume, refreshPatterns]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const dated = hasDatedTimes(logs.map((log) => log.createdAt));
  // 파일이나 컨테이너의 로그는 대부분 요청과 이어지지 않는다. 그런 쪽에는 요청 칸을 두지 않는다.
  const withRequest = logs.some((log) => log.traceId || logRequest(log));
  const wide = useBreakpoint('sm');
  // 휴대폰은 필터 줄이 44px 한 줄로 꽉 차서 기간은 범위 줄에 남는다(ServerAppTab).
  const rangeInFilters = useContext(LogRangeControl);

  const hasConditions = !!(search || level || attrFilter || pattern || traceId || activeBucket !== null);
  // 필터 해제를 누르면 그 버튼이 사라진다. 포커스를 검색창으로 옮겨 다음 검색을 바로 이어 간다.
  const clearConditions = () => {
    setInputValue(''); setAttrFilter(null);
    update({ logQ: null, pattern: null, traceId: null, level: null, logAt: null });
    searchRef.current?.focus();
  };
  // 칩을 눌러 필터 하나를 풀면 칩이 사라진다. 포커스를 검색창으로 옮긴다.
  const afterChipRemoved = () => searchRef.current?.focus();

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    update({ logQ: inputValue });
  };

  const retention = useRetentionNote('logs', useMemo(() => windowOf(range), [range]));
  const ownerTarget = (log: LogEntry) => server && ownerOf(server.targets, log);
  // 목록에서 막 사라진 컨테이너는 로그에 적힌 이름으로 부른다.
  const rowOwner = (log: LogEntry) => {
    if (!server) return undefined;
    const target = ownerTarget(log);
    return { name: target?.name ?? log.serviceName ?? '', container: target ? target.kind === 'container' : Boolean(log.agentId) };
  };
  // 자주 발생한 오류의 행을 누르면 그 행이 사라진다. 잃은 포커스는 보기 버튼이 받는다.
  const viewRef = useRef<HTMLDivElement>(null);
  const wasFrequent = useRef(frequent);
  useEffect(() => {
    if (wasFrequent.current && !frequent && document.activeElement === document.body) viewRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    wasFrequent.current = frequent;
  }, [frequent]);
  const openTrace = (log: LogEntry, id: string) => {
    const target = props.source.kind === 'server' ? ownerTarget(log)?.source : props.source;
    if (target) setActiveTrace({ traceId: id, target });
  };
  const pickLevel = (v: LogLevel | '') => update({ level: v });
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

        {/* 입력하는 대로 거르지 않는다. 로그 검색은 메시지를 모두 훑는 조회라, 글자마다 보내면 로그가 많은 서버에서 느려진다. */}
        <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-2 max-sm:order-1 max-sm:min-w-32 sm:min-w-64">
          <SearchInput
            ref={searchRef}
            wrapperClassName="flex-1"
            aria-label="로그 메시지 검색"
            enterKeyHint="search"
            value={inputValue}
            onChange={e => setInputValue(e.target.value)}
            onClear={() => { setInputValue(''); update({ logQ: null }); }}
            // 휴대폰의 검색창은 레벨·실시간과 한 줄이라 약 110px이다. 예시 문구는 잘려 `예: connection r…`가 되었다.
            placeholder={wide ? '예: connection refused' : '메시지 검색'}
          />
          {/* 휴대폰은 자리가 없어 키보드의 검색 키를 쓴다. */}
          {wide && <Button type="submit" variant="secondary">검색</Button>}
        </form>

        {/* Active attribute filter, set by clicking an attribute on a row */}
        {attrFilter && (
          // 칩의 이름은 보이는 조건 + ` 필터 해제`다. title은 이름이 되지 않아 화면 낭독기에는 `key=value`만 읽혔다.
          <Button
            variant="ghost"
            size="sm"
            className="max-w-full min-w-0 font-mono max-sm:order-last"
            onClick={() => { setAttrFilter(null); update(); afterChipRemoved(); }}
          >
            <Truncate text={`${attrFilter.key}=${attrFilter.value}`} /><span className="sr-only"> 필터 해제</span>
            <X />
          </Button>
        )}

        {/* Active pattern filter, set by following a recurring error from the logs page */}
        {pattern && (
          <Button variant="ghost" size="sm" className="max-sm:order-last" onClick={() => { update({ pattern: null }); afterChipRemoved(); }}>
            <span>선택한 패턴만</span><span className="sr-only"> 필터 해제</span>
            <X />
          </Button>
        )}

        {/* Active trace filter, set by following a trace's logs link */}
        {traceId && (
          <Button variant="ghost" size="sm" className="max-sm:order-last" onClick={() => { update({ traceId: null }); afterChipRemoved(); }}>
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
            onClick={() => { update({ logAt: null }); afterChipRemoved(); }}
          >
            <span className="tabular-nums">{formatDateTimeRange(activeBucket, activeBucket + bucketMs)}</span><span className="sr-only"> 구간 필터 해제</span>
            <X />
          </Button>
        )}

        {/* Live tail: 5s silent polling while on. 눌림은 Button의 aria-pressed 모양(SELECTED_CELL)과 점의 모양(꽉 찬 원 / 점선 원)으로 말한다. 점 색만으로는 갈리지 않았다. */}
        {/* 기간은 줄이 바뀌어도 오른쪽 끝이다. */}
        <div className="contents sm:ml-auto sm:flex sm:items-center sm:gap-3">
        {wide && rangeInFilters && <TimeRangePicker value={range} />}
        <Button variant="secondary" className="max-sm:order-3" aria-pressed={live} onClick={() => { setLive(!live); if (past) goRecent(); else update(); }} title="5초마다 자동 갱신">
          <StatusShape tone={live ? 'healthy' : 'idle'} size={8} />
          실시간
        </Button>
        </div>
      </div>

      {/* Volume histogram — stacked per-level counts over the header range */}
      {volume.error !== null && (
        <LoadErrorBanner role="status" title={volume.data ? '최신 로그 발생량을 불러오지 못했습니다' : '로그 발생량을 불러오지 못했습니다'} message={volume.data ? '이전에 불러온 정보입니다.' : undefined} retryLabel="로그 발생량 다시 불러오기" onRetry={volume.retry} retrying={volume.retrying} />
      )}
      {/* 첫 로드: 차트 자리를 미리 둔다. 장애가 있으면 플롯 위 이름표 줄(22px)까지다. 휴대폰은 접힌 한 줄이라 두지 않는다. */}
      {!volume.data && volume.error === null && !traceId && (
        <div aria-hidden="true" className={`max-sm:hidden ${server ? BESIDE_TARGETS : ''}`}>
          <ChartCard as="h2" title="로그 발생량" compactHeader><ChartSkeleton height={CHART_STRIP_HEIGHT + (props.incidents?.length ? 22 : 0)} /></ChartCard>
          {server && <LogTargets targets={server.targets} level={level} filtered={hasConditions} onPick={server.onPickTarget} />}
        </div>
      )}
      {/* 합계의 기간, 막대 간격, 축은 지금 고른 기간이 아니라 받은 자료의 것이다. */}
      {!traceId && volume.data && volume.data.buckets.length > 0 && (
        <div aria-busy={volume.stale} className={`${staleClass(volume.stale)} ${server ? BESIDE_TARGETS : ''}`}>
          <LogVolumeHistogram
            incidents={props.incidents}
            buckets={volume.data.buckets}
            window={volume.data.window}
            bucketMs={volume.data.bucketMs}
            activeBucket={activeBucket}
            onPick={volume.stale ? undefined : (from) => update({ logAt: String(from) })}
          />
          {server && <LogTargets targets={server.targets} counts={volume.data.targets} level={level} filtered={hasConditions} onPick={server.onPickTarget} />}
        </div>
      )}

      <div ref={viewRef} className="space-y-label">
      <SegmentedControl ariaLabel="로그 보기" value={frequent ? 'frequent' : 'time'} onChange={(view) => update({ logView: view === 'frequent' ? view : null })} options={[
        { value: 'time', label: '시간순' },
        // 새 조건의 개수가 올 때까지 앞 조건의 개수를 말하지 않는다.
        { value: 'frequent', label: `자주 발생한 오류·경고${patterns.data && !patterns.stale && patterns.error === null ? ` ${patterns.data.total.toLocaleString()}` : ''}` },
      ]} />

      {frequent ? (
        <FrequentLogs result={patterns} range={range} server={server} linkTo={(fingerprint) => {
          const next = new URLSearchParams(searchParams);
          next.delete('logView'); next.delete('logPage'); next.set('pattern', fingerprint);
          return { search: `?${next}` };
        }} onClear={hasConditions ? clearConditions : undefined} />
      ) : <>
      {/* 개수·불러오는 중을 늘 있는 한 줄(role=status)이 말한다. 불러오는 동안에도 보여서 개수가 온 뒤 목록이 밀리지 않는다. 줄을 상태마다 새로 끼우면 화면 낭독기가 바뀐 결과를 읽지 않았다.
          빈 결과와 실패는 아래 빈 상태·배너가 말한다. */}
      <div className="space-y-label">
        <p role="status" className={`type-caption tabular-nums text-text-faint ${loading || list.stale || total > 0 ? '' : 'sr-only'}`}>
          {loading || (list.stale && list.error === null)
            ? '로그를 불러오는 중…'
            : total > 0
              ? `${total.toLocaleString()}건 중 ${((shownPage - 1) * PAGE_SIZE + 1).toLocaleString()}~${Math.min(shownPage * PAGE_SIZE, total).toLocaleString()}`
              : ''}
        </p>

        {/* Live refresh failed — keep the rows, say they are no longer current */}
        {list.error !== null && list.data && (
          <LoadErrorBanner role="status" title="최신 로그를 불러오지 못했습니다" message="아래는 이전 조회 결과입니다." onRetry={list.retry} retrying={list.retrying} />
        )}

        {/* List */}
        {loading ? (
          <div aria-hidden="true" className="space-y-label">
            {[1, 2, 3, 4].map(i => (
              <Skeleton key={i} className="h-10 rounded-md" />
            ))}
          </div>
        ) : !list.data ? (
          <LoadErrorBanner title="로그를 불러오지 못했습니다" message={list.error} onRetry={list.retry} retrying={list.retrying} />
        ) : logs.length === 0 && !hasConditions && props.emptyState ? (
          props.emptyState
        ) : logs.length === 0 ? (
          <EmptyState icon={ScrollText}
            title={search ? `'${search}'에 맞는 로그가 없습니다` : hasConditions ? '조건에 맞는 로그가 없습니다' : '이 기간에 받은 로그가 없습니다'}
            description={hasConditions ? undefined : retention?.text ?? '기간을 바꾸거나 앱의 로그 전송 설정을 확인하세요.'}
            action={hasConditions ? { label: '필터 해제', onClick: clearConditions } : undefined} />
        ) : (
          // 개요의 최근 로그와 같은 목록 틀이다(LogLine): 행 사이 선, 글자는 본문 정렬선에서 시작한다.
          // 새 결과가 올 때까지 이전 행을 흐리게 남긴다. 뼈대로 바꾸면 화면이 짧아져 스크롤이 맨 위로 가고 쪽 버튼의 포커스가 사라졌다.
          <div aria-busy={list.stale} className={`${LOG_LIST} ${staleClass(list.stale)}`}>
            {repeatLogs(logs).map(group => (
              <LogRow
                // 새 로그는 묶음의 앞에 붙는다. 가장 오래된 로그를 key로 써야 펼친 행이 닫히지 않는다.
                key={group[group.length - 1].id}
                logs={group}
                owner={rowOwner(group[0])}
                dated={dated}
                withRequest={withRequest}
                onOpenTrace={(id) => openTrace(group[0], id)}
                onFilterAttribute={(key, value) => { setAttrFilter({ key, value }); update(); }}
              />
            ))}
            {totalPages > 1 && (
              <div className="flex items-center justify-end cell">
                {/* Live tail only ever shows the newest page, so leaving page 1 turns it off. */}
                <Pagination
                  page={page}
                  totalPages={totalPages}
                  onChange={p => { update({ logPage: p > 1 ? String(p) : null }); if (p > 1) setLive(false); }}
                  previousLabel="이전"
                  nextLabel="다음"
                />
              </div>
            )}
          </div>
        )}
      </div>
      </>}
      </div>
      {activeTrace && <TracePanel {...activeTrace} onClose={() => setActiveTrace(null)} />}
    </div>
  );
}

/** 자주 발생한 오류·경고. 시간순 목록과 같은 조건의 로그에서 숫자·ID만 다른 메시지를 하나로 센다. 누르면 그 로그만 시간순으로 본다. */
function FrequentLogs({ result, range, server, linkTo, onClear }: {
  result: ReturnType<typeof useHeldQuery<{ patterns: LogPattern[]; total: number; window: [number, number] }>>;
  range: GlobalTimeRange;
  server?: ServerTargets;
  linkTo: (fingerprint: string) => To;
  /** 걸려 있는 조건이 있을 때만. */
  onClear?: () => void;
}) {
  const { data, stale, error, retry, retrying } = result;
  const loading = error === null && (!data || (stale && data.patterns.length === 0));
  return (
    <div className="space-y-label">
      <p role="status" className={`type-caption tabular-nums text-text-faint ${loading || stale || (data && data.total > data.patterns.length) ? '' : 'sr-only'}`}>
        {/* 개수는 바로 위 버튼이 보이므로 모두 보일 때는 화면 낭독기에만 말한다. */}
        {loading || (stale && error === null) ? '자주 발생한 오류·경고를 불러오는 중…'
          : !data?.total ? '' : data.total > data.patterns.length ? `${data.total.toLocaleString()}개 중 횟수가 많은 ${data.patterns.length}개` : `${data.total.toLocaleString()}개`}
      </p>
      {error !== null && data && <LoadErrorBanner role="status" title="자주 발생한 오류·경고를 새로 불러오지 못했습니다" message="이전에 불러온 정보입니다." onRetry={retry} retrying={retrying} />}
      {loading ? <div aria-hidden="true" className="space-y-label">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-16 rounded-md" />)}</div>
        : !data ? <LoadErrorBanner title="자주 발생한 오류·경고를 불러오지 못했습니다" message={error} onRetry={retry} retrying={retrying} />
          : data.patterns.length === 0 ? (
            <EmptyState icon={ScrollText} title={onClear ? '조건에 맞는 오류·경고가 없습니다' : '이 기간에 발생한 오류·경고가 없습니다'}
              action={onClear && { label: '필터 해제', onClick: onClear }} />
          ) : (
            <div aria-busy={stale} className={staleClass(stale)}>
              <LogPatternTable range={range} span={data.window} items={data.patterns.map((pattern) => {
                const target = server && ownerOf(server.targets, pattern);
                return { pattern, to: linkTo(pattern.fingerprint), owner: server && { name: target?.name ?? pattern.serviceName, container: target ? target.kind === 'container' : Boolean(pattern.agentId) } };
              })} />
            </div>
          )}
    </div>
  );
}

export function AgentServiceLogsTab({ agentId, serviceKey, ...props }: BaseProps & { agentId: string; serviceKey: string }) {
  return <ServiceLogsPanel {...props} source={{ kind: 'agent', agentId, serviceKey }} />;
}

export function DirectServiceLogsTab({ observedServiceId, ...props }: BaseProps & { observedServiceId: string }) {
  return <ServiceLogsPanel {...props} source={{ kind: 'direct', observedServiceId }} />;
}

/** 서버의 모든 앱과 컨테이너 로그를 한 목록으로 본다. */
export function ServerLogsTab({ serverId, targets, onPickTarget, ...props }: BaseProps & ServerTargets & { serverId: string }) {
  return <ServiceLogsPanel {...props} source={{ kind: 'server', serverId }} server={{ targets, onPickTarget }} />;
}
