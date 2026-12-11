import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LEVEL_MARK, TINT_ALPHA, levelBarShape, levelRect } from './levelMarks';

const svg = (node: React.ReactNode) => renderToStaticMarkup(<svg>{node}</svg>);

describe('level marks', () => {
  it('draws warn as a 1px outline inside the box, and as a fill when too short to hold one', () => {
    expect(svg(levelRect({ mark: LEVEL_MARK.warn, x: 0, y: 0, width: 10, height: 10 }))).toContain('x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor"');
    expect(svg(levelRect({ mark: LEVEL_MARK.warn, x: 0, y: 0, width: 10, height: 2 }))).toContain('fill="currentColor"');
  });

  it('tints info lightly with a solid top edge', () => {
    const out = svg(levelRect({ mark: LEVEL_MARK.info, x: 0, y: 5, width: 10, height: 10 }));
    expect(out).toContain(`fill="currentColor" fill-opacity="${TINT_ALPHA}"`);
    expect(out).toContain('y="5" width="10" height="1" fill="currentColor"');
  });

  it('hatches debug with the pattern and a solid top edge', () => {
    const out = svg(levelRect({ mark: LEVEL_MARK.debug, x: 0, y: 5, width: 10, height: 10, patternId: 'p-debug' }));
    expect(out).toContain('fill="url(#p-debug)"');
    expect(out).toContain('y="5" width="10" height="1" fill="currentColor"');
  });

  it('leaves a 1px gap above each stacked bar segment', () => {
    const Bar = levelBarShape(LEVEL_MARK.error);
    expect(svg(<Bar x={0} y={10} width={8} height={20} />)).toContain('y="11" width="8" height="19"');
  });
});
