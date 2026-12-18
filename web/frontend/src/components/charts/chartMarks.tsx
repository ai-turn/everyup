// recharts는 차트가 첫 화면인 상세 페이지의 라우트 lazy 청크(App.tsx)에만 들어간다. 목록·개요는 받지 않는다.
// 여기서 한 번 더 쪼개면 페이지 청크 → recharts 청크로 내려받기가 직렬이 될 뿐이다.
// react-doctor-disable-next-line prefer-dynamic-import
import { ReferenceArea, ReferenceLine } from 'recharts';
import type { ReactNode } from 'react';
import { formatTimeTick } from './chartTheme';
import { severityLabel } from '../../features/alerts/utils/severityLabel';

/* 차트 위 표시 — 컴포넌트가 아니라 요소 배열을 돌려준다: Recharts는 직계 자식만 읽으므로
 * 차트 안에 `{rangeAreas(...)}`처럼 직접 펼친다. */

/**
 * 시간 구간 음영 — 수집 공백(`splitGaps`). 글자 라벨은 달지 않는다: 좁은 띠 위의 빨간 글씨는
 * 스티커처럼 떠 보였다. 무엇인지는 카드 제목 줄(예: 실패 2회)이 말한다.
 */
export function rangeAreas(ranges: [number, number][], color: string, opacity = 0.1) {
  return ranges.map(([x1, x2]) => (
    <ReferenceArea key={x1} x1={x1} x2={x2} fill={color} fillOpacity={opacity} strokeOpacity={0} />
  ));
}

/** `areaProps(id)`가 가리키는 세로 그라데이션 — 차트 안에 `{areaGradient(id, color)}`로 펼친다. */
export function areaGradient(id: string, color: string) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={color} stopOpacity={0.18} />
        <stop offset="100%" stopColor={color} stopOpacity={0} />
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
 * 선에는 글자를 달지 않는다: 그림 안의 라벨은 값이 기준선 근처일 때(라벨이 가장 필요한 때) 곡선에 덮였고,
 * 가까운 두 선(확인 필요 70%, 알림 규칙 80%)의 라벨은 320px에서 한 줄에 붙었다(2026-12-05 점검). 이름은 `ThresholdKey`가 머리에 둔다.
 */
export function thresholdLines(rules: ChartRule[]) {
  return rules.map((rule) => <ReferenceLine key={rule.id} y={rule.threshold} stroke={ruleColor(rule)} strokeDasharray="5 4" />);
}

/** 기준선 이름표 한 칸: 선 모양 견본 + 이름. `dashed`는 알림 규칙(점선), 아니면 상태 기준(실선)이다. */
export interface ThresholdMark { label: string; color: string; dashed?: boolean }

/**
 * 알림 규칙의 이름표. 이름이 `알림 규칙`이라 화면의 상태 기준(예: 사용률 확인 필요 70%)과 다른 선임을 말하고,
 * 심각도를 글자로도 적어 선 색만으로 구분하지 않는다.
 */
export const ruleMarks = (rules: ChartRule[], unit = ''): ThresholdMark[] =>
  rules.map((rule) => ({
    label: `알림 규칙${rule.severity ? `(${severityLabel(rule.severity)})` : ''} ${OPERATOR_LABEL[rule.operator] ?? '>'} ${rule.threshold}${unit}`,
    color: ruleColor(rule),
    dashed: true,
  }));

/**
 * 기준선의 이름표 줄 — `ChartCard`의 `description`(머리 둘째 줄)에 넘긴다. 그림 밖이라 데이터가 덮지 않고, 줄이 모자라면 줄을 바꾼다.
 * `lead`는 같은 줄의 앞 글자(코어 수, 용량, 원본 메트릭 이름)다. 보일 것이 없으면 `undefined`라 설명 줄이 생기지 않는다.
 */
export function thresholdKey(marks: ThresholdMark[], lead?: ReactNode): ReactNode {
  if (marks.length === 0) return lead || undefined;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-intra">
      {lead && <span>{lead}</span>}
      {marks.map((mark) => (
        <span key={mark.label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden="true" className="w-4 border-t-2" style={{ borderColor: mark.color, borderTopStyle: mark.dashed ? 'dashed' : 'solid' }} />
          {mark.label}
        </span>
      ))}
    </span>
  );
}

/** 선 위 기준 이름표 — `기준 120건`. 흔한 상한(>, ≥)은 연산자를 생략하고 하한·같음만 적는다. */
export const thresholdLabel = (rule: Pick<ChartRule, 'operator' | 'threshold'>, unit: string, format: (n: number) => string = String) =>
  `기준 ${rule.operator === 'gt' || rule.operator === 'gte' ? '' : `${OPERATOR_LABEL[rule.operator] ?? ''} `}${format(rule.threshold)}${unit}`;

/** 가로 위치(플롯 폭의 %)에 다는 이름표의 정렬 — 가장자리 근처면 그쪽 끝에 맞춰 카드 밖으로 나가지 않는다. 최대 폭도 함께 준다. */
export function edgeAnchor(pct: number): { left?: string; right?: string; transform?: string; maxWidth: string } {
  if (pct > 70) return { right: `${100 - pct}%`, maxWidth: `${pct}%` };
  if (pct < 30) return { left: `${pct}%`, maxWidth: `${100 - pct}%` };
  return { left: `${pct}%`, transform: 'translateX(-50%)', maxWidth: `${2 * Math.min(pct, 100 - pct)}%` };
}

/**
 * 수집 공백 이름표 — 창의 15%를 넘는 가장 넓은 공백 하나에만 단다(`windowGaps`). 창 시작부터의 공백은 수집이 언제 시작됐는지(`…까지`),
 * 나머지는 언제 끊겼는지(`…부터`)를 말한다.
 */
export function gapNote(gaps: [number, number][], [from, to]: [number, number]) {
  const widest = gaps.reduce<[number, number] | undefined>((best, gap) => !best || gap[1] - gap[0] > best[1] - best[0] ? gap : best, undefined);
  if (!widest || widest[1] - widest[0] <= (to - from) * 0.15) return null;
  const [a, b] = widest;
  return {
    pct: Math.min(85, Math.max(15, (100 * ((a + b) / 2 - from)) / (to - from))),
    text: a <= from && b < to ? `수집 기록 없음 · ${formatTimeTick(b)}까지` : `수집 기록 없음 · ${formatTimeTick(a)}부터`,
  };
}

export interface ChartEvent { time: number; label: string; className: string }

