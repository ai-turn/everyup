import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChartLine, Maximize2, Search } from 'lucide-react';
import { ContainerName, EmptyState, IconButton, LoadErrorBanner, StatusLight, Tooltip, type GlobalTimeRange } from '../../components/common';
import { StatusShape } from '../../components/common/StatusShape';
import { Skeleton } from '../../components/skeleton';
import { CHART_HEIGHT, SharedTimeCursor } from '../../components/charts';
import type { ChartIncident } from '../../components/charts/incidentSpans';
import { AdminOnly } from '../../contexts/AuthContext';
import { isPast, withRange } from '../../components/common/timeRange';
import { staleClass, useHeldQuery } from '../../hooks/useHeldQuery';
import { useRetentionNote } from '../../hooks/useRetentionNote';
import { api, type AgentEvent, type AgentIncident, type AgentServiceFlat, type AlertRule, type ContainerUsageList, type OtelMetricName } from '../../services/api';
import { formatClock, formatDuration, unitGap, withUnit } from '../../utils/incidentFormat';
import { alertRuleNewPath, thresholdRules } from '../alerts/alertTarget';
import { containerTone, deployEvent } from '../docker/containerValues';
import { containerPath } from '../docker/dockerPaths';
import { MetricChart } from './MetricChart';
import { MetricSearch, RulesFailed } from './MetricBoardNotes';
import { BigPlot, MiniPlot } from './OverviewPlots';
import { MetricDetail, MetricsBoardView } from './ServiceMetricsTab';
import { CONTAINER_CPU, CONTAINER_MEMORY } from './metricFigure';
import {
  MAX_UNSEARCHED_CELLS, arrange, columnCount, gradeOf, mainCell, metricFigure, ongoingOutage, overviewCells, sideCount, targetState, usageFigure, usageNear, usageRows,
  type Cell, type CellFigure, type Grade,
} from './metricOverview';
import { useMetricPins } from './metricPins';
import { MAX_PINS, TARGET_NOUN, matchesMetric, metricIdentity, openMetricChanges, seriesLimitText, type MetricBoardTarget } from './metricPresentation';
import { alertTargetOf, judgeTarget } from './metricStatus';
import { useMetricBoardData } from './useMetricBoardData';
import { useMetricQuery, useMetricWindow, type MetricWindow } from './useMetricQuery';
import { useMetricRules } from './useMetricRules';

const USAGE_METRICS = new Set([CONTAINER_CPU, CONTAINER_MEMORY]);
const METRIC_RULES = new Set(['otel_metric'] as const);
const MINI_HEIGHT = 56;
const SIDE_HEIGHT = 64;

interface SideData { usage: ContainerUsageList | null; restarts: AgentEvent[]; /** 지난 기간만. 못 불러왔으면 null이다. */ incidents: AgentIncident[] | null; window: MetricWindow }

/** 그릴 대상 하나. 판정과 칸이 모두 정해진 뒤에만 만든다. */
interface Item extends ReturnType<typeof judgeTarget> {
  target: MetricBoardTarget; service?: AgentServiceFlat; grade: Grade; cells: Cell[];
  usage?: ContainerUsageList['containers'][number];
  state: ReturnType<typeof targetState>; outages: ChartIncident[]; restarts: number[];
  cores: number; now?: number; failed?: () => void;
}
interface Model { ready: boolean; items: Item[]; side: SideData | null; searching: boolean; past: boolean; range: GlobalTimeRange; refreshKey: number; serverId: string; onOpen: (targetId: string, meta: Cell['meta']) => void }

/**
 * 서버 메트릭 탭의 전체 보기(DESIGN.md §4.2 메트릭 탐색). 문제가 있는 대상은 위에 큰 패널로, 나머지는 한 줄씩 그린다.
 * 대상이 하나뿐이고 문제가 없으면 하나로 좁힌 보기와 같은 카드 격자(MetricsBoardView)다.
 */
