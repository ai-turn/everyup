import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChartLine, ChevronUp, CircleAlert, Search } from 'lucide-react';
import { ContainerName, EmptyState, IconButton, LoadErrorBanner, StatusLight, type GlobalTimeRange } from '../../components/common';
import { AdminOnly } from '../../contexts/AuthContext';
import { Skeleton } from '../../components/skeleton';
import { SharedTimeCursor } from '../../components/charts/SharedTimeCursor';
import { metricDisplayUnit } from '../../components/charts';
import type { ChartIncident } from '../../components/charts/incidentSpans';
import { StatusShape } from '../../components/common/StatusShape';
import { useHeldQuery } from '../../hooks/useHeldQuery';
import { useRetentionNote } from '../../hooks/useRetentionNote';
import { isPast, rangeName } from '../../components/common/timeRange';
import { alertRuleNewPath } from '../alerts/alertTarget';
import { nearLimit } from '../docker/containerUsage';
import { api, type AgentServiceFlat, type ObservedService, type OtelMetricName } from '../../services/api';
import { formatClock, withUnit } from '../../utils/incidentFormat';
import { BigMetric } from './BigMetric';
import { CONTAINER_CPU, CONTAINER_MEMORY, metricFormat, thresholdText } from './metricFigure';
import { MetricChart } from './MetricChart';
import { MetricNotice, MetricSearch, RulesFailed } from './MetricBoardNotes';
import { outagesOf, restartTimes } from './metricOverview';
import { useMetricPins } from './metricPins';
import { useMetricQuery, useMetricWindow, type MetricChanges, type MetricWindow } from './useMetricQuery';
import { useMetricRules } from './useMetricRules';
import { useOpenedPlace } from './useOpenedPlace';
import {
  MAX_PINS, TARGET_NOUN, matchOpened, matchesMetric, metricCardId, metricHealthCollection, metricIdentity, metricTitle, openedFirst, orderMetrics,
  MAX_UNSEARCHED, openMetricChanges, seriesLimitText, summaryHeadline, targetReport, type MetricBoardTarget,
} from './metricPresentation';
import { exceeds, judgeTarget } from './metricStatus';
import { useMetricBoardData } from './useMetricBoardData';
import type { MetricSource } from './useMetricRead';

interface CommonProps { refreshKey?: number; range: GlobalTimeRange }

/** 보드의 대상. empty는 대상이 하나일 때 메트릭이 없으면 보일 안내다(앱 상세의 `메트릭 수신 대기`). */
export interface MetricTarget extends MetricBoardTarget { empty?: ReactNode }

// 기준 초과는 확인 필요(attn)다 — 서버 머리말·탭의 `▲ 확인 필요`와 같은 말이다. 장애의 붉은 글자는 쓰지 않는다.
const HEADLINE_TONE = { attn: 'text-attn-text', ok: 'text-ok-text', neutral: 'text-text' } as const;

/**
 * 메트릭 보드(DESIGN.md §4.2 메트릭 탐색): 대상 하나의 메트릭 차트를 격자로 그린다. 앱·컨테이너 상세의 메트릭 탭과, 대상 하나로 좁힌
 * 서버 메트릭 탭, 문제가 없는 대상 하나뿐인 서버가 같이 쓴다(그 밖의 전체 보기는 MetricsOverview). 맨 위는 상태 한 줄이고, 카드를 누르면 그 카드가 격자의 전체 폭으로 커진다(BigMetric).
 */
export function MetricsBoard({ target, range, refreshKey }: CommonProps & { target: MetricTarget }) {
  const window = useMetricWindow(range, refreshKey);
  const rules = useMetricRules(refreshKey);
  const data = useMetricBoardData([target], window, refreshKey);
  const pins = useMetricPins();
  return <MetricsBoardView target={target} range={range} refreshKey={refreshKey} feed={{ window, rules, data, pins }} />;
}

