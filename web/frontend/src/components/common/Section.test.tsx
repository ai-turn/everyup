import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Section } from './Section';

describe('Section', () => {
  it('draws a zero count as meta, not as a bare digit beside the title', () => {
    const out = renderToStaticMarkup(<Section title="살펴볼 서버" meta={0}>내용</Section>);
    expect(out).toContain('text-text-faint">0</span>');
  });

  it('keeps title → content at the title token (12px)', () => {
    const out = renderToStaticMarkup(<Section title="업타임">내용</Section>);
    expect(out).toContain('gap-title');
    expect(out).toContain('data-gap-after="title"');
  });
});