export function MetricsOverview({ serverId, targets, agentId, containers, range, refreshKey, onRetryContainers }: {
  serverId: string; targets: MetricBoardTarget[]; agentId?: string; containers: AgentServiceFlat[]; range: GlobalTimeRange; refreshKey: number; onRetryContainers?: () => void;
}) {
  const query = useMetricQuery();
  const window = useMetricWindow(range, refreshKey);
  const past = isPast(range);
  const retention = useRetentionNote('metrics', [Date.parse(window.from), Date.parse(window.to)]);
  const ruleState = useMetricRules(refreshKey);
  const { rules, failed: rulesFailed, retry: retryRules } = ruleState;
  const pinState = useMetricPins();
  const { pinsOf, toggle } = pinState;
  // 대상이 하나뿐일 때 카드 격자로 그릴지. 문제가 있는지 알기 전에는 undefined다.
  const sole = targets.length === 1 ? targets[0] : undefined;
  const [cards, setCards] = useState<boolean | undefined>(undefined);

  // 메트릭을 보낸 컨테이너 이름. 모르는 동안 undefined, 조회에 실패하면 null(전부 물어본다).
  const [sending, setSending] = useState<ReadonlySet<string> | null | undefined>(() => agentId ? undefined : null);
  useEffect(() => {
    if (!agentId) return;
    let alive = true;
    api.getMetricContainers(agentId).then(names => { if (alive) setSending(new Set(names ?? [])); }, () => { if (alive) setSending(null); });
    return () => { alive = false; };
  }, [agentId, refreshKey]);

  // 컨테이너의 CPU·메모리, 재시작, 지난 장애는 컨테이너 수와 상관없이 한 번씩만 묻는다.
  const load = useCallback(async (): Promise<SideData> => {
    if (!agentId) return { usage: null, restarts: [], incidents: [], window };
    const [usage, restarts, incidents] = await Promise.all([
      api.getContainerUsage(agentId, window.range),
      // 재시작 표시는 부가 정보다. 실패해도 차트는 그린다.
      api.getAgentDeploys(agentId, { from: window.from, to: window.to, restarts: true }).then(rows => rows ?? [], (): AgentEvent[] => []),
      isPast(window.range) ? api.getAgentIncidentsIn(agentId, window).then(rows => rows ?? [], () => null) : [],
    ]);
    return { usage, restarts, incidents, window };
  }, [agentId, window]);
  const side = useHeldQuery(load, agentId ?? '', range, refreshKey);

  const serviceOf = (target: MetricBoardTarget) => { const { source } = target; return source.kind === 'agent' ? containers.find(({ key }) => key === source.serviceKey) : undefined; };
  const ruled = (target: MetricBoardTarget) => rules ? thresholdRules(rules, alertTargetOf(target.source), METRIC_RULES) : [];
  // 메트릭 목록은 앱과, 앱이 메트릭을 보낸 컨테이너와, 사용량에 기준을 둔 컨테이너만 묻는다. 나머지는 사용량 목록으로 다 그린다.
  const listed = targets.filter(target => sole || target.kind === 'app' || sending === null || sending?.has(target.name) || serviceOf(target)?.cpuLimit
    || query.metricTarget === target.id || ruled(target).some(rule => rule.metricName?.startsWith('container.')));
  const listedIds = new Set(listed.map(({ id }) => id));
  const byId = new Map(targets.map(target => [target.id, target]));
  // 사용량의 표본은 기준을 판정하거나 카드로 그릴 때만 읽는다. 선은 사용량 목록이 이미 준다.
  const data = useMetricBoardData(listed, window, refreshKey, (id, meta) => Boolean(sole && cards) || !USAGE_METRICS.has(meta.metricName) || ruled(byId.get(id)!).some(rule => rule.metricName === meta.metricName));

  const openMetric = (targetId: string, meta: Cell['meta']) => query.update(openMetricChanges(meta, targetId));
  const search = query.search.trim().toLowerCase();
  const searching = search !== '';
  // 어느 대상이 패널이 될지 알기 전에는 그리지 않고, 기간을 바꾸는 동안에는 이전 그림을 남긴다(Body). 그린 다음에 순서를 바꾸지 않는다.
  let ready = rules !== undefined && sending !== undefined && (side.data ? !side.stale : side.error !== null);
  // 이전 기간의 그림이 남아 있다.
  let held = side.stale;
  const sideData = side.data;
  const usageByName = new Map(sideData?.usage?.containers.map(row => [row.serviceName, row]));
  let calm = true;
  const items = targets.flatMap((target): Item[] => {
    const service = serviceOf(target);
    const snap = listedIds.has(target.id) ? data.health(target) : undefined;
    if (snap && !snap.health && !snap.error) ready = false;
    const health = snap?.health ?? null;
    const judged = judgeTarget({ source: target.source, health, rules, past, read: meta => data.read(target, meta) });
    // 지난 기간에는 기준을 넘었는지가 표본에 달렸다.
    const waiting = past ? judged.metrics.map(meta => ({ meta, read: judged.reads.get(metricIdentity(meta))! })).filter(({ meta, read }) => judged.rulesOf(meta).length > 0 && read.pending && (!read.data || read.displayedWindow.range !== range)) : [];
    if (waiting.length) { ready = false; held ||= waiting.some(({ read }) => read.data); }
    const usage = usageByName.get(target.name);
    const all = overviewCells({
      metrics: judged.metrics, pins: pinsOf(target.source), usage, memoryNear: usageNear(usage?.memory, service?.memoryLimit, past),
      breached: meta => past ? judged.statuses.get(metricIdentity(meta))?.hit !== undefined : Boolean(meta.breached),
    });
    const key = service?.key;
    const at = sideData?.window;
    const outages = !service || !at ? [] : past ? (sideData.incidents ?? []).filter(incident => incident.key === key).map(incident => ({ id: incident.startedAt, name: incident.serviceName, startedAt: incident.startedAt, endedAt: incident.endedAt }))
      : containerTone(service) === 'error' ? ongoingOutage(service, Date.parse(at.to)) : [];
    const grade = gradeOf(past ? outages.length > 0 : Boolean(service) && containerTone(service!) === 'error', all);
    if (grade < 3) calm = false;
    const cells = all.filter(cell => matchesMetric(cell.meta, search));
    const failed = snap?.error && !health ? snap.retry : undefined;
    // 연결했지만 메트릭이 아직 없는 앱도 줄은 남긴다. 컨테이너는 메트릭을 보내지 않는 것이 보통이다.
    if (!cells.length && (searching || !(failed || target.kind === 'app'))) return [];
    return [{
      ...judged, target, service, usage, cells, outages, failed, grade,
      state: past ? undefined : targetState({ service, health, active: target.active ?? true, recovered: [...judged.statuses.values()].some(status => status.rank === 1) }),
      restarts: (sideData?.restarts ?? []).filter(event => event.targetKey === key && deployEvent(event).label === '재시작').map(event => Date.parse(event.time)),
      cores: sideData?.usage?.cores || health?.cores || 0, now: past || !health ? undefined : Date.parse(health.checkedAt),
    }];
  });
  const metricCount = items.reduce((sum, item) => sum + item.cells.length, 0);
  const limited = targets.flatMap(target => { const limit = listedIds.has(target.id) ? data.health(target).health?.seriesLimit : undefined; return limit ? [{ target, limit }] : []; });
  const opened = query.metric === null ? undefined : targets.find(target => target.id === query.metricTarget);
  const troubled = Math.min(2, past ? 0 : targets.filter(target => { const service = serviceOf(target); return service && containerTone(service) === 'error'; }).length);

  if (sole && ready && cards !== calm) setCards(calm);
  const incidentsFailed = sideData?.incidents === null && <span>이 기간의 장애를 불러오지 못했습니다 <button type="button" className="cursor-pointer link-underline text-text" onClick={side.retry}>다시 시도</button></span>;
  const usageFailed = side.error && <LoadErrorBanner title="컨테이너의 CPU와 메모리를 불러오지 못했습니다" onRetry={side.retry} retrying={side.retrying} />;
  // 문제가 있는지 알기 전에는 카드의 자리만 둔다.
  if (sole && (ready ? calm : cards ?? !troubled)) {
    const waiting = !ready && cards === undefined;
    return <div className="space-y-group">
      {incidentsFailed && <p role="status" className="type-body text-text-muted">{incidentsFailed}</p>}
      {usageFailed}
      <MetricsBoardView target={sole} range={range} refreshKey={refreshKey}
        feed={{ window, rules: ruleState, pins: pinState, data: waiting ? { ...data, health: target => ({ ...data.health(target), health: null, loading: true }) } : data }} />
    </div>;
  }

  return <SharedTimeCursor><div className="space-y-group" data-metrics-board>
    {(retention || rulesFailed || sideData?.incidents === null) && <p role="status" className="flex flex-wrap items-baseline gap-x-4 gap-y-intra type-body text-text-muted">
      {retention && <span>{retention.text}</span>}
      {rulesFailed && <RulesFailed kept={rules !== null} onRetry={retryRules} />}
      {incidentsFailed}
    </p>}
    {limited.map(({ target, limit }) => <p key={target.id} role="status" className="type-body text-text-muted">{target.name}: {seriesLimitText(limit)}</p>)}
    {usageFailed}
    {(metricCount > MAX_UNSEARCHED_CELLS || searching) && <MetricSearch />}
    <div className={staleClass(held)}><Body model={{ ready, items, side: sideData, searching, past, range, refreshKey, serverId, onOpen: openMetric }}
      skeleton={<OverviewSkeleton panels={troubled} rows={Math.max(1, Math.min(6, targets.length - troubled))} />}
      empty={searching ? <EmptyState icon={Search} title={`'${query.search.trim()}'에 맞는 메트릭이 없습니다`} action={{ label: '검색어 지우기', onClick: () => query.update({ metricSearch: null }, true) }} />
        : onRetryContainers ? <LoadErrorBanner inline title="컨테이너 목록을 불러오지 못했습니다" onRetry={onRetryContainers} />
          : side.error ? null : <EmptyState icon={ChartLine} headingLevel="h2" title="아직 받은 메트릭이 없습니다" description="앱이나 컨테이너가 OpenTelemetry로 메트릭을 보내면 여기에 나타납니다." />} /></div>
    {opened && <OverviewDetail target={opened} data={data} rules={rules} past={past} window={window} refreshKey={refreshKey} pins={pinsOf(opened.source)} onPin={id => toggle(opened.source, id)} onOpen={meta => openMetric(opened.id, meta)} />}
  </div></SharedTimeCursor>;
}

