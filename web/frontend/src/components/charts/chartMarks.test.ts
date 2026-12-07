import { describe, expect, it } from 'vitest';
import { ruleMarks } from './chartMarks';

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
