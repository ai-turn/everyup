import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Stat } from './Stat';

const unitClass = (unit: string) => /<span class="([^"]*)">[^<]*<\/span><\/span>/.exec(renderToStaticMarkup(<Stat label="x" value="1" unit={unit} />))?.[1];

describe('Stat unit', () => {
  it('sets short units at 18/500 and long ones at 12/400', () => {
    for (const unit of ['%', '건', '회', 'ms']) expect(unitClass(unit)).toContain('type-stat');
    for (const unit of ['MB/s', 'KB/s', '일 남음']) expect(unitClass(unit)).toContain('type-caption');
  });
});
