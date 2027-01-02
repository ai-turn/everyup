import type { StatusMark, StatusTone } from '../../components/common';
import type { AlertRule, OtelMetricHealth, OtelMetricName, OtelMetricPoint } from '../../services/api';
import { thresholdRules, type AlertTarget } from '../alerts/alertTarget';
import { metricIdentity } from './metricPresentation';
import { pointIdentity } from './metricSeries';
import type { MetricRead, MetricSource } from './useMetricRead';

type Threshold = Pick<AlertRule, 'operator' | 'threshold'>;
export function exceeds(value: number, rule: Threshold) {
  switch (rule.operator) {
    case 'gt': return value > rule.threshold;
    case 'gte': return value >= rule.threshold;
    case 'lt': return value < rule.threshold;
    case 'lte': return value <= rule.threshold;
    case 'eq': return value === rule.threshold;
  }
}

/** 기간 안에서 기준을 넘은 마지막 원본 표본. 규칙은 원본 단위라 화면 단위(초당 증가량·MB)가 아니라 원본 값과 비교한다. */
export function lastBreach(points: OtelMetricPoint[], rules: Threshold[]) {
  let hit: OtelMetricPoint | undefined;
  for (const point of points) {
    if (rules.some(rule => exceeds(point.value, rule)) && (!hit || Date.parse(hit.createdAt) <= Date.parse(point.createdAt))) hit = point;
  }
  return hit;
}

/** 가장 나쁜 값. 아래로 넘는 규칙(lt·lte)만 있으면 가장 작은 값, 그 밖(규칙 없음 포함)은 가장 큰 값이다. */
export function worstOf<T extends { value: number }>(items: T[], rules: Threshold[]) {
  const low = rules.length > 0 && rules.every(rule => rule.operator === 'lt' || rule.operator === 'lte');
  return items.reduce<T | undefined>((worst, item) => !worst || (low ? item.value < worst.value : item.value > worst.value) ? item : worst, undefined);
}

/**
 * 시리즈마다 최신 표본을 보고 기준을 넘은 것 중 가장 멀리 벗어난 표본(`worstOf`).
 * 카드 머리 수치가 마지막 초과 표본의 시리즈를 따르면 더 나쁜 시리즈(900 ms)를 두고 덜 나쁜 시리즈(675 ms)를 보였다.
 */
export function worstLatest(points: OtelMetricPoint[], rules: Threshold[]) {
  const latest = new Map<string, OtelMetricPoint>();
  for (const point of points) {
    const prev = latest.get(pointIdentity(point));
    if (!prev || Date.parse(prev.createdAt) <= Date.parse(point.createdAt)) latest.set(pointIdentity(point), point);
  }
  return worstOf([...latest.values()].filter(point => rules.some(rule => exceeds(point.value, rule))), rules);
}

export interface MetricJudgement {
  /** 2 기준 초과 · 1 복구 · 0 기준 이내/기준 미설정 · -1 확인 대기/기준 확인 불가. 보드는 이 값으로 정렬하고 요약한다. */
  rank: 2 | 1 | 0 | -1;
  label: '기준 초과' | '복구' | '기준 이내' | '기준 미설정' | '확인 대기' | '기준 확인 불가';
  tone: StatusTone;
  /** 복구는 정상 칸이지만 기준 이내와 다른 모양(초록 고리)이다. 차트에 지난 초과가 남아 있어 한 번 더 볼 상태다. */
  mark?: StatusMark;
  /** 기간 안의 마지막 초과 표본 — 차트의 점과 이름표. */
  hit?: OtelMetricPoint;
  /** 기준 초과일 때 카드 머리에 보일 시리즈의 표본(worstLatest, 없으면 hit). */
  lead?: OtelMetricPoint;
}

/**
 * 메트릭 하나의 판정. 현재 초과는 서버 health(`meta.breached`, 전체 시리즈의 최신 값)를 따르고, 복구는 실제로 읽은 원본 표본에서
 * 마지막 초과 뒤에 같은 시리즈가 기준 안으로 돌아왔는지로 본다. `points`가 null이면 아직 못 읽었다(로딩·오류).
 * `available`이 false면 알림 규칙 조회가 실패했다 — 규칙이 없다고 말하지 않는다. 가상 기준값은 만들지 않는다.
 */
export function metricStatus(meta: Pick<OtelMetricName, 'breached' | 'conflicting'>, points: OtelMetricPoint[] | null, rules: Threshold[], available: boolean): MetricJudgement {
  const hit = points ? lastBreach(points, rules) : undefined;
  // 기준 초과는 장애(빨간 네모)가 아니라 서버 판정과 같은 확인 필요(세모)다(DESIGN.md §5.1·§5.4). 선 색은 규칙의 심각도를 따른다.
  if (meta.breached) return { rank: 2, label: '기준 초과', tone: 'warn', hit, lead: (points && worstLatest(points, rules)) || hit };
  if (!available || meta.conflicting) return { rank: -1, label: '기준 확인 불가', tone: 'warn' };
  if (!rules.length) return { rank: 0, label: '기준 미설정', tone: 'idle' };
  if (!points?.length) return { rank: -1, label: '확인 대기', tone: 'idle' };
  if (!hit) return { rank: 0, label: '기준 이내', tone: 'healthy' };
  const recovered = points.some(point => pointIdentity(point) === pointIdentity(hit) &&
    Date.parse(point.createdAt) > Date.parse(hit.createdAt) && !rules.some(rule => exceeds(point.value, rule)));
  // 마지막 표본이 아직 기준 밖인데 서버는 초과가 아니라고 한다(판정 시점 차이) — 어느 쪽으로도 단정하지 않는다.
  return recovered ? { rank: 1, label: '복구', tone: 'healthy', mark: 'recovered', hit } : { rank: -1, label: '확인 대기', tone: 'idle', hit };
}

export const alertTargetOf = (source: MetricSource): AlertTarget => source.kind === 'direct'
  ? { kind: 'direct', serviceId: source.observedServiceId } : { kind: 'agent', agentId: source.agentId, serviceKey: source.serviceKey };

/** 대상 하나의 메트릭 판정. 판정은 원본 표본으로 한다(선이 초당 증가량이어도 규칙은 원본 값). 못 읽었으면 `확인 대기`다. */
export function judgeTarget({ source, health, rules, past, read }: {
  source: MetricSource; health: OtelMetricHealth | null; /** 못 불러왔으면 null. */ rules: AlertRule[] | null | undefined; past: boolean;
  read: (meta: OtelMetricName) => MetricRead;
}) {
  // 지난 시간을 보는 동안에는 지금의 판정을 쓰지 않는다. 그 시간의 표본에 기준을 넘은 값이 있는지만 말한다.
  const metrics = (health?.metrics ?? []).map(meta => past && meta.breached ? { ...meta, breached: false } : meta);
  const alertTarget = alertTargetOf(source);
  const targetRules = thresholdRules(rules ?? [], alertTarget, new Set(['otel_metric']));
  const rulesOf = (meta: Pick<OtelMetricName, 'metricName' | 'conflicting'>) => meta.conflicting ? [] : targetRules.filter(rule => rule.metricName === meta.metricName);
  const reads = new Map(metrics.map(meta => [metricIdentity(meta), read(meta)]));
  const statuses = new Map(metrics.map(meta => {
    const points = reads.get(metricIdentity(meta))!;
    const status = metricStatus(meta, points.data && !points.error ? points.data.points : null, rulesOf(meta), rules !== null);
    return [metricIdentity(meta), past && status.hit ? { ...status, rank: 1 as const } : status];
  }));
  return { metrics, alertTarget, rulesOf, reads, statuses };
}