/** 준비되지 않은 동안에는 마지막으로 그린 화면을 그대로 둔다. 처음에는 같은 높이의 자리다. */
const Body = memo(function Body({ model, skeleton, empty }: { model: Model; skeleton: ReactNode; empty: ReactNode }) {
  if (!model.ready) return skeleton;
  if (!model.items.length) return empty;
  const { panels, rows } = model.searching ? { panels: [], rows: model.items } : arrange(model.items);
  const extras = panels.map(item => { const rest = Math.max(0, item.cells.length - 1); return rest - sideCount(rest); });
  const columns = columnCount([...rows.map(item => item.cells.length), ...extras]);
  return <div className="space-y-section" style={{ '--columns': columns, '--columns-mid': Math.min(3, columns) } as CSSProperties}>
    {panels.map(item => <TargetPanel key={item.target.id} item={item} model={model} />)}
    {rows.length > 0 && <ul className="divide-y divide-border border-b border-border">
      {rows.map(item => <TargetRow key={item.target.id} item={item} model={model} />)}
    </ul>}
  </div>;
}, (_, next) => !next.model.ready);

/** 칸의 수치와 선. 표본이 그대로면 다시 계산하지 않는다(커서를 움직이거나 다른 대상의 값이 와도). */
function useFigure(item: Item, cell: Cell, { side, past }: Model): { figure: CellFigure | null; pending: boolean; error: string | null } {
  const { usage, service, cores, now, rulesOf } = item;
  const read = cell.usage ? undefined : item.reads.get(cell.id);
  const meta = cell.usage ? undefined : item.metrics.find(metric => metricIdentity(metric) === cell.id);
  const status = item.statuses.get(cell.id);
  const rules = rulesOf(cell.meta);
  const line = cell.usage && usage?.[cell.usage];
  const key = JSON.stringify([cell, cores, past, rules, status?.rank, status?.lead?.id, status?.hit?.id, service?.memoryLimit, meta && now !== undefined && meta.lastReceivedAt, read?.displayedWindow]);
  const figure = useMemo(() => {
    if (cell.usage) {
      const list = side?.usage;
      return !line || !list ? null : usageFigure({
        kind: cell.usage, line, from: list.from ?? Date.parse(side.window.from), step: (list.stepSeconds ?? 60) * 1000, window: [Date.parse(side.window.from), Date.parse(side.window.to)],
        past, cores, memoryTotal: list.memoryTotal, memoryLimit: service?.memoryLimit, rules, status, trouble: cell.trouble,
      });
    }
    return meta && read && status ? metricFigure({ meta, read, rules, status, trouble: cell.trouble, now: past ? undefined : now, cores }) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key가 나머지 값을 모두 담는다.
  }, [key, line, side, read?.data]);
  return { figure, pending: !figure && Boolean(read?.pending), error: read?.error ?? null };
}

