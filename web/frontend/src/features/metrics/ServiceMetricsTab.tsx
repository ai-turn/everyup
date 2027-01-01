import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, ContainerName, EmptyState, IconButton, LoadErrorBanner, SearchInput, StatusLight, TimeRangePicker, type GlobalTimeRange } from '../../components/common';
import { AdminOnly } from '../../contexts/AuthContext';
import { Skeleton } from '../../components/skeleton';
import { SharedTimeCursor } from '../../components/charts/SharedTimeCursor';
import { metricDisplayUnit, metricValueFormatter } from '../../components/charts';
import { StatusShape } from '../../components/common/StatusShape';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../hooks/useOverlay';
import { useModalDialog } from '../../hooks/useModalDialog';
import { useRetentionNote } from '../../hooks/useRetentionNote';
import { isPast, rangeName } from '../../components/common/timeRange';
import { alertRuleNewPath, thresholdRules, type AlertTarget } from '../alerts/alertTarget';
import { api, type AlertRule, type OtelMetricName } from '../../services/api';
import { formatClock, withUnit } from '../../utils/incidentFormat';
import { MetricChart, type MetricSource } from './MetricChart';
import { useMetricQuery, useMetricWindow, type MetricWindow } from './useMetricQuery';
import {
  MAX_PINS, TARGET_NOUN, boardSummary, metricCardId, metricHealthCollection, metricIdentity, metricKind, metricTitle, orderMetrics, orderTargets,
  summaryHeadline, targetReport, type MetricBoardTarget,
} from './metricPresentation';
import { exceeds, metricStatus, type MetricJudgement } from './metricStatus';
import { useMetricBoardData, type TargetHealth } from './useMetricBoardData';
import type { MetricRead } from './useMetricRead';
import { Bell, ChartLine, CircleAlert, Search, X } from 'lucide-react';

interface CommonProps { refreshKey?: number; range: GlobalTimeRange; active?: boolean }

/** 보드의 대상. empty는 대상이 하나일 때 메트릭이 없으면 보일 안내다(앱 상세의 `메트릭 수신 대기`). */
export interface MetricTarget extends MetricBoardTarget { empty?: ReactNode }

// 기준 초과는 확인 필요(attn)다 — 서버 머리말·탭의 `▲ 확인 필요`와 같은 말이다. 장애의 붉은 글자는 쓰지 않는다.
const HEADLINE_TONE = { attn: 'text-attn-text', ok: 'text-ok-text', neutral: 'text-text' } as const;
const alertTargetOf = (source: MetricSource): AlertTarget => source.kind === 'direct'
  ? { kind: 'direct', serviceId: source.observedServiceId } : { kind: 'agent', agentId: source.agentId, serviceKey: source.serviceKey };
const matches = (item: OtelMetricName, search: string) => `${item.metricName} ${metricTitle(item)} ${item.description ?? ''}`.toLowerCase().includes(search);

/**
 * 메트릭 보드(DESIGN.md §4.2 메트릭 탐색): 대상마다 묶어 메트릭 차트를 격자로 그린다. 서버 메트릭 탭의 전체 보기와 앱·컨테이너 상세의
 * 메트릭 탭(대상 하나)이 같이 쓴다. 맨 위는 상태 한 줄, 넘었거나 넘었던 대상이 먼저다. 차트의 `상세 보기`는 보드 위 대화 상자다.
 */
