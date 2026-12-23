import { incidentBands, incidentSpans } from '../../../components/charts/incidentSpans';
import { thresholdStroke } from '../../../components/charts/chartMarks';
import { useId, useState, type ReactNode } from 'react';
// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TimelineIncident } from '../../../services/api';
import {
  CHART_HEIGHT, CHART_INITIAL_DIMENSION, CHART_MARGIN, ChartAnnotations, ChartCard, ChartEmpty, ChartSkeleton,
  OPERATOR_LABEL, SeriesSwatch, formatAxisValue, formatTimeLabel, formatTimeTick, gapNote, gridProps, HeroGlow, tierLabel, tierLine, tierStyle,
  niceTicks, plotInset, ruleLabels, thresholdLines, timeXAxisProps, tooltipCursor, useChartTheme, yAxisProps,
} from '../../../components/charts';
import { Button, Stat } from '../../../components/common';
import { Tooltip as HintTooltip } from '../../../components/common/Tooltip';
import { formatDateTime, formatDateTimeRange, formatDuration, withUnit } from '../../../utils/incidentFormat';
import { responsePoints, responseSummary, type ResponsePoint, type ResponseSlot } from '../responseSlots';

/** A failed check outside any incident — the incident list already covers the rest. */
export interface ResponseFailure {
  at: number;
  message: string;
}

// One row of the "failures in this window" list, and the chart mark it highlights.
interface FailureEvent {
  key: string;
  kind: 'outage' | 'failure';
  from: number;
  to: number;
  active: boolean;
  checks: number;
  message: string;
}

interface ResponseTimeCardProps {
  slots: ResponseSlot[];
  /** 기간 전체의 성공한 체크(원시 값) p95. 서버가 성공 20회 미만이면 주지 않는다(null). 버킷 평균에서 추정하지 않는다. */
  p95?: number | null;
  caption: string;
  window: [number, number];
  bucketMs: number;
  incidents?: TimelineIncident[];
  failures?: ResponseFailure[];
  thresholds?: { id: string; operator: string; threshold: number; severity?: string }[];
  loading?: boolean;
  unavailable?: boolean;
  notice?: ReactNode;
  controls?: ReactNode;
  /** 카드 제목의 단계. 상세 패널처럼 h2 아래에 놓이면 h3를 넘긴다. 안쪽 제목은 한 단계 아래다. */
  headingLevel?: 'h2' | 'h3';
}

const number = (value: number) => Math.round(value).toLocaleString();
const MARGIN = { ...CHART_MARGIN, top: 12, right: 12 };
const INSET = plotInset(MARGIN);
// 평균이 주인공, p95는 1단 중립색 `6 3` 파선이다(DESIGN.md §4.2 지연 백분위).
const HERO = tierStyle('hero');
const P95 = tierStyle(1, '6 3');

function responseAxis(values: number[]) {
  if (!values.length) return { domain: [0, 100] as [number, number], ticks: [0, 25, 50, 75, 100], interval: 0 };
  const min = Math.min(...values);
  const max = Math.max(...values);
  // A minimum visible span avoids exaggerating a few milliseconds of jitter.
  const span = Math.max(max - min, max * 0.4, 100);
  const rough = niceTicks(span * 1.3);
  const step = rough[1] - rough[0];
  const low = Math.max(0, Math.floor((min - span * 0.15) / step) * step);
  const high = Math.max(low + step * 2, Math.ceil((max + span * 0.15) / step) * step);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) => low + index * step);
  return { domain: [low, high] as [number, number], ticks, interval: 0 };
}

function ResponseTooltip({ point, messages, outage }: { point?: ResponsePoint; messages: string[]; outage: boolean }) {
  if (!point) return null;
  return (
    <div data-response-tooltip role="status" className="max-w-64 rounded-lg surface-float px-3.5 py-3 type-control">
      <p className="mb-2 type-caption tabular-nums text-text-muted">{formatTimeLabel(point.t)} ~ {formatTimeTick(point.end)}</p>
      {point.missing ? <p className="text-text">수집 데이터 없음</p> : (
        <>
          <div className="flex items-center justify-between gap-8">
            <span className="inline-flex items-center gap-2 text-text-muted"><SeriesSwatch color={HERO.color} indicator="line" />평균 응답</span>
            <span className="font-medium tabular-nums text-text">{point.latencyMs === null ? '응답 없음' : withUnit(number(point.latencyMs), 'ms')}</span>
          </div>
          {point.p95Ms !== null && (
            <div className="mt-1 flex items-center justify-between gap-8">
              <span className="inline-flex items-center gap-2 text-text-muted"><SeriesSwatch color={P95.color} dash={P95.dash} />p95</span>
              <span className="font-medium tabular-nums text-text">{withUnit(number(point.p95Ms), 'ms')}</span>
            </div>
          )}
          {/* 장애 구간 안의 실패만 장애 빨강이다. 장애로 이어지지 않은 실패한 체크는 이력 표와 같은 주의 색이다. */}
          <p className={`mt-2 type-caption ${!point.failedChecks ? 'text-text-muted' : outage ? 'text-crit-text' : 'text-attn-text'}`}>
            체크 {number(point.totalChecks)}회 중 실패 {number(point.failedChecks)}회
          </p>
          {messages.map((message) => <p key={message} className="mt-1 break-words type-caption-stack text-text">{message}</p>)}
        </>
      )}
    </div>
  );
}

