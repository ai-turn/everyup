import { describe, expect, it } from 'vitest';
import { edgeAnchor, gapNote, ruleMarks, thresholdLabel } from './chartMarks';
import { formatTimeTick } from './chartTheme';

// 규칙 선의 색은 규칙의 심각도를 따르고, 이름표가 심각도를 글자로도 말한다(2026-12-06 점검 detail-infra H4).
describe('ruleMarks', () => {
  it('colors and names each rule by its severity', () => {
    const rule = (severity?: string) => ({ id: severity ?? 'none', operator: 'gte', threshold: 80, severity });
    expect(ruleMarks([rule('critical'), rule('warning'), rule('info'), rule()], '%')).toEqual([
      { label: '알림 규칙(심각) ≥ 80%', color: 'var(--crit)', dashed: true },
      { label: '알림 규칙(경고) ≥ 80%', color: 'var(--attn)', dashed: true },
      { label: '알림 규칙(정보) ≥ 80%', color: 'var(--text-muted)', dashed: true },
      { label: '알림 규칙 ≥ 80%', color: 'var(--text-muted)', dashed: true },
    ]);
  });
});

describe('plot labels', () => {
  it('names the threshold on its line, with the operator only for lower bounds', () => {
    expect(thresholdLabel({ operator: 'gt', threshold: 120 }, '건')).toBe('기준 120건');
    expect(thresholdLabel({ operator: 'lt', threshold: 10 }, 'ms')).toBe('기준 < 10ms');
  });

  it('anchors labels near an edge to that edge so they stay inside the card', () => {
    expect(edgeAnchor(95)).toEqual({ right: '5%', maxWidth: '95%' });
    expect(edgeAnchor(10)).toEqual({ left: '10%', maxWidth: '90%' });
    expect(edgeAnchor(40)).toMatchObject({ left: '40%', maxWidth: '80%' });
  });

  it('labels only a wide gap, saying when collection started or stopped', () => {
    const hour = 3_600_000;
    expect(gapNote([[0, 5 * hour]], [0, 6 * hour])?.text).toBe(`수집 기록 없음 · ${formatTimeTick(5 * hour)}까지`);
    expect(gapNote([[0, 10], [2 * hour, 4 * hour]], [0, 6 * hour])?.text).toBe(`수집 기록 없음 · ${formatTimeTick(2 * hour)}부터`);
    expect(gapNote([[0, hour / 2]], [0, 6 * hour])).toBeNull();
  });
});