/** 보드가 그리는 자료. 서버의 전체 보기는 이미 읽은 것을 그대로 넘긴다. */
export interface BoardFeed { window: MetricWindow; rules: ReturnType<typeof useMetricRules>; data: ReturnType<typeof useMetricBoardData>; pins: ReturnType<typeof useMetricPins>;
  /** 재시작과 장애. 없으면 카드를 펼칠 때 읽는다. */ marks?: TargetMarks }

export function MetricsBoardView({ target, range, refreshKey = 0, feed }: CommonProps & { target: MetricTarget; feed: BoardFeed }) {
  const { source, active = true, empty } = target;
  const noun = TARGET_NOUN[target.kind];
  const query = useMetricQuery();
  const { window, data, rules: { rules, failed: rulesFailed, retry: retryRules }, pins: { pinsOf, toggle } } = feed;
  const past = isPast(range);
  const retention = useRetentionNote('metrics', [Date.parse(window.from), Date.parse(window.to)]);
  const pins = pinsOf(source);
  const pendingAnchor = useRef<string | null>(null);
  const search = query.search.trim().toLowerCase();
  const searching = search !== '';
  useEffect(() => {
    if (search || !pendingAnchor.current) return;
    focusCard(document.getElementById(pendingAnchor.current));
    pendingAnchor.current = null;
  }, [search]);

  // 판정은 여기서 한 번 계산한다. 상태 한 줄·정렬·차트가 같은 값을 읽는다.
  const { health, loading, error, retry } = data.health(target);
  const { metrics, alertTarget, rulesOf, reads, statuses } = judgeTarget({ source, health, rules, past, read: meta => data.read(target, meta) });
  const visible = metrics.filter(item => matchesMetric(item, search));
  const shown = new Set(visible.map(metricIdentity));
  const report = targetReport(metrics, meta => statuses.get(metricIdentity(meta))!, meta => {
    const entry = { name: metricTitle(meta), anchor: metricCardId(target.id, meta) };
    const lead = statuses.get(metricIdentity(meta))?.lead;
    const rule = lead && rulesOf(meta).find(rule => exceeds(lead.value, rule));
    if (!rule) return entry;
    // 판정은 p95나 증가량이 아닌 원본 표본을 기준과 비교한다.
    const cores = meta.metricName === CONTAINER_CPU ? health?.cores : undefined;
    const display = cores ? { unit: '%', factor: 100 / cores } : metricDisplayUnit(meta.unit ?? '', Math.max(Math.abs(lead.value), Math.abs(rule.threshold)));
    const { format, figure } = metricFormat(meta, display, [lead.value * display.factor, rule.threshold * display.factor], cores);
    const value = figure(lead.value * display.factor);
    // 카드의 대표 수치는 분포면 p95, 누적 값이면 초당 증가량이다. 여기 값이 무엇인지 말하지 않으면 두 숫자가 어긋나 보인다.
    const kind = meta.metricType === 'histogram' ? '평균 ' : meta.metricType === 'sum' ? '원본 값 ' : '';
    return { ...entry, value: kind + withUnit(value.value, value.unit), threshold: thresholdText(rule, meta, display, format).text };
  }, { loading, error, listed: !!health, now: health ? Date.parse(health.checkedAt) : undefined });
  // 기준이 있는 메트릭은 표본을 읽어야 순위(복구)를 안다. 모르는 채 그리면 차트가 놓인 뒤에 자리를 바꿨다.
  const ordering = rules === undefined || metrics.some(meta => { const read = reads.get(metricIdentity(meta))!; return !meta.breached && rulesOf(meta).length > 0 && read.pending && !read.data; });

  const headline = past && report.count > report.unset && rules !== null
    ? { text: report.recovered ? `이 기간에 기준 초과 ${report.recovered}개` : '이 기간에 기준 초과 없음', tone: report.recovered ? 'attn' as const : 'neutral' as const, rest: undefined }
    : summaryHeadline({ count: report.count, breached: report.breached.length, unset: report.unset, unknown: report.unknown, rulesFailed: rules === null });
  const unsetMetric = report.count === report.unset ? metrics.find(meta => !meta.conflicting) : undefined;

  const names = orderMetrics(metrics, item => statuses.get(metricIdentity(item))?.rank, pins);
  const found = query.metric === null || !health || !names.length ? undefined : matchOpened(names, query);
  const openedMeta = found?.length === 1 ? found[0] : undefined;
  const opened = openedMeta ? metricIdentity(openedMeta) : null;
  const { root, hold } = useOpenedPlace(opened);
  const marks = useTargetMarks(target, window, Boolean(openedMeta) && !feed.marks, refreshKey);
  const { restarts, outages } = feed.marks ?? marks;
  const openMetric = (meta: OtelMetricName, extra?: MetricChanges) => { hold(metricCardId(target.id, meta)); query.open({ ...openMetricChanges(meta), ...extra }); };
  const [columns, grid] = useColumns();
  // 대상 머리(h2)가 없으면(앱·컨테이너 상세) 카드 제목이 h2다. 탭 h1 아래가 h3로 건너뛰었다.
  const headingAs = target.to ? 'h3' as const : 'h2' as const;
  const chart = (meta: OtelMetricName) => {
    const id = metricIdentity(meta);
    const cardId = metricCardId(target.id, meta);
    const status = statuses.get(id)!;
    const pinned = pins.includes(id);
    if (id !== opened) return <MetricChart id={cardId} cellKey={id} meta={meta} cores={health?.cores} rules={rulesOf(meta)} onOpen={() => openMetric(meta)} read={reads.get(id)!} status={status} headingAs={headingAs} pinned={pinned} />;
    const over = past ? status.hit !== undefined : Boolean(meta.breached);
    const samples = reads.get(id)?.data?.points ?? [];
    const memory = meta.metricName === CONTAINER_MEMORY && !past ? samples[samples.length - 1]?.value : undefined;
    return <section id={cardId} tabIndex={-1} aria-label={metricTitle(meta)} data-layout-card className="col-span-full row-span-2 flex surface-card p-4 sm:p-5">
      <BigMetric target={target} meta={meta} read={reads.get(id)} rules={rulesOf(meta)} status={status} trouble={over ? 'breach' : nearLimit(memory, target.service?.memoryLimit) ? 'limit' : undefined} cores={health?.cores}
        now={past || !health ? undefined : Date.parse(health.checkedAt)} window={window} refreshKey={refreshKey} restarts={restarts} outages={outages} opened={id} onOpen={extra => openMetric(meta, extra)} headingAs={headingAs}
        pin={{ on: pinned, full: !pinned && pins.length >= MAX_PINS, toggle: () => toggle(source, id) }}
        actions={<>
          <AdminOnly><Link className="link-underline type-body text-text-muted" to={alertRuleNewPath(alertTarget, { category: 'metric', metricName: meta.metricName })}>알림 규칙 추가</Link></AdminOnly>
          <IconButton icon={ChevronUp} label="접기" tone="quiet" size="sm" onClick={() => { hold(cardId); query.close(); }} />
        </>} />
    </section>;
  };
  const clearSearch = () => query.setSearch(null);

  // 대상 이름(h2 링크) · 앱/컨테이너 · 정상이 아닌 수집 상태 · 마지막 수신. 앱·컨테이너 상세는 머리말이 상태를 보여 두지 않는다
  // (컨테이너 상세에만 `수집 중` 줄이 남아 머리말의 `장애`와 엇갈렸다).
  const { receivedAt, collection } = health ? metricHealthCollection(health, active) : { receivedAt: undefined, collection: undefined };
  const header = target.to ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1 type-caption text-text-muted" aria-label={`${target.name || noun} 메트릭 수집 현황`}>
    <h2 className="type-section-title text-text wrap-anywhere"><Link className="link-underline" to={target.to}>{source.kind === 'agent' ? <ContainerName name={target.name} wrap /> : target.name}</Link></h2><span>{noun}</span>
    {collection && collection.tone !== 'healthy' && !past && <StatusLight {...collection} />}
    {receivedAt && <span>마지막 수신 <time dateTime={receivedAt}>{formatClock(receivedAt, true)}</time></span>}
    {loading && health && <span role="status">상태 갱신 중…</span>}
  </div> : null;

  const body = () => {
    if (!health) {
      return loading
        ? <div aria-label="메트릭 상태 조회 중" className="metric-grid" data-sparse>{[1, 2].map(item => <div key={item}><Skeleton className="h-89 w-full rounded-card" /></div>)}</div>
        : <EmptyState icon={CircleAlert} title="메트릭 목록을 불러오지 못했습니다" description={error ?? undefined} action={{ label: '다시 시도', onClick: retry }} />;
    }
    if (names.length === 0) return empty ?? <EmptyState icon={ChartLine} title="아직 수집된 메트릭이 없습니다" description="OpenTelemetry SDK가 메트릭을 보내면 여기에 표시됩니다." />;
    if (visible.length === 0) return <EmptyState icon={Search} title={`'${query.search.trim()}'에 맞는 메트릭이 없습니다`} action={{ label: '검색어 지우기', onClick: clearSearch }} />;
    // 펼친 카드는 그 줄의 맨 앞으로 온다: 앞줄에 빈칸이 남지 않고, 나머지는 순서대로 뒤를 잇는다. 검색에서 뺀 카드는 맨 뒤에 숨겨 둔다.
    const ordered = [...openedFirst(names.filter(meta => shown.has(metricIdentity(meta))), meta => metricIdentity(meta) === opened, columns), ...names.filter(meta => !shown.has(metricIdentity(meta)))];
    return <div ref={grid} className="metric-grid" data-sparse={visible.length <= 2 || undefined}>{ordering ? visible.map(meta => <div key={metricIdentity(meta)}><Skeleton className="h-89 w-full rounded-card" /></div>)
      // 카드는 어디를 눌러도 커진다. 안의 그래프를 끌면 확대다: 끈 뒤의 click은 오지 않는다(TimeZoom). 키보드는 제목 옆 버튼이다.
      : ordered.map(meta => <div key={metricIdentity(meta)} hidden={!shown.has(metricIdentity(meta))} className="contents"
        onClick={event => { if (metricIdentity(meta) !== opened && !(event.target as Element).closest('a, button')) openMetric(meta); }}>{chart(meta)}</div>)}</div>;
  };

  return <SharedTimeCursor><div ref={root} className="space-y-group" data-metrics-board>
    {found && !openedMeta && <MetricNotice found={found} onOpen={openMetric} onClose={query.close} />}
    {/* 상태 한 줄의 자리. 첫 목록이 온 뒤에 줄이 생기면 차트가 밀려 내려간다. */}
    {report.count === 0 && loading && !health && <Skeleton className="h-5 w-72 max-w-full" />}
    {report.count > 0 && <p className="flex flex-wrap items-baseline gap-x-4 gap-y-intra type-body text-text-muted">
      <strong role="status" className={`inline-flex items-center gap-pair type-label ${HEADLINE_TONE[headline.tone]}`}>
        {headline.tone !== 'neutral' && <StatusShape tone={headline.tone === 'attn' ? 'warn' : 'healthy'} size={8} />}
        {headline.text}
      </strong>
      {report.breached.map(({ anchor, name, value, threshold }) => (
        <a key={anchor} href={`#${encodeURIComponent(anchor)}`} className="link-underline wrap-anywhere text-text" onClick={event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          const card = document.getElementById(anchor);
          if (card?.getClientRects().length) focusCard(card);
          else if (searching) {
            pendingAnchor.current = anchor;
            clearSearch();
          }
        }}>{name}{value && <> <span className="tabular-nums">{value} <span className="text-text-muted">(기준 {threshold})</span></span></>}</a>
      ))}
      {unsetMetric && <AdminOnly><Link className="link-underline" to={alertRuleNewPath(alertTarget, { category: 'metric', metricName: unsetMetric.metricName })}>알림 규칙 추가</Link></AdminOnly>}
      {report.stopped > 0 && !past && <span>수신 끊김 {report.stopped}개</span>}
      {report.recovered > 0 && !past && <span>{range === 'today' ? '오늘' : `${rangeName(range)} 동안`} 복구 {report.recovered}개</span>}
      {headline.rest && <span>{headline.rest}</span>}
      {report.incomplete && rules !== null && <span>일부 메트릭 확인 중</span>}
      {retention && <span>{retention.text}</span>}
      {rulesFailed && <RulesFailed kept={rules !== null} onRetry={retryRules} />}
    </p>}
    {/* 메트릭이 적으면 검색창을 두지 않는다. 한눈에 보이는 개수다. */}
    {(report.count > MAX_UNSEARCHED || searching) && <MetricSearch />}
    {/* 대상 머리 → 차트 격자 12px(title, 구역 제목 → 내용). */}
    <section className="space-y-title" aria-label={target.to ? undefined : `${target.name || noun} 메트릭`}>
      {header}
      {error && health && <LoadErrorBanner title="최신 메트릭 상태를 불러오지 못했습니다" message="이전에 불러온 정보입니다." onRetry={retry} retryLabel="상태 다시 불러오기" />}
      {health?.seriesLimit && <p role="status" className="type-body text-text-muted">{seriesLimitText(health.seriesLimit)}</p>}
      {body()}
    </section>
  </div></SharedTimeCursor>;
}