export function ResponseTimeCard({ slots, p95 = null, caption, window, bucketMs, incidents = [], failures = [], thresholds = [], loading = false, unavailable = false, notice, controls, headingLevel = 'h2' }: ResponseTimeCardProps) {
  const theme = useChartTheme();
  const id = useId();
  const [focused, setFocused] = useState<string | null>(null);
  const [showEvents, setShowEvents] = useState(false);
  const domain: [number, number] = [Math.floor(window[0] / bucketMs) * bucketMs, window[1]];
  const points = responsePoints(slots, domain, bucketMs);
  const averageCurve = points.map((point): [number, number | null] => [point.t, point.latencyMs]);
  const p95Curve = points.map((point): [number, number | null] => [point.t, point.p95Ms]);
  // p95 선은 버킷에 성공한 체크가 20회 이상일 때만 서버가 준다(24시간의 20분 버킷). 1·6시간 버킷의 4~10회에서는 사실상 최대값이라 그리지 않는다.
  const hasP95Line = slots.some((slot) => slot.p95Ms !== null);
  const values = slots.flatMap((slot) => [slot.latencyMs, slot.p95Ms].filter((value): value is number => value !== null));
  const axis = responseAxis(values);
  const averageStroke = thresholdStroke(`${id}-average`, averageCurve.flatMap(([, value]) => value ?? []), thresholds, HERO.color);
  const p95Stroke = thresholdStroke(`${id}-p95`, p95Curve.flatMap(([, value]) => value ?? []), thresholds, P95.color);
  const visibleThresholds = thresholds.filter((rule) => rule.threshold >= axis.domain[0] && rule.threshold <= axis.domain[1]);
  const outsideThresholds = thresholds.filter((rule) => !visibleThresholds.includes(rule));
  const { total, failed, average } = responseSummary(slots);
  const overlapping = (from: number, to: number) => points.filter((point) => !point.missing && point.t <= to && point.end > from);
  const incidentLabels = incidentSpans(incidents.map((incident) => ({
    id: `outage-${incident.startedAt}`, name: incident.targetName,
    startedAt: incident.startedAt, endedAt: incident.endedAt,
  })), domain);
  const incidentsByKey = new Map(incidents.map((incident) => [`outage-${incident.startedAt}`, incident]));
  const outages: FailureEvent[] = incidentLabels.map(({ id, x1, x2 }) => {
    const incident = incidentsByKey.get(id);
    return { key: id, kind: 'outage', from: x1, to: x2, active: incident?.active ?? false, message: incident?.message ?? '',
      checks: overlapping(x1, x2).reduce((sum, point) => sum + point.failedChecks, 0) };
  });
  // A bucket that touches an outage belongs to it, even when the outage starts mid-bucket.
  const inOutage = (point: ResponsePoint) => outages.some((outage) => point.t <= outage.to && point.end > outage.from);
  const bucketOf = (t: number) => Math.floor(t / bucketMs) * bucketMs;
  const failureBuckets = points.filter((point) => point.failedChecks > 0 && !inOutage(point));
  const isolated: FailureEvent[] = failures.filter((failure) => failure.at >= domain[0] && failure.at <= domain[1]).map((failure) => ({
    key: `failure-${bucketOf(failure.at)}`, kind: 'failure', from: failure.at, to: failure.at, active: false, checks: 1, message: failure.message,
  }));
  // Isolated failures in one bucket share its chart mark, so the list groups them the same way.
  const grouped = [...isolated.reduce((map, event) => {
    const prev = map.get(event.key);
    map.set(event.key, prev ? { ...prev, from: Math.min(prev.from, event.from), to: Math.max(prev.to, event.to), checks: prev.checks + 1,
      message: prev.message.includes(event.message) ? prev.message : `${prev.message}, ${event.message}` } : event);
    return map;
  }, new Map<string, FailureEvent>()).values()];
  const events = [...outages, ...grouped].sort((a, b) => b.from - a.from);
  // 목록은 체크가 아니라 사건을 센다: 장애 구간은 건, 장애 밖의 실패는 체크 횟수다. 머리의 `실패 13회`는 장애 안의 실패까지 센 체크 수라
  // `이 기간의 실패 1건`이라 부르면 같은 이름에 다른 수였다.
  const isolatedChecks = grouped.reduce((sum, event) => sum + event.checks, 0);
  const eventsName = [outages.length ? `장애 ${number(outages.length)}건` : '', isolatedChecks ? `장애 밖 실패 ${number(isolatedChecks)}회` : ''].filter(Boolean).join(' · ');
  const messagesAt = (point: ResponsePoint) => [...new Set(events
    .filter((event) => point.t <= event.to && point.end > event.from && event.message).map((event) => event.message))];
  // 겹친 표시의 이름표(범례 대신): 장애 띠 위쪽 안에 `장애 22:18~`, 실패한 체크 파선 묶음 위에 `실패 3회`, 가장 넓은 수집 공백에 시각.
  const clusters = failureBuckets.reduce<ResponsePoint[][]>((groups, point) => {
    const last = groups[groups.length - 1];
    if (last && point.t - last[last.length - 1].t <= 3 * bucketMs) last.push(point); else groups.push([point]);
    return groups;
  }, []);
  const missingRuns = points.reduce<[number, number][]>((runs, point, index) => {
    if (!point.missing) return runs;
    const last = runs[runs.length - 1];
    if (last && points[index - 1]?.missing) last[1] = point.end; else runs.push([point.t, point.end]);
    return runs;
  }, []);
  const gap = gapNote(missingRuns, domain);
  const spans = [
    ...incidentLabels,
    ...clusters.map((group) => ({ id: `failure-${group[0].t}`, tone: 'attn' as const,
      x1: (group[0].t + group[group.length - 1].end) / 2, text: `실패 ${number(group.reduce((sum, point) => sum + point.failedChecks, 0))}회` })),
    ...(gap ? [gap] : []),
  ];
  const timezone = new Intl.DateTimeFormat('ko-KR', { timeZoneName: 'short' }).formatToParts(window[1]).find((part) => part.type === 'timeZoneName')?.value;
  const at = (t: number) => new Date(t).toDateString() === new Date(window[1]).toDateString() ? formatTimeTick(t) : formatDateTime(t);

  return (
    <ChartCard as={headingLevel} title="체크 응답 시간" unit={caption} right={controls}>
      {/* 조회 실패 안내 → 차트 16px */}
      <div className="space-y-heading">
      {notice}
      <div>
      {unavailable ? null : loading ? <ChartSkeleton /> : total === 0 ? <ChartEmpty /> : (
        <>
          {/* 실패 왼쪽, 지연 오른쪽(RED: 오류 → 지연). 장애가 있으면 실패 수가 큰 수치로 맨 앞이고, 없으면 평균 · p95 아래에 체크 수가 붙는다. */}
          <dl data-response-average className="mb-5 flex flex-wrap items-start gap-x-6 gap-y-label">
              {outages.length > 0 && <Stat list label={`체크 ${number(total)}회 중 실패`} value={<span data-response-failed className={failed ? 'text-crit-text' : ''}>{number(failed)}</span>} unit="회" />}
              <Stat list label="성공한 응답 평균" value={average === null ? '-' : number(average)} unit={average === null ? undefined : 'ms'}
                detail={outages.length === 0 && <span data-response-counts>체크 <span className="tabular-nums text-text">{number(total)}회</span> 중 <span className={failed ? 'font-medium text-attn-text' : ''}>실패 {number(failed)}회</span></span>} />
              {p95 !== null && <Stat list label="p95" value={number(p95)} unit="ms" />}
          </dl>
          <figure aria-labelledby={`${id}-description`} className="relative" data-plot>
            <figcaption id={`${id}-description`} className="sr-only">체크 응답 시간 추이. 좌우 방향키로 시간대를 이동합니다. {caption}. 체크 {total}회 중 실패 {failed}회.{p95 !== null && ` p95 ${withUnit(number(p95), 'ms')}.`}</figcaption>
            <ResponsiveContainer width="100%" height={CHART_HEIGHT} minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
              <ComposedChart data={points} margin={MARGIN} accessibilityLayer aria-label="체크 응답 시간 추이. 좌우 방향키로 시간대 이동">
                <CartesianGrid {...gridProps(theme)} />
                <XAxis {...timeXAxisProps(theme, domain)} minTickGap={40} interval="preserveStartEnd" />
                <YAxis {...yAxisProps(theme)} {...axis} allowDataOverflow tickFormatter={(value) => formatAxisValue(value, 'ms')} />
                {incidentBands(incidentLabels, focused)}
                {thresholdLines(visibleThresholds)}
                {averageStroke.gradient}
                {p95Stroke.gradient}
                <Tooltip filterNull={false} cursor={tooltipCursor(theme)} isAnimationActive={false} wrapperStyle={{ zIndex: 1 }}
                  content={({ active, label }) => {
                    const point = active ? points.find((candidate) => candidate.t === Number(label)) : undefined;
                    return point ? <ResponseTooltip point={point} messages={messagesAt(point)} outage={inOutage(point)} /> : null;
                  }} />
                {hasP95Line && <Line {...tierLine(1, theme, P95.dash)} stroke={p95Stroke.color} dataKey="p95Ms" name="p95" />}
                {/* 번짐은 선이 상태색으로 바뀐 구간이 없을 때만이다(§4.2). */}
                {averageStroke.color === HERO.color && <HeroGlow id={`${id}-glow`} dataKey="latencyMs" />}
                <Line {...tierLine('hero', theme)} stroke={averageStroke.color} dataKey="latencyMs" name="평균 응답"
                  dot={(props) => {
                    const point = props.payload as ResponsePoint;
                    return point.isolated ? <circle key={point.t} data-response-point cx={props.cx} cy={props.cy} r={3} fill={HERO.color} /> : <g key={point.t} />;
                  }} />
                {failureBuckets.map((point) => (
                  // 장애로 이어지지 않은 실패한 체크는 주의 색 파선이다(이력 표의 `실패한 체크`와 같은 색). 옅게 두면 3:1에 못 미쳐 굵기로만 강조한다.
                  <ReferenceLine key={point.t} className="response-failure" x={point.t + (point.end - point.t) / 2} stroke={theme.warnColor}
                    strokeDasharray="3 3" strokeWidth={focused === `failure-${point.t}` ? 2.5 : 1} />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
            <ChartAnnotations inset={INSET} x={domain} y={axis.domain} curves={[averageCurve, p95Curve]}
              lines={ruleLabels(visibleThresholds, 'ms', number)} spans={spans}
              ends={hasP95Line ? [{ id: 'avg', text: '평균', points: averageCurve, ...tierLabel('hero') }, { id: 'p95', text: 'p95', points: p95Curve, ...tierLabel(1, P95.dash) }] : []} />
            {values.length === 0 && <p className="pointer-events-none absolute inset-x-12 top-1/2 -translate-y-1/2 text-center type-body text-text-muted">성공한 응답이 없습니다</p>}
          </figure>
          <p className="mt-3 text-right type-caption tabular-nums text-text-muted">{formatDateTimeRange(window[0], window[1], true)} · {timezone}</p>
          {/* 띠·파선에 이름표가 있어 목록은 접어 둔다(장애는 바로 위 장애 이력 표와 같은 내용이다). 펼치면 행에 올린 포인터가 차트의 표시를 굵힌다. */}
          {events.length > 0 && (
            <div className="mt-4 space-y-intra">
              <Button size="sm" variant="ghost" className="-ms-3" aria-expanded={showEvents} onClick={() => setShowEvents((value) => !value)}>
                {showEvents ? `${eventsName} 접기` : `${eventsName} 보기`}
              </Button>
              {showEvents && <ul aria-label={eventsName} className="-mx-2">
                {events.map((event) => (
                  <li key={event.key} data-response-event={event.kind} tabIndex={0}
                    onMouseEnter={() => setFocused(event.key)} onMouseLeave={() => setFocused(null)} onFocus={() => setFocused(event.key)} onBlur={() => setFocused(null)}
                    className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-x-3 rounded-md px-2 py-1.5 hover:bg-hover-fill active:bg-surface-active focus-visible:bg-hover-fill sm:grid-cols-[5.5rem_12rem_minmax(0,1fr)]">
                    <span className={`type-label-sm ${event.kind === 'outage' ? 'text-crit-text' : 'text-attn-text'}`}>
                      {event.kind === 'outage' ? (event.active ? '장애 진행 중' : '장애') : '실패한 체크'}
                    </span>
                    <span className="flex flex-wrap gap-x-3 type-caption tabular-nums text-text">
                      <span>{at(event.from)}{event.to > event.from && ` ~ ${event.active ? '지금' : at(event.to)}`}</span>
                      {event.kind === 'outage' && <span className="text-text-muted">{formatDuration(Math.round((event.to - event.from) / 1000))}</span>}
                      {event.checks > 1 && <span className="text-text-muted">{`${number(event.checks)}회`}</span>}
                    </span>
                    <span className="col-span-2 min-w-0 sm:col-span-1"><HintTooltip content={event.message || '오류 메시지 없음'} overflow><span className="block truncate type-caption text-text">{event.message || '오류 메시지 없음'}</span></HintTooltip></span>
                  </li>
                ))}
              </ul>}
            </div>
          )}
          {outsideThresholds.length > 0 && <p className="mt-2 type-caption text-text-muted">{outsideThresholds.map((rule) => `알림 ${OPERATOR_LABEL[rule.operator] ?? '>'} ${withUnit(number(rule.threshold), 'ms')}`).join(', ')}</p>}
        </>
      )}
      </div>
      </div>
    </ChartCard>
  );
}
