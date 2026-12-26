import { describe, expect, it } from 'vitest';
import { edgeAnchor, gapNote, ruleLabels } from './chartMarks';
import { LABEL_H, placeLabels, type Point } from './chartLabels';
import { formatTimeTick } from './chartTheme';

// 규칙 선의 이름표는 심각도를 글자로도 말하고, 글자색은 선 색과 같은 뜻이다(2026-12-06 점검 detail-infra H4).
describe('ruleLabels', () => {
  it('names each rule by its severity and tones it like its line', () => {
    const rule = (severity?: string) => ({ id: severity ?? 'none', operator: 'gte', threshold: 80, severity });
    expect(ruleLabels([rule('critical'), rule('warning'), rule('info'), rule()], '%').map(({ text, tone }) => [text, tone])).toEqual([
      ['심각 알림 ≥ 80%', 'crit'],
      ['경고 알림 ≥ 80%', 'attn'],
      ['정보 알림 ≥ 80%', 'muted'],
      ['알림 ≥ 80%', 'muted'],
    ]);
  });
});

describe('plot labels', () => {
  it('anchors labels near an edge to that edge so they stay inside the card', () => {
    expect(edgeAnchor(95)).toEqual({ right: '5%', maxWidth: '95%' });
    expect(edgeAnchor(10)).toEqual({ left: '10%', maxWidth: '90%' });
    expect(edgeAnchor(40)).toMatchObject({ left: '40%', maxWidth: '80%' });
  });

  it('labels only a wide gap, with its start and end once collection came back', () => {
    const hour = 3_600_000;
    expect(gapNote([[0, 5 * hour]], [0, 6 * hour])?.text).toBe(`${formatTimeTick(5 * hour)}까지 수집 기록 없음`);
    expect(gapNote([[0, 10], [2 * hour, 4 * hour]], [0, 6 * hour])?.text).toBe(`${formatTimeTick(2 * hour)} ~ ${formatTimeTick(4 * hour)} 수집 기록 없음`);
    expect(gapNote([[4 * hour, 6 * hour]], [0, 6 * hour])?.text).toBe(`${formatTimeTick(4 * hour)}부터 수집 기록 없음`);
    expect(gapNote([[0, hour / 2]], [0, 6 * hour])).toBeNull();
  });
});

// 기준선 이름표는 선 오른쪽 끝 위가 기본이고, 곡선·다른 선·다른 이름표를 덮으면 비어 있는 자리로 옮긴다(데스크톱 점검 P).
describe('placeLabels', () => {
  const frame = { width: 240, height: 90, x: [0, 100] as [number, number], y: [0, 100] as [number, number] };
  const flat = (v: number): Point[] => [[0, v], [100, v]];
  const overlap = (a: { left: number; top: number; width: number }, b: typeof a) =>
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + LABEL_H && b.top < a.top + LABEL_H;

  it('puts a threshold label above the right end of its line when nothing is there', () => {
    const { lines: [label] } = placeLabels({ ...frame, curves: [flat(20)], lines: [{ id: 'base', y: 70, text: '확인 필요 70%', tone: 'attn' }] });
    expect(label.left + label.width).toBe(240);
    expect(label.top + LABEL_H).toBeLessThanOrEqual(90 - 0.7 * 90);
  });

  it('moves the label off the curve when the curve runs just above the line', () => {
    const { lines: [label] } = placeLabels({ ...frame, curves: [flat(78)], lines: [{ id: 'base', y: 70, text: '확인 필요 70%', tone: 'attn' }] });
    expect(label.top).toBeGreaterThan(90 - 0.7 * 90);
  });

  it('keeps two close lines (70%, 80%) in a 120px chart from overlapping each other or the other line', () => {
    const { lines: [base, rule] } = placeLabels({ ...frame, overflowTop: 8, curves: [flat(20)], lines: [
      { id: 'base', y: 70, text: '확인 필요 70%', tone: 'attn' },
      { id: 'rule', y: 80, text: '경고 알림 > 80%', tone: 'attn' },
    ] });
    expect(overlap(base, rule)).toBe(false);
    const y80 = 90 - 0.8 * 90;
    expect(y80 > base.top && y80 < base.top + LABEL_H).toBe(false);
  });

  it('keeps a series name off filled bars, moving it to where the bars are low', () => {
    const bars: Point[] = [[0, 10], [80, 10], [90, 70], [100, 70]];
    const { ends: [end] } = placeLabels({ ...frame, curves: [flat(15)], areas: [bars], ends: [{ id: 'prev', text: '지난주', points: flat(15) }] });
    expect(end.left).toBe(0);
    expect(end.top + LABEL_H).toBeLessThanOrEqual(90 - 0.15 * 90);
  });

  it('names a series at its last point, and a time mark at the top of the plot, once per name', () => {
    const { ends: [end], spans } = placeLabels({ ...frame, curves: [flat(10)], ends: [{ id: 'prev', text: '지난주', points: flat(10) }],
      spans: [{ id: 'a', x1: 50, text: '배포', tone: 'muted' }, { id: 'b', x1: 51, text: '배포', tone: 'muted' }] });
    expect(end.left + end.width).toBe(240);
    expect(spans).toHaveLength(1);
    expect(spans[0].top).toBe(2);
  });

  // 90% 기준선이 맨 위 줄과 같은 높이라 어느 자리든 공백 이름표를 덮었다(server-metrics #3). 공백 이름표가 한 줄 내려간다.
  it('never covers a gap label with a threshold label; the gap label moves down a row instead', () => {
    const { lines: [rule], spans: [gap] } = placeLabels({ ...frame, overflowTop: 24, curves: [flat(40)],
      lines: [{ id: 'rule', y: 90, text: '경고 알림 > 90%', tone: 'attn' }],
      spans: [{ id: 'gap', x1: 10, x2: 50, text: '15:57 ~ 18:02 수집 기록 없음', tone: 'muted' }] });
    expect(overlap(rule, gap)).toBe(false);
    expect(gap.top).toBeGreaterThan(2);
  });
});