const valueName = (figure: CellFigure | null) => !figure ? '' : [figure.kind, figure.basis, figure.value === '-' ? '값 없음' : withUnit(figure.value, figure.unit), figure.note].filter(Boolean).join(', ');

function Title({ title, figure, as: Tag = 'span' }: { title: string; figure: CellFigure | null; as?: 'span' | 'h3' }) {
  return <Tag data-overflow className="block min-w-0 truncate type-card-title text-text-muted">{title}{figure?.kind && <span className="ml-1.5 type-caption text-text-faint">{figure.kind}</span>}</Tag>;
}

function Value({ figure, size }: { figure: CellFigure | null; size: 'kpi' | 'stat' }) {
  return <span className="whitespace-nowrap">
    <span className={`${size === 'kpi' ? 'type-kpi' : 'type-stat'} ${figure?.attn ? 'text-attn-text' : 'text-text'}`}>{figure?.value ?? '-'}</span>
    {figure?.unit && <span className={`${unitGap(figure.unit)} type-caption text-text-faint`}>{figure.unit}</span>}
    {figure?.basis && <span className="ml-1.5 type-caption text-text-muted">{figure.basis}</span>}
  </span>;
}

const CELL_BUTTON = '-mx-2 min-w-0 cursor-pointer rounded-lg px-2 text-left transition-colors hover:bg-hover-fill active:bg-press-fill';
type CellProps = { item: Item; cell: Cell; model: Model };
const openLabel = ({ item, cell }: CellProps, figure: CellFigure | null, error: string | null) =>
  `${item.target.name} ${cell.title} 상세 보기${error ? ', 불러오지 못했습니다' : figure ? `, ${valueName(figure)}` : ''}`;
