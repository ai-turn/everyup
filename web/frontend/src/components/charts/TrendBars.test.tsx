import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TrendBars } from './TrendBars';

const paths = (html: string) => [...html.matchAll(/<path d="([^"]*)"/g)].map(([, d]) => d);

describe('TrendBars', () => {
  it('stacks errors on the other requests and marks the selected bucket', () => {
    const html = renderToStaticMarkup(<TrendBars slots={[{ count: 10, errors: 4 }, { count: 0, errors: 0 }, { count: 3, errors: 3 }]} selected={2} />);
    const [rest, , errors] = paths(html);
    expect(html).toContain('viewBox="0 0 3 10"');
    expect(rest).toBe('M0.08 4h0.84v6h-0.84z');
    expect(errors).toBe('M0.08 0h0.84v4h-0.84zM2.08 7h0.84v3h-0.84z');
    expect(html).toContain('<rect x="2"');
  });

  it('keeps a single request from filling the height', () => {
    const html = renderToStaticMarkup(<TrendBars slots={[{ count: 1, errors: 0 }]} />);
    expect(html).toContain('viewBox="0 0 1 4"');
    expect(html).not.toContain('<rect');
  });
});
