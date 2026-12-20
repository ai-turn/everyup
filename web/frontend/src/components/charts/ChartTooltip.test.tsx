import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChartTooltip } from './ChartElements';
import { LEVEL_MARK } from './levelMarks';
import type { ChartTheme } from './chartTheme';

const theme = { tickColor: 'var(--text-faint)' } as ChartTheme;
const rows = (html: string) => html.split('<div class="flex items-center justify-between').slice(1);

describe('ChartTooltip indicator', () => {
  it('draws each row with the mark it has in the chart, a hairline between groups, and comma numbers', () => {
    const html = renderToStaticMarkup(<ChartTooltip active label="10:00" unit="" theme={theme} payload={[
      { name: '요청', value: 1234, indicator: 'none' },
      { name: '4xx', value: 3, mark: LEVEL_MARK.warn },
      { name: 'p95', value: 1032, color: 'blue', indicator: 'line', divider: true },
      { name: '지난주', value: 900, color: 'gray', indicator: 'dashed' },
      { name: '점', value: 1, color: 'red' },
    ]} />);
    const [total, bar, line, dashed, dot] = rows(html);
    expect(total).not.toContain('<svg');
    expect(total).toContain('1,234');
    expect(bar).toContain('stroke="currentColor"'); // 테두리 막대 견본(LevelBlock outline)
    expect(line).toContain('border-t');
    expect(line).toContain('<line');
    expect(line).not.toContain('stroke-dasharray');
    expect(line).toContain('1,032');
    expect(dashed).toContain('stroke-dasharray="4 3"');
    expect(dot).toContain('rounded-full');
  });
});
