import { memo, useId, type ReactNode } from 'react';
// 서버 화면의 이 탭은 lazy 청크라 recharts를 여기서 더 쪼개지 않는다(ServiceRequestTrends와 같다).
// react-doctor-disable-next-line prefer-dynamic-import
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TrendingUp } from 'lucide-react';
import { SecretBox, Stat } from '../../components/common';
import { isPast } from '../../components/common/timeRange';
import {
  areaGradient, areaProps, CardTooltip, cardTooltipProps, CHART_INITIAL_DIMENSION, ChartAnnotations, ChartEmpty, ChartKeyboardReadout, ChartSkeleton, ChartTooltip, formatAxisValue, formatTimeIn, formatTimeLabel,
  gridProps, niceTicks, plotInset, plotWindow, tierLabel, tierLine, tierStyle, timeXAxisProps, useChartKeyboard, useChartTheme, useHoverOwner, yAxisProps, type TooltipPayloadItem,
} from '../../components/charts';
import { incidentBands, incidentSpans, type ChartIncident } from '../../components/charts/incidentSpans';
import type { DatabaseStatus } from '../../services/api';
import { formatDateTime, withUnit } from '../../utils/incidentFormat';
import { blockIncidents } from './databaseBlocks';
import { formatCount, formatRate, formatResponse, isHigh, workNoun } from './databaseValues';
import { lastPoint, peakRow, recentPair, summaryOf, trendRows, type DatabaseHistory, type TrendRow } from './databaseTrends';

const PLOT = 148, AXIS = 42;
const MARGIN = { top: 8, right: 4, left: 0, bottom: 0 } as const;
const INSET = plotInset(MARGIN, AXIS);
/** 띠마다 이름표를 달면 플롯을 덮는다. 오래간 셋만 단다. */
const NAMED_BANDS = 3;

interface Trend {
  key: 'queriesPerSecond' | 'responseMs' | 'connections';
  title: string; unit: string; format: (value: number) => string;
  /** 지금 보는 동안의 값 아래 줄. 없으면 지난주 같은 시간이다. */
  detail?: string;
  limit?: number;
}

/** 그 DB가 주는 것만: 초당 쿼리, 평균 응답 시간, 접속 수. */
function trendsOf(db: DatabaseStatus, history: DatabaseHistory): Trend[] {
  const { now } = db;
  const noun = workNoun(db.kind);
  const last = history.points[history.points.length - 1];
  const all: Trend[] = [
    { key: 'queriesPerSecond', title: `초당 ${noun}`, unit: '', format: formatRate },
    { key: 'responseMs', title: '평균 응답 시간', unit: 'ms', format: formatResponse },
    {
      key: 'connections', title: '접속 수', unit: '', format: formatCount, limit: now?.maxConnections ?? last?.maxConnections,
      detail: now?.connections === undefined ? undefined
        : now.waitingClients !== undefined ? `대기 중인 접속 ${formatCount(now.waitingClients)}`
          : now.activeConnections !== undefined ? `실행 중 ${formatCount(now.activeConnections)} · 유휴 ${formatCount(Math.max(0, now.connections - now.activeConnections))}` : undefined,
    },
  ];
  return all.filter(({ key }) => now?.[key] !== undefined || history.points.some((point) => point[key] !== undefined));
}

/** 설정이 꺼져 있어 비는 자리. 이유와 켜는 방법을 여기서 한 번만 말한다. */
const TURN_ON = {
  pgStatStatementsOff: { title: 'pg_stat_statements가 꺼져 있습니다', body: '초당 쿼리, 평균 응답 시간, 시간을 많이 쓴 쿼리를 보려면 postgresql.conf에 아래 설정을 넣고 PostgreSQL을 다시 시작한 뒤 연결 명령을 다시 실행하세요.', setting: "shared_preload_libraries = 'pg_stat_statements'" },
  performanceSchemaOff: { title: 'performance_schema가 꺼져 있습니다', body: '평균 응답 시간과 시간을 많이 쓴 쿼리를 보려면 DB 설정 파일의 [mysqld] 아래에 이 설정을 넣고 DB를 다시 시작하세요.', setting: 'performance_schema = ON' },
};
function TurnOn({ reason, wide }: { reason: keyof typeof TURN_ON; wide: boolean }) {
  const { title, body, setting } = TURN_ON[reason];
  return (
    <section data-layout-card className={`flex min-w-0 flex-col gap-label surface-card p-4 sm:p-5 ${wide ? 'lg:col-span-2' : ''}`}>
      <h2 className="type-section-title text-text">{title}</h2>
      <p className="max-w-prose type-body text-text-muted">{body}</p>
      <SecretBox value={setting} label="설정" toastMessage="설정을 복사했습니다" />
    </section>
  );
}