const NO_RESTARTS: number[] = [];
const NO_OUTAGES: ChartIncident[] = [];

/** 줄의 칸 하나: 이름, 값, 작은 그래프. 칸 전체가 상세 보기를 여는 버튼이다. */
function CellButton(props: CellProps) {
  const { item, cell, model } = props;
  const { figure, pending, error } = useFigure(item, cell, model);
  // 넘은 값과 끊긴 수신은 까닭을 값 아래 줄에 적는다. 나머지 설명은 상세 보기에 있다.
  const note = figure?.attn || figure?.stopped ? figure.note : undefined;
  return <Tooltip content={cell.title} overflow><button type="button" aria-label={openLabel(props, figure, error)} onClick={() => model.onOpen(item.target.id, cell.meta)} className={`flex flex-col py-2 ${CELL_BUTTON}`}>
    <Title title={cell.title} figure={figure} />
    <Value figure={figure} size="stat" />
    {note && <span className={`block type-caption-stack ${figure?.attn ? 'text-attn-text' : 'text-text-muted'}`}>{note}</span>}
    <span className={`mt-auto block w-full ${note ? 'pt-5' : ''}`}><CellPlot figure={figure} pending={pending} error={error} item={item} height={MINI_HEIGHT} /></span>
  </button></Tooltip>;
}