export function MetricsBoard({ targets, range, refreshKey }: CommonProps & { targets: MetricTarget[] }) {
  const query = useMetricQuery();
  const window = useMetricWindow(range, refreshKey);
  const past = isPast(range);
  const retention = useRetentionNote('metrics', [Date.parse(window.from), Date.parse(window.to)]);
  const [rules, setRules] = useState<AlertRule[] | null>();
  const [rulesFailed, setRulesFailed] = useState(false);
  const [rulesAttempt, setRulesAttempt] = useState(0);
  const pendingAnchor = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    api.getAlertRules().then(rows => { if (live) { setRules(rows ?? []); setRulesFailed(false); } },
      // 이전 기준이 있으면 남기고, 새로 불러오지 못했다고 말한다.
      () => { if (live) { setRules(old => old ?? null); setRulesFailed(true); } });
    return () => { live = false; };
  }, [refreshKey, rulesAttempt]);
  const data = useMetricBoardData(targets, window, refreshKey);
  const multi = targets.length > 1;
  const search = query.search.trim().toLowerCase();
  useEffect(() => {
    if (search || !pendingAnchor.current) return;
    focusCard(document.getElementById(pendingAnchor.current));
    pendingAnchor.current = null;
  }, [search]);
  // 판정은 여기서 한 번 계산한다. 상태 한 줄·정렬·차트가 같은 값을 읽는다(이전에는 차트가 판정해 effect로 올렸다).
  const boards = Object.fromEntries(targets.map(target => {
    const current = data.health(target);
    // 지난 시간을 보는 동안에는 지금의 판정을 쓰지 않는다. 그 시간의 표본에 기준을 넘은 값이 있는지만 말한다.
    const state = past && current.health ? { ...current, health: { ...current.health, metrics: current.health.metrics.map(meta => ({ ...meta, breached: false })) } } : current;
    const metrics = state.health?.metrics ?? [];
    const alertTarget = alertTargetOf(target.source);
    const targetRules = thresholdRules(rules ?? [], alertTarget, new Set(['otel_metric']));
    const rulesOf = (meta: OtelMetricName) => meta.conflicting ? [] : targetRules.filter(rule => rule.metricName === meta.metricName);
    const reads = new Map(metrics.map(meta => [metricIdentity(meta), data.read(target, meta)]));
    // 판정은 원본 표본으로 한다(선이 초당 증가량이어도 규칙은 원본 값). 못 읽었으면 `기준 확인 불가`다.
    const statuses = new Map(metrics.map(meta => {
      const read = reads.get(metricIdentity(meta))!;
      const status = metricStatus(meta, read.data && !read.error ? read.data.points : null, rulesOf(meta), rules !== null);
      return [metricIdentity(meta), past && status.hit ? { ...status, rank: 1 as const } : status];
    }));
    const visible = metrics.filter(item => matches(item, search));
    const report = targetReport(metrics, meta => statuses.get(metricIdentity(meta))!, meta => {
      const entry = { name: metricTitle(meta), anchor: metricCardId(target.id, meta) };
      const lead = statuses.get(metricIdentity(meta))?.lead;
      if (!lead) return entry;
      const rule = rulesOf(meta).find(rule => exceeds(lead.value, rule));
      if (!rule) return entry;
      // 판정은 p95나 증가량이 아닌 원본 표본을 기준과 비교한다.
      const { unit, factor } = metricDisplayUnit(meta.unit ?? '', Math.max(Math.abs(lead.value), Math.abs(rule.threshold)));
      const format = metricValueFormatter([lead.value * factor, rule.threshold * factor]);
      // 카드의 대표 수치는 분포면 p95, 누적 값이면 초당 증가량이다. 여기 값이 무엇인지 말하지 않으면 두 숫자가 어긋나 보인다.
      const kind = meta.metricType === 'histogram' ? '평균 ' : meta.metricType === 'sum' ? '원본 값 ' : '';
      return { ...entry, value: kind + withUnit(format(lead.value * factor), unit), threshold: withUnit(format(rule.threshold * factor), unit) };
    },
      { loading: state.loading, error: state.error, listed: !!state.health, now: state.health ? Date.parse(state.health.checkedAt) : undefined }, state.health ? visible.length : undefined);
    // 기준이 있는 메트릭은 표본을 읽어야 순위(복구)를 안다. 모르는 채 그리면 차트가 놓인 뒤에 자리를 바꿨다.
    const ordering = rules === undefined || metrics.some(meta => { const read = reads.get(metricIdentity(meta))!; return !meta.breached && rulesOf(meta).length > 0 && read.pending && !read.data; });
    return [target.id, { state, alertTarget, rulesOf, reads, statuses, visible, report, ordering }];
  }));
  const live = Object.fromEntries(targets.map(t => [t.id, boards[t.id].report]));
  const summary = boardSummary(targets, live);
  const headline = past && summary.count > summary.unset && rules !== null
    ? { text: summary.recovered ? `이 기간에 기준 초과 ${summary.recovered}개` : '이 기간에 기준 초과 없음', tone: summary.recovered ? 'attn' as const : 'neutral' as const, rest: undefined }
    : summaryHeadline({ count: summary.count, breached: summary.breached.length, unset: summary.unset, unknown: summary.unknown, rulesFailed: rules === null });
  const detail = query.metric === null ? undefined : query.metricTarget ? targets.find(t => t.id === query.metricTarget) : multi ? undefined : targets[0];
  const searching = search !== '';
  const noMatch = searching && targets.every(t => live[t.id].visible === 0);
  const unsetTarget = summary.count === summary.unset && targets.find(target => boards[target.id].state.health?.metrics.some(meta => !meta.conflicting));
  const unsetMetric = unsetTarget ? boards[unsetTarget.id].state.health?.metrics.find(meta => !meta.conflicting) : undefined;
  return <SharedTimeCursor><div className="space-y-group" data-metrics-board>
    {/* 상태 한 줄의 자리. 첫 목록이 온 뒤에 줄이 생기면 차트가 밀려 내려간다. */}
    {summary.count === 0 && targets.some(target => boards[target.id].state.loading && !boards[target.id].state.health) && <Skeleton className="h-5 w-72 max-w-full" />}
    {summary.count > 0 && <p className="flex flex-wrap items-baseline gap-x-4 gap-y-intra type-body text-text-muted">
      <strong role="status" className={`inline-flex items-center gap-pair type-label ${HEADLINE_TONE[headline.tone]}`}>
        {headline.tone !== 'neutral' && <StatusShape tone={headline.tone === 'attn' ? 'warn' : 'healthy'} size={8} />}
        {headline.text}
      </strong>
      {summary.breached.map(({ anchor, name, value, threshold }) => (
        <a key={anchor} href={`#${encodeURIComponent(anchor)}`} className="link-underline wrap-anywhere text-text" onClick={event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          const card = document.getElementById(anchor);
          if (card?.getClientRects().length) focusCard(card);
          else if (searching) {
            pendingAnchor.current = anchor;
            query.update({ metricSearch: null }, true);
          }
        }}>{name}{value && <> <span className="tabular-nums">{value} <span className="text-text-muted">(기준 {threshold})</span></span></>}</a>
      ))}
      {unsetTarget && unsetMetric && <AdminOnly><Link className="link-underline" to={alertRuleNewPath(alertTargetOf(unsetTarget.source), { category: 'metric', metricName: unsetMetric.metricName })}>알림 규칙 추가</Link></AdminOnly>}
      {summary.stopped > 0 && !past && <span>수신 끊김 {summary.stopped}개</span>}
      {summary.recovered > 0 && !past && <span>{range === 'today' ? '오늘' : `${rangeName(range)} 동안`} 복구 {summary.recovered}개</span>}
      {headline.rest && <span>{headline.rest}</span>}
      {summary.incomplete && rules !== null && <span>일부 메트릭 확인 중</span>}
      {retention && <span>{retention.text}</span>}
      {rulesFailed && <span>{rules === null ? '알림 기준을 불러오지 못했습니다' : '최신 알림 기준을 불러오지 못했습니다'} <button type="button" className="cursor-pointer link-underline text-text" onClick={() => setRulesAttempt(count => count + 1)}>다시 시도</button></span>}
    </p>}
    {/* 메트릭이 적으면 검색창을 두지 않는다. 한눈에 보이는 개수다. */}
    {(summary.count > 12 || searching) && <SearchInput value={query.search} onChange={event => query.update({ metricSearch: event.target.value }, true)} onClear={() => query.update({ metricSearch: null }, true)} placeholder="메트릭 이름 또는 설명 검색" aria-label="메트릭 이름 또는 설명 검색" wrapperClassName="w-full sm:w-80" />}
    {noMatch && <EmptyState icon={Search} title={`'${query.search.trim()}'에 맞는 메트릭이 없습니다`} action={{ label: '검색어 지우기', onClick: () => query.update({ metricSearch: null }, true) }} />}
    {/* 대상 묶음 사이 32px(section): 묶음 안의 카드 간격(16px)과 갈려야 어느 대상의 차트인지 읽힌다. */}
    <div className="space-y-section">
      {orderTargets(targets, live).map(target => <ServiceMetricsPanel key={target.id} target={target} multi={multi} detail={detail?.id === target.id}
        window={window} refreshKey={refreshKey} {...boards[target.id]} />)}
    </div>
  </div></SharedTimeCursor>;
}