/**
 * 수치와 그래프를 한 카드에: 이름 → 지금 값 → 평소와 비교 → 축이 있는 그래프. 세 카드의 시간축과 커서가 같아, 응답 시간이 오른 때에
 * 쿼리가 늘었는지 접속이 늘었는지를 바로 견준다. 지난 시간을 보면 값은 그 시간의 평균이고 보조 줄은 최대다.
 * `incident`: 장애 화면이 이 기간의 위반 하나를 띠로 보인다. 그때는 막힌 쿼리의 띠와 최대의 이름표를 두지 않는다(이름표가 선을 덮는다).
 * memo: 기간을 누른 순간에는 값이 그대로라, 다시 그리지 않고 새 값이 올 때 한 번만 그린다.
 */
export const DatabaseTrendCards = memo(function DatabaseTrendCards({ db, history, incident }: { db: DatabaseStatus; history: DatabaseHistory; incident?: ChartIncident }) {
  const owner = useHoverOwner<string>();
  const trends = trendsOf(db, history);
  const off = db.missing.find(({ reason }) => reason in TURN_ON)?.reason as keyof typeof TURN_ON | undefined;
  if (trends.length === 0 && !off) return null;
  const cells = off ? 3 : trends.length;
  return (
    <div className={`grid grid-cols-1 gap-tile ${cells === 1 ? '' : cells === 2 ? 'lg:grid-cols-2' : 'lg:grid-cols-3'}`}>
      {trends.map((trend) => <TrendCard key={trend.key} db={db} trend={trend} history={history} incident={incident} owner={owner} />)}
      {off && <TurnOn reason={off} wide={trends.length < 2} />}
    </div>
  );
});

/** 불러오는 동안의 자리. 카드 높이가 실제와 같아 아래가 밀리지 않는다. */
export function TrendCardsSkeleton() {
  return (
    <div aria-hidden="true" className="grid grid-cols-1 gap-tile lg:grid-cols-3">
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex min-w-0 flex-col gap-heading surface-card p-4 sm:p-5">
          <Stat label={'\u00a0'} value={'\u00a0'} detail={<span className="flex min-h-4.5" />} /><ChartSkeleton height={PLOT} />
        </div>
      ))}
    </div>
  );
}