function CellPlot({ figure, pending, error, item, height }: { figure: CellFigure | null; pending: boolean; error: string | null; item: Item; height: number }) {
  if (pending) return <Skeleton className="w-full" height={`${height}px`} />;
  if (error || !figure?.rows.length) return <span className="flex items-center border-y border-border type-caption text-text-faint" style={{ height }}>{error ? '불러오지 못했습니다' : '이 기간에 받은 값이 없습니다'}</span>;
  const troubled = item.grade < 3;
  return <MiniPlot figure={figure} height={height} restarts={troubled ? item.restarts : NO_RESTARTS} outages={troubled ? item.outages : NO_OUTAGES} />;
}

const CELL_GRID = 'grid grid-cols-2 gap-x-6 gap-y-1 @2xl:grid-cols-[repeat(var(--columns-mid),minmax(0,1fr))] @5xl:grid-cols-[repeat(var(--columns),minmax(0,1fr))]';

const TargetName = ({ target }: { target: MetricBoardTarget }) =>
  <Link className="link-underline" to={target.to!}>{target.kind === 'container' ? <ContainerName name={target.name} wrap /> : target.name}</Link>;

/** 대상 하나가 한 줄이다: 왼쪽에 이름과 상태, 오른쪽에 칸. */
function TargetRow({ item, model }: { item: Item; model: Model }) {
  const { target, state, cells, outages, failed } = item;
  return <li className="grid gap-x-6 gap-y-2 py-3 @5xl:grid-cols-[10.5rem_minmax(0,1fr)]">
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-intra pt-2 @5xl:block">
      <h2 className="type-label text-text wrap-anywhere"><TargetName target={target} /></h2>
      {state && <p className="flex flex-wrap items-center gap-x-2 type-caption text-text-muted @5xl:mt-intra">
        <StatusLight tone={state.tone} label={state.label} mark={state.mark} />{state.lastAt && <time dateTime={state.lastAt}>{formatClock(state.lastAt)}</time>}
      </p>}
      {model.past && outages.length > 0 && <p className="type-caption text-crit-text @5xl:mt-intra">이 기간에 장애 {outages.length}건</p>}
    </div>
    <div className="min-w-0">
      {failed && <p className="py-2 type-body text-text-muted">메트릭 목록을 불러오지 못했습니다 <button type="button" className="cursor-pointer link-underline text-text" onClick={failed}>다시 시도</button></p>}
      {!failed && !cells.length && <p className="py-2 type-body text-text-muted">아직 받은 메트릭이 없습니다</p>}
      <div className={CELL_GRID}>{cells.map(cell => <CellButton key={cell.id} item={item} cell={cell} model={model} />)}</div>
    </div>
  </li>;
}