/** 링크로 온 카드에 포커스와 테두리를 준다. 마우스로 눌러 온 포커스에는 브라우저가 테두리를 그리지 않아 어느 카드인지 알 수 없었다. */
function focusCard(card: HTMLElement | null) {
  if (!card) return;
  card.dataset.arrived = '';
  card.addEventListener('blur', () => { delete card.dataset.arrived; }, { once: true });
  card.focus();
}

function readPins(storageKey: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, MAX_PINS) : [];
  } catch { return []; }
}

function ServiceMetricsPanel({ target, multi, detail, window, refreshKey, state, alertTarget, rulesOf, reads, statuses, visible, ordering }: {
  target: MetricTarget; multi: boolean; detail: boolean; window: MetricWindow; refreshKey?: number;
  state: TargetHealth; alertTarget: AlertTarget; rulesOf: (meta: OtelMetricName) => AlertRule[];
  reads: Map<string, MetricRead>; statuses: Map<string, MetricJudgement>; visible: OtelMetricName[];
  /** 차트의 순서를 아직 모른다. 같은 격자에 자리만 둔다. */
  ordering: boolean;
}) {
  const { source, active = true, empty } = target;
  const noun = TARGET_NOUN[target.kind];
  const { health, loading, error, retry } = state;
  const query = useMetricQuery();
  const storageKey = `everyup:metric-pins:${JSON.stringify(source)}`;
  const [pins, setPins] = useState(() => readPins(storageKey));
  const search = query.search.trim().toLowerCase();
  const items = health?.metrics ?? [];
  const shown = new Set(visible);

  const togglePin = (meta: OtelMetricName) => {
    const id = metricIdentity(meta);
    const next = pins.includes(id) ? pins.filter(pin => pin !== id) : [...pins, id].slice(0, MAX_PINS);
    setPins(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Session preferences still work without storage. */ }
  };
  const openMetric = (meta: OtelMetricName) => query.update({ metricTarget: multi ? target.id : null, metric: meta.metricName, metricType: meta.metricType, metricUnit: meta.unit || null, metricAttributes: null, metricSeries: null, metricMode: null });

  // 대상 이름(h2 링크) · 앱/컨테이너 · 정상이 아닌 수집 상태 · 마지막 수신. 앱·컨테이너 상세는 머리말이 상태를 보여 두지 않는다
  // (컨테이너 상세에만 `수집 중` 줄이 남아 머리말의 `장애`와 엇갈렸다).
  const { receivedAt, collection } = health ? metricHealthCollection(health, active) : { receivedAt: undefined, collection: undefined };
  const header = target.to ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1 type-caption text-text-muted" aria-label={`${target.name || noun} 메트릭 수집 현황`}>
    <h2 className="type-section-title text-text wrap-anywhere"><Link className="link-underline" to={target.to}>{source.kind === 'agent' ? <ContainerName name={target.name} wrap /> : target.name}</Link></h2><span>{noun}</span>
    {collection && collection.tone !== 'healthy' && !isPast(window.range) && <StatusLight {...collection} />}
    {receivedAt && <span>마지막 수신 <time dateTime={receivedAt}>{formatClock(receivedAt, true)}</time></span>}
    {loading && health && <span role="status">상태 갱신 중…</span>}
  </div> : null;

  // 대상 머리 → 차트 격자 12px(title, 구역 제목 → 내용).
  if (!health) {
    return <section className="space-y-title">{header}{loading
      ? <div aria-label="메트릭 상태 조회 중" className="metric-grid" data-sparse>{[1, 2].map(item => <div key={item}><Skeleton className="h-89 w-full rounded-card" /></div>)}</div>
      : <EmptyState icon={CircleAlert} title="메트릭 목록을 불러오지 못했습니다" description={error ?? undefined} action={{ label: '다시 시도', onClick: retry }} />}</section>;
  }
  // 메트릭을 보내지 않는 컨테이너, 검색에 맞는 메트릭이 없는 대상은 전체 보기에서 묶음을 만들지 않는다.
  if (multi && ((target.hideEmpty && items.length === 0) || (search && visible.length === 0))) return null;

  const names = orderMetrics(items, item => statuses.get(metricIdentity(item))?.rank, pins);
  const pinned = new Set(pins);
  const chart = (meta: OtelMetricName, expanded = false) => <MetricChart key={metricIdentity(meta)} source={source} meta={meta} window={window} refreshKey={refreshKey}
    id={expanded ? undefined : metricCardId(target.id, meta)}
    rules={rulesOf(meta)} expanded={expanded} onExpand={() => openMetric(meta)} read={reads.get(metricIdentity(meta))} status={statuses.get(metricIdentity(meta))!}
    // 대상 머리(h2)가 없으면(앱·컨테이너 상세) 카드 제목이 h2다. 탭 h1 아래가 h3로 건너뛰었다.
    headingAs={expanded || target.to ? 'h3' : 'h2'}
    pinned={pinned.has(metricIdentity(meta))} onPin={() => togglePin(meta)} pinDisabled={!pinned.has(metricIdentity(meta)) && pins.length >= MAX_PINS} />;


  return <section hidden={names.length > 0 && visible.length === 0} className="space-y-title" aria-label={target.to ? undefined : `${target.name || noun} 메트릭`}>
    {header}
    {error && <LoadErrorBanner title="최신 메트릭 상태를 불러오지 못했습니다" message="이전에 불러온 정보입니다." onRetry={retry} retryLabel="상태 다시 불러오기" />}
    {health.seriesLimit && <p role="status" className="type-body text-text-muted">{`Attribute 조합이 하루에 ${health.seriesLimit.toLocaleString()}개 넘게 새로 생겨, 그 뒤에 생긴 조합은 저장하지 않습니다. 요청 ID처럼 값이 매번 달라지는 Attribute를 앱에서 빼세요.`}</p>}
    {names.length === 0 ? empty ?? <EmptyState icon={ChartLine} title="아직 수집된 메트릭이 없습니다" description="OpenTelemetry SDK가 메트릭을 보내면 여기에 표시됩니다." />
      // 검색에 맞는 메트릭이 없으면 묶음을 숨긴다. 모든 대상이 비면 보드가 빈 상태를 한 번 보인다(대상마다 같은 안내가 겹쳤다).
      : visible.length === 0 ? null
        : <div className="metric-grid" data-sparse={visible.length <= 2 || undefined}>{ordering ? visible.map(meta => <div key={metricIdentity(meta)}><Skeleton className="h-89 w-full rounded-card" /></div>) : names.map(meta => <div key={metricIdentity(meta)} hidden={!shown.has(meta)} className="contents">{chart(meta)}</div>)}</div>}
    {detail && <MetricDetail metrics={names} targetName={multi ? `${target.name} · ${noun}` : undefined} alertTarget={alertTarget} chart={chart} onOpen={openMetric} />}
  </section>;
}