function TrendCard({ db, trend, history, incident, owner }: {
  db: DatabaseStatus; trend: Trend; history: DatabaseHistory; incident?: ChartIncident; owner: ReturnType<typeof useHoverOwner<string>>;
}) {
  const theme = useChartTheme();
  const id = useId().replace(/\W/g, '');
  const { key, title, unit, format, limit } = trend;
  const { range, window } = history;
  const past = isPast(range);
  const { rows, lastWeek, hourly } = trendRows(history, key);
  const kbd = useChartKeyboard(rows.length);
  const point = kbd.index === null ? undefined : rows[kbd.index];
  const summary = summaryOf(history.points, key);
  const now = db.now?.[key];
  const { recent, baseline } = recentPair(history, key);
  const last = lastPoint(history.points, key);

  const text = (value: number) => withUnit(format(value), unit);
  const week = baseline === undefined ? null : <span>지난주 같은 시간 {text(baseline)}</span>;
  const figure = past ? summary?.avg : now;
  const detail: ReactNode = past ? summary && `최대 ${text(summary.max)}`
    : now === undefined ? last?.[key] !== undefined && `마지막 값 ${text(last[key])} · ${formatDateTime(last.t)}`
      : trend.detail ?? (key === 'responseMs' && isHigh(recent, baseline)
        ? <span className="flex flex-wrap items-center gap-x-2"><span className="inline-flex items-center gap-1.5"><TrendingUp aria-hidden="true" />평소보다 높음</span>{week}</span> : week);

  const top = Math.max(0, ...rows.flatMap((row) => [row.v ?? 0, row.w ?? 0, row.max ?? 0]));
  // 접속이 한도에 한참 못 미치면 한도선을 그리지 않는다. 그리면 선이 바닥에 붙어 움직임이 보이지 않는다.
  const line = limit !== undefined && top >= limit / 5 ? limit : undefined;
  const peak = key === 'responseMs' && !hourly && !incident ? peakRow(rows) : undefined;
  const ended = (history.blocks ?? []).filter((block) => past || !block.active);
  const bands = incidentSpans(incident ? [incident] : blockIncidents(ended), window);
  const named = new Set([...bands].sort((a, b) => (b.x2 - b.x1) - (a.x2 - a.x1)).slice(0, NAMED_BANDS).map((band) => band.id));
  const ticks = niceTicks(Math.max(top, line ?? 0), 2);
  // 한도, 최대, 띠의 이름표가 선을 덮지 않게 위를 비운다.
  const room = Math.max(line ?? 0, peak || bands.length > 0 ? top : 0) * 1.24;
  const y: [number, number] = [0, Math.max(ticks[ticks.length - 1], room)];
  const curve = (field: 'v' | 'w' | 'max') => rows.map((row): [number, number | undefined] => [row.t, row[field]]);
  const attention = key === 'connections' && !past && db.attention.some(({ reason }) => reason === 'connections');
  const read = (row: TrendRow) => [
    `${title} ${row.v === undefined ? '값 없음' : text(row.v)}`, row.max !== undefined && `최대 ${text(row.max)}`, row.w !== undefined && `지난주 같은 시간 ${text(row.w)}`,
  ].filter(Boolean).join(', ');

  return (
    <section data-layout-card aria-label={title} className="flex min-w-0 flex-col gap-heading surface-card p-4 sm:p-5">
      <Stat label={past ? `${title} · 평균` : title} value={figure === undefined ? '-' : attention ? <span className="text-attn-text">{format(figure)}</span> : format(figure)}
        unit={figure === undefined ? undefined : key === 'connections' && limit !== undefined ? ` / ${formatCount(limit)}` : unit || undefined}
        detail={<span className="flex min-h-4.5 items-center">{detail}</span>} />
      {top === 0 && rows.length === 0 ? <ChartEmpty height={PLOT} /> : (
        <div tabIndex={0} role="group" aria-label={`${title} 추이. 좌우 방향키로 시점마다 값을 들을 수 있습니다.`} className="relative rounded-lg"
          onKeyDown={kbd.onKeyDown} onBlur={kbd.onBlur} {...owner.bind(key)}>
          <div aria-hidden="true" className="relative" {...plotWindow(window)}>
            <ResponsiveContainer width="100%" height={PLOT} minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
              <ComposedChart data={rows} syncId="database-trends" syncMethod="value" margin={MARGIN} accessibilityLayer={false}>
                <CartesianGrid {...gridProps(theme)} />
                <XAxis {...timeXAxisProps(theme, window)} minTickGap={8} />
                <YAxis {...yAxisProps(theme, AXIS)} domain={y} ticks={ticks} interval={0} tickFormatter={(value) => formatAxisValue(Number(value), unit, ticks)} />
                {incidentBands(bands)}
                {line !== undefined && <ReferenceLine y={line} stroke={theme.warnColor} />}
                <Tooltip {...cardTooltipProps(theme)} content={({ active, label, payload, coordinate }) => owner.shows(key) && (
                  <CardTooltip coordinate={coordinate}><ChartTooltip active={active} label={label} unit={unit} theme={theme} valueFormatter={format}
                    payload={(payload as TooltipPayloadItem[] | undefined)?.map((item) => ({ ...item, dash: item.dataKey === 'w' ? tierStyle('past').dash : item.dataKey === 'max' ? tierStyle(1).dash : undefined }))} /></CardTooltip>
                )} />
                {areaGradient(id)}
                <Area {...areaProps(id)} dataKey="v" />
                {lastWeek && <Line {...tierLine('past', theme)} dataKey="w" name="지난주 같은 시간" />}
                {hourly && <Line {...tierLine(1, theme)} dataKey="max" name="최대" />}
                <Line {...tierLine('lead', theme)} dataKey="v" name={hourly ? '평균' : title} />
                {peak && <ReferenceDot x={peak.t} y={peak.v} r={3} fill={tierStyle('lead').color} stroke={theme.surfaceColor} />}
                {point && <ReferenceLine x={point.t} stroke="var(--control-border)" strokeDasharray="3 3" />}
              </ComposedChart>
            </ResponsiveContainer>
            <ChartAnnotations inset={INSET} x={window} y={y} curves={[curve('v'), ...(hourly ? [curve('max')] : [])]}
              lines={line === undefined ? [] : [{ id: 'limit', y: line, text: `한도 ${formatCount(line)}`, tone: 'attn' }]}
              ends={hourly ? [{ id: 'avg', text: '평균', points: curve('v'), ...tierLabel('lead') }, { id: 'max', text: '최대', points: curve('max'), ...tierLabel(1) }]
                : peak ? [{ id: 'peak', text: `최대 ${text(peak.v)} · ${formatTimeIn(peak.t, window)}`, points: [[peak.t, peak.v]] }] : []}
              spans={bands.filter((band) => named.has(band.id))} />
          </div>
          <ChartKeyboardReadout>{point && `${formatTimeLabel(point.t)}, ${read(point)}`}</ChartKeyboardReadout>
        </div>
      )}
    </section>
  );
}
