// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import { ReferenceArea, ReferenceLine } from 'recharts';
import type { LabelTone, LineLabel, SpanLabel } from './chartLabels';
import { formatTimeIn } from './chartTheme';
import { severityLabel } from '../../features/alerts/utils/severityLabel';
import { withUnit } from '../../utils/incidentFormat';

/* 차트 위 표시 — 컴포넌트가 아니라 요소 배열을 돌려준다: Recharts는 직계 자식만 읽으므로
 * 차트 안에 `{rangeAreas(...)}`처럼 직접 펼친다. */

/**
 * 시간 구간 음영 — 수집 공백(`splitGaps`·`windowGaps`). 이름은 가장 넓은 공백 하나에만 `gapNote`가 단다.
 */
export function rangeAreas(ranges: [number, number][], color: string, opacity = 0.1) {
  return ranges.map(([x1, x2]) => (
    <ReferenceArea key={x1} x1={x1} x2={x2} fill={color} fillOpacity={opacity} strokeOpacity={0} />
  ));
}

/**
 * 시리즈 하나의 행. 시리즈마다 표본의 시각이 다르면 한 행에 다른 시리즈의 값만 있어 선이 점으로 끊긴다. 모든 값이 빈 행(수집 공백)은 남겨 선을 끊는다.
 */
export const lineOf = <T extends { v?: number | null; v2?: number | null; v3?: number | null }>(rows: T[], key: 'v' | 'v2' | 'v3') =>
  rows.filter((row) => row[key] != null || (row.v == null && row.v2 == null && row.v3 == null));

/** `areaProps(id)`가 가리키는 세로 그라데이션(강조색) — 차트 안에 `{areaGradient(id)}`로 펼친다. */
export function areaGradient(id: string) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.26} />
        <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
      </linearGradient>
    </defs>
  );
}

export const OPERATOR_LABEL: Record<string, string> = { gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '=' };

export type ChartRule = { id: string; operator: string; threshold: number; severity?: string };

/**
 * 규칙 선의 색은 규칙의 심각도를 따른다: 심각=장애(crit), 경고=확인 필요(attn), 정보=중립.
 * 경고 규칙까지 빨강으로 그리면 "넘으면 장애"로 읽혔다(2026-12-06 점검 detail-infra H4).
 */
const SEVERITY_STROKE: Record<string, string> = { critical: 'var(--crit)', warning: 'var(--attn)' };
export const ruleColor = (rule: Pick<ChartRule, 'severity'>) => SEVERITY_STROKE[rule.severity ?? ''] ?? 'var(--text-muted)';

/**
 * 알림 규칙 임계값 — 점선. 점선은 그리드(실선)와 구분돼 "선을 넘으면 알림"으로 읽힌다.
 * 이름은 선 위 이름표다(`ruleLabels` → `ChartAnnotations`). 자리는 곡선·다른 선을 피해 고른다(chartLabels `placeLabels`).
 */
export function thresholdStroke(id: string, values: number[], rules: ChartRule[], fallback: string) {
  if (!values.length || !rules.length) return { color: fallback, gradient: null };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const ordered = [...rules].sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'));
  const colorAt = (value: number) => {
    const rule = ordered.find(({ operator, threshold }) => {
      switch (operator) {
        case 'gte': return value >= threshold;
        case 'lt': return value < threshold;
        case 'lte': return value <= threshold;
        case 'eq': return value === threshold;
        default: return value > threshold;
      }
    });
    return rule ? ruleColor(rule) : fallback;
  };
  if (min === max) return { color: colorAt(min), gradient: null };
  const boundaries = [...new Set([max, min, ...rules.map((rule) => rule.threshold).filter((value) => value > min && value < max)])]
    .sort((a, b) => b - a);
  return {
    color: `url(#${id})`,
    gradient: <defs><linearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
      {boundaries.slice(1).flatMap((bottom, index) => {
        const top = boundaries[index];
        const color = colorAt((top + bottom) / 2);
        return [top, bottom].map((value, edge) => <stop key={`${index}-${edge}`}
          offset={`${100 * (max - value) / (max - min)}%`} stopColor={color} />);
      })}
    </linearGradient></defs>,
  };
}

export function thresholdLines(rules: ChartRule[]) {
  return rules.map((rule) => <ReferenceLine key={rule.id} y={rule.threshold} stroke={ruleColor(rule)} strokeDasharray="5 4" />);
}

const SEVERITY_TONE: Record<string, LabelTone> = { critical: 'crit', warning: 'attn' };

/**
 * 알림 규칙선의 이름표 — `경고 알림 > 80%`. `알림`이라 화면의 상태 기준선(`확인 필요 70%`)과 다른 선임을 말하고,
 * 심각도를 글자로도 적어 선 색만으로 구분하지 않는다. 글자색은 선 색과 같은 뜻이다.
 */
export const ruleLabel = (rule: Pick<ChartRule, 'operator' | 'threshold' | 'severity'>, unit = '', format: (n: number) => string = String) =>
  `${rule.severity ? `${severityLabel(rule.severity)} ` : ''}알림 ${OPERATOR_LABEL[rule.operator] ?? '>'} ${withUnit(format(rule.threshold), unit)}`;

export const ruleLabels = (rules: ChartRule[], unit = '', format?: (n: number) => string): LineLabel[] =>
  rules.map((rule) => ({ id: rule.id, y: rule.threshold, text: ruleLabel(rule, unit, format), tone: SEVERITY_TONE[rule.severity ?? ''] ?? 'muted' }));

/** 가로 위치(플롯 폭의 %)에 다는 이름표의 정렬 — 가장자리 근처면 그쪽 끝에 맞춰 카드 밖으로 나가지 않는다. 최대 폭도 함께 준다. */
export function edgeAnchor(pct: number): { left?: string; right?: string; transform?: string; maxWidth: string } {
  if (pct > 70) return { right: `${100 - pct}%`, maxWidth: `${pct}%` };
  if (pct < 30) return { left: `${pct}%`, maxWidth: `${100 - pct}%` };
  return { left: `${pct}%`, transform: 'translateX(-50%)', maxWidth: `${2 * Math.min(pct, 100 - pct)}%` };
}

/**
 * 수집 공백 이름표 — 창의 15%를 넘는 가장 넓은 공백 하나에만 단다(`windowGaps`). 공백 위쪽 안에 놓인다.
 * 끝난 공백은 `17:19 ~ 19:20 수집 기록 없음`, 창 시작부터면 `19:20까지`, 지금까지 이어지면 `17:19부터`다.
 */
export function gapNote(gaps: [number, number][], [from, to]: [number, number]): SpanLabel | null {
  const widest = gaps.reduce<[number, number] | undefined>((best, gap) => !best || gap[1] - gap[0] > best[1] - best[0] ? gap : best, undefined);
  if (!widest || widest[1] - widest[0] <= (to - from) * 0.15) return null;
  const [a, b] = widest;
  const at = (t: number) => formatTimeIn(t, [from, to]);
  const when = a <= from ? `${at(b)}까지` : b >= to ? `${at(a)}부터` : `${at(a)} ~ ${at(b)}`;
  return { id: 'gap', x1: a, x2: b, text: `${when} 수집 기록 없음`, tone: 'muted', band: true };
}

export interface ChartEvent { time: number; label: string; className: string }