/** 문제가 있는 대상: 가장 볼 것 하나를 크게, 나머지를 옆에(넷까지), 더 많으면 아래 칸에도. */
function TargetPanel({ item, model }: { item: Item; model: Model }) {
  const { target, service, cells, grade, outages, restarts, alertTarget } = item;
  const main = mainCell(cells);
  const rest = cells.filter(cell => cell !== main);
  const beside = sideCount(rest.length);
  const logs = service ? withRange(`${containerPath(model.serverId, service.key)}?tab=logs`, model.range) : undefined;
  const restartCount = restarts.length > 0 && `재시작 ${restarts.length}회`;
  return <section data-target-panel aria-label={`${target.name} 메트릭`} className="surface-card p-4 sm:p-5">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="inline-flex min-w-0 items-center gap-inline">
        <StatusShape tone={grade === 0 ? 'error' : 'warn'} label={grade === 0 ? undefined : '확인 필요'} />
        <h2 className="min-w-0 type-section-title text-text wrap-anywhere"><TargetName target={target} /></h2>
      </span>
      {grade === 0 && <span className="type-label text-crit-text">{model.past ? `이 기간에 장애 ${outages.length}건` : service?.outageSec ? `장애 ${formatDuration(service.outageSec)}째` : '장애'}</span>}
      {restartCount && <span className="type-body text-text-muted">{restartCount}</span>}
      <span className="flex flex-wrap gap-x-4 gap-y-1 type-body text-text-muted sm:ml-auto">
        {logs && <Link className="link-underline" to={logs}>로그 보기</Link>}
        {main && <AdminOnly><Link className="link-underline" to={alertRuleNewPath(alertTarget, { category: 'metric', metricName: main.meta.metricName })}>알림 규칙 추가</Link></AdminOnly>}
      </span>
    </div>
    {main && <div className="mt-4 grid gap-x-10 gap-y-6 @5xl:grid-cols-[minmax(0,1fr)_21rem]">
      <MainMetric item={item} cell={main} model={model} />
      {rest.length > 0 && <div className="flex min-w-0 flex-col divide-y divide-border">{rest.slice(0, beside).map(cell => <SideCell key={cell.id} item={item} cell={cell} model={model} />)}</div>}
    </div>}
    {rest.length > beside && <div className={`mt-4 border-t border-border pt-3 ${CELL_GRID}`}>{rest.slice(beside).map(cell => <CellButton key={cell.id} item={item} cell={cell} model={model} />)}</div>}
  </section>;
}

function MainMetric({ item, cell, model }: CellProps) {
  const { figure, pending, error } = useFigure(item, cell, model);
  const fine = useFineUsage(item, cell, model, figure);
  const shown = fine ?? figure;
  return <div className="flex min-w-0 flex-col gap-inline @5xl:pb-3">
    <div><div className="flex items-center gap-2"><Title as="h3" title={cell.title} figure={figure} />
      <IconButton icon={Maximize2} label={`${item.target.name} ${cell.title} 상세 보기`} tone="quiet" size="sm" onClick={() => model.onOpen(item.target.id, cell.meta)} /></div>
    <p className="flex flex-wrap items-baseline gap-x-3"><Value figure={figure} size="kpi" />{figure?.note && <span className={`type-body ${figure.attn ? 'text-attn-text' : 'text-text-muted'}`}>{figure.note}</span>}</p></div>
    {pending ? <div className="flex-1" style={{ minHeight: CHART_HEIGHT }}><Skeleton className="w-full" height="100%" /></div>
      : error || !shown?.rows.length ? <p className="flex flex-1 items-center justify-center surface-sunken type-body text-text-muted" style={{ minHeight: CHART_HEIGHT }}>{error ? '메트릭을 불러오지 못했습니다' : '이 기간에 받은 값이 없습니다'}</p>
        : <BigPlot title={`${item.target.name} ${cell.title}`} figure={shown} restarts={item.restarts} outages={item.outages} />}
  </div>;
}

