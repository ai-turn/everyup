import type { StatusMark, StatusTone } from '../../components/common';
import type { AlertRule, OtelMetricName, OtelMetricPoint } from '../../services/api';
import { pointIdentity } from './metricSeries';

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

export interface MetricJudgement {
  /** 2 기준 초과 · 1 회복 · 0 기준 이내/기준 미설정 · -1 판정 보류/기준 확인 불가. 보드는 이 값으로 정렬하고 요약한다. */
  rank: 2 | 1 | 0 | -1;
  label: '기준 초과' | '회복' | '기준 이내' | '기준 미설정' | '판정 보류' | '기준 확인 불가';
  tone: StatusTone;
  /** 회복은 정상 칸이지만 기준 이내와 다른 모양(초록 고리)이다. 차트에 지난 초과가 남아 있어 한 번 더 볼 상태다. */
  mark?: StatusMark;
  /** 기간 안의 마지막 초과 표본 — 차트의 점과 이름표. */
  hit?: OtelMetricPoint;
}

/**
 * 지표 하나의 판정. 현재 초과는 서버 health(`meta.breached`, 전체 시리즈의 최신 값)를 따르고, 회복은 실제로 읽은 원본 표본에서
 * 마지막 초과 뒤에 같은 시리즈가 기준 안으로 돌아왔는지로 본다. `points`가 null이면 아직 못 읽었다(로딩·오류).
 * `available`이 false면 알림 규칙 조회가 실패했다 — 규칙이 없다고 말하지 않는다. 가상 기준값은 만들지 않는다.
 */
export function metricStatus(meta: Pick<OtelMetricName, 'breached' | 'conflicting'>, points: OtelMetricPoint[] | null, rules: Threshold[], available: boolean): MetricJudgement {
  const hit = points ? lastBreach(points, rules) : undefined;
  if (meta.breached) return { rank: 2, label: '기준 초과', tone: 'error', hit };
  if (!available || meta.conflicting) return { rank: -1, label: '기준 확인 불가', tone: 'warn' };
  if (!rules.length) return { rank: 0, label: '기준 미설정', tone: 'idle' };
  if (!points?.length) return { rank: -1, label: '판정 보류', tone: 'idle' };
  if (!hit) return { rank: 0, label: '기준 이내', tone: 'healthy' };
  const recovered = points.some(point => pointIdentity(point) === pointIdentity(hit) &&
    Date.parse(point.createdAt) > Date.parse(hit.createdAt) && !rules.some(rule => exceeds(point.value, rule)));
  // 마지막 표본이 아직 기준 밖인데 서버는 초과가 아니라고 한다(판정 시점 차이) — 어느 쪽으로도 단정하지 않는다.
  return recovered ? { rank: 1, label: '회복', tone: 'healthy', mark: 'recovered', hit } : { rank: -1, label: '판정 보류', tone: 'idle', hit };
}