/** 링크로 온 카드에 포커스와 테두리를 준다. 마우스로 눌러 온 포커스에는 브라우저가 테두리를 그리지 않아 어느 카드인지 알 수 없었다. */
function focusCard(card: HTMLElement | null) {
  if (!card) return;
  card.dataset.arrived = '';
  card.addEventListener('blur', () => { delete card.dataset.arrived; }, { once: true });
  card.focus();
}

/** 격자의 열 수. 화면 폭에 따라 CSS(`.metric-grid`)가 정한 것을 읽는다. */
function useColumns() {
  const [columns, setColumns] = useState(1);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const measure = () => setColumns(getComputedStyle(el).gridTemplateColumns.split(' ').length);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [columns, ref] as const;
}

interface TargetMarks { restarts: number[]; outages: ChartIncident[] }
/** 펼친 그래프에 겹쳐 그릴 컨테이너의 재시작과 장애. 카드를 펼치기 전에는 읽지 않는다. 부가 정보라 실패하면 그리지 않는다. */
function useTargetMarks({ source, service }: MetricTarget, window: MetricWindow, enabled: boolean, refreshKey: number): TargetMarks {
  const agentId = enabled && source.kind === 'agent' ? source.agentId : '';
  const load = useCallback(async () => {
    const past = isPast(window.range);
    const [events, incidents] = agentId ? await Promise.all([
      api.getAgentDeploys(agentId, { from: window.from, to: window.to, restarts: true }).then(rows => rows ?? [], () => []),
      past ? api.getAgentIncidentsIn(agentId, window).then(rows => rows ?? [], () => []) : [],
    ]) : [[], []];
    return { events, incidents, past, to: Date.parse(window.to) };
  }, [agentId, window]);
  const { data } = useHeldQuery(load, agentId, window.range, refreshKey);
  return useMemo(() => ({ restarts: restartTimes(data?.events ?? [], service?.key), outages: data ? outagesOf(service, data.past, data.incidents, data.to) : [] }), [data, service]);
}

export function AgentServiceMetricsTab({ agentId, serviceKey, serverId, service, ...common }: CommonProps & { agentId: string; serviceKey: string; serverId: string; service: AgentServiceFlat }) {
  const source: MetricSource = { kind: 'agent', agentId, serviceKey };
  return <MetricsBoard {...common} target={{ id: JSON.stringify(source), kind: 'container', source, name: '', serverId, service }} />;
}
export function DirectServiceMetricsTab({ app, empty, ...common }: CommonProps & { app: ObservedService; empty?: ReactNode }) {
  return <MetricsBoard {...common} target={{ id: app.id, kind: 'app', source: { kind: 'direct', observedServiceId: app.id }, name: '', active: app.isActive, serverId: app.serverId, signals: app.signals, empty }} />;
}