/** 큰 그래프의 컨테이너 사용량만 표본을 한 번 더 읽는다. 목록의 선은 90칸이라 재시작 직전의 모양이 뭉개진다. 오기 전에는 목록의 선이다. */
function useFineUsage({ service, cores }: Item, cell: Cell, { range, refreshKey, side }: Model, figure: CellFigure | null): CellFigure | null {
  const { agentId = '', key = '' } = service ?? {};
  const wanted = Boolean(cell.usage && service);
  const load = useCallback(async () => ({ usage: wanted ? await api.getAgentServiceUsage(agentId, key, range) : null, range }), [wanted, agentId, key, range]);
  const { data } = useHeldQuery(load, `${agentId}/${key}`, range, refreshKey);
  return useMemo(() => {
    const samples = cell.usage && data?.usage?.[cell.usage];
    if (!figure || !data || !samples?.length || data.range !== side?.window.range) return null;
    const rows = usageRows(samples, cell.usage === 'cpu' && cores > 0 ? 100 / cores : 1, (data.usage?.stepSeconds ?? 0) * 1000);
    return { ...figure, rows, peak: Math.max(figure.peak, ...rows.map(row => row.v ?? 0)) };
  }, [cell.usage, cores, data, figure, side]);
}

/** 패널 오른쪽의 메트릭: 값은 크게, 그래프는 작게. */
function SideCell(props: CellProps) {
  const { item, cell, model } = props;
  const { figure, pending, error } = useFigure(item, cell, model);
  return <div className="flex flex-1 items-stretch py-1.5">
    <Tooltip content={[cell.title, figure?.note].filter(Boolean).join(' · ')} overflow><button type="button" aria-label={openLabel(props, figure, error)} onClick={() => model.onOpen(item.target.id, cell.meta)} className={`grid flex-1 grid-cols-[8.5rem_minmax(0,1fr)] items-end gap-4 py-1.5 ${CELL_BUTTON}`}>
      <span className="min-w-0"><Title title={cell.title} figure={figure} /><span className="block"><Value figure={figure} size="kpi" /></span>
        {figure?.note && <span className={`block truncate type-caption-stack ${figure.attn ? 'text-attn-text' : 'text-text-faint'}`} data-overflow>{figure.note}</span>}</span>
      <span className="block pt-5"><CellPlot figure={figure} pending={pending} error={error} item={item} height={SIDE_HEIGHT} /></span>
    </button></Tooltip>
  </div>;
}

function OverviewSkeleton({ panels, rows }: { panels: number; rows: number }) {
  return <div role="status" aria-label="메트릭 조회 중" className="space-y-section">
    {Array.from({ length: panels }, (_, i) => <Skeleton key={i} className="h-160 w-full rounded-card @5xl:h-96" />)}
    <div className="divide-y divide-border border-b border-border">{Array.from({ length: rows }, (_, i) => <div key={i} className="py-5"><Skeleton className="h-27 w-full" /></div>)}</div>
  </div>;
}

/** 상세 보기. 사용량 칸은 누른 뒤에 그 대상의 메트릭 목록을 읽는다. */
function OverviewDetail({ target, data, rules, past, window, refreshKey, pins, onPin, onOpen }: {
  target: MetricBoardTarget; data: ReturnType<typeof useMetricBoardData>; rules: AlertRule[] | null | undefined; past: boolean; window: MetricWindow; refreshKey: number;
  pins: string[]; onPin: (id: string) => void; onOpen: (meta: OtelMetricName) => void;
}) {
  const { health, error } = data.health(target);
  const { metrics, alertTarget, rulesOf, statuses } = judgeTarget({ source: target.source, health, rules, past, read: meta => data.read(target, meta) });
  return <MetricDetail metrics={metrics} loading={!health && !error} targetName={`${target.name} · ${TARGET_NOUN[target.kind]}`} alertTarget={alertTarget} onOpen={onOpen}
    chart={meta => { const id = metricIdentity(meta); return <MetricChart key={id} source={target.source} meta={meta} window={window} refreshKey={refreshKey} rules={rulesOf(meta)} expanded status={statuses.get(id)!} cores={health?.cores}
      pinned={pins.includes(id)} onPin={() => onPin(id)} pinDisabled={!pins.includes(id) && pins.length >= MAX_PINS} />; }} />;
}