/**
 * 차트 하나의 상세 보기(시리즈별 통계·분포·탐색 조건). 보드 위 대화 상자라 뒤의 차트는 그대로다.
 * 주소의 metric·metricType·metricUnit(+metricTarget)으로 열려 링크로 바로 열리고, 뒤로 가기·Esc·닫기로 닫힌다.
 */
function MetricDetail({ metrics, targetName, alertTarget, chart, onOpen }: {
  metrics: OtelMetricName[]; targetName?: string; alertTarget: AlertTarget;
  chart: (meta: OtelMetricName, expanded?: boolean) => ReactNode; onOpen: (meta: OtelMetricName) => void;
}) {
  const query = useMetricQuery();
  const close = query.closeDetail;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useModalDialog(true, dialogRef);
  // 앱이 만드는 링크는 단위가 있으면 항상 넣는다. 단위가 없는 링크는 단위 없는 메트릭을 먼저 고르고,
  // 그런 메트릭이 없으면(손으로 쓴 링크) 단위를 비교하지 않는다.
  const candidates = metrics.filter(item => item.metricName === query.metric && (!query.metricType || item.metricType === query.metricType));
  const unitless = candidates.filter(item => !item.unit);
  const matches = query.metricUnit !== null ? candidates.filter(item => (item.unit ?? '') === query.metricUnit)
    : query.metricType && candidates.length > 1 && unitless.length > 0 ? unitless : candidates;
  const opened = matches.length === 1 ? matches[0] : null;
  return (
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog ref={dialogRef} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
      {...backdropDismiss(close)}
      className={`m-auto w-full max-w-6xl rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}>
      {/* 좁으면 기간·알림 추가·닫기가 제목 아래 줄로 간다(제목이 50px로 눌리지 않게). */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0 flex-1 basis-60">
          <h2 id={titleId} className="type-section-title text-text wrap-anywhere">{opened ? metricTitle(opened) : query.metric}</h2>
          {/* 원래 OTel 이름은 여기 한 곳에만 mono로 보인다(카드 제목은 표시 이름). */}
          <p className="mt-intra type-caption text-text-muted wrap-anywhere">{targetName && `${targetName} · `}<span className="font-mono">{opened?.metricName ?? query.metric}</span></p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 max-sm:w-full">
          {/* 보드와 같은 기간(주소). 바꾸면 뒤의 보드도 같은 기간으로 바뀐다. */}
          <TimeRangePicker size="sm" />
          {/* 이 메트릭과 대상을 채운 규칙 폼을 연다. 임계값은 비워 두고 사용자가 정한다. */}
          {opened && <AdminOnly><ButtonLink variant="secondary" size="sm" collapseLabel to={alertRuleNewPath(alertTarget, { category: 'metric', metricName: opened.metricName })}><Bell />알림 규칙 추가</ButtonLink></AdminOnly>}
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={close} />
        </div>
      </div>
      <div className="modal-body p-4 sm:p-6">
        {opened ? chart(opened, true) : matches.length > 1
          ? <div className="space-y-label"><p className="type-body text-text-muted">이름이 같은 메트릭이 여러 개입니다. 타입과 단위를 보고 선택하세요.</p><div className="flex flex-wrap gap-2">{matches.map(meta => <Button key={metricIdentity(meta)} variant="secondary" onClick={() => onOpen(meta)} className="h-auto min-h-11 flex-wrap gap-x-3 py-2"><span className="min-w-0 break-all">{meta.metricName}</span><span>{metricKind(meta.metricType)}</span><span>{meta.unit || '단위 없음'}</span></Button>)}</div></div>
          : <EmptyState icon={Search} title="메트릭을 찾을 수 없습니다" description="이 앱이나 컨테이너에는 선택한 메트릭이 없습니다." action={{ label: '닫기', onClick: close }} />}
      </div>
    </dialog>
  );
}

export function AgentServiceMetricsTab({ agentId, serviceKey, ...common }: CommonProps & { agentId: string; serviceKey: string }) {
  const source: MetricSource = { kind: 'agent', agentId, serviceKey };
  return <MetricsBoard {...common} targets={[{ id: JSON.stringify(source), kind: 'container', source, name: '' }]} />;
}
export function DirectServiceMetricsTab({ observedServiceId, empty, ...common }: CommonProps & { observedServiceId: string; empty?: ReactNode }) {
  return <MetricsBoard {...common} targets={[{ id: observedServiceId, kind: 'app', source: { kind: 'direct', observedServiceId }, name: '', active: common.active, empty }]} />;
}
