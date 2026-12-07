import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { withWordBreaks } from './wordBreaks';

const html = (text: string) => renderToStaticMarkup(<>{withWordBreaks(text)}</>);

describe('withWordBreaks', () => {
  it('breaks after @ / : and before a dot, never inside a word', () => {
    expect(html('doyun@demo.dev')).toBe('doyun@<wbr/>demo<wbr/>.dev');
    expect(html('/api/v1')).toBe('/<wbr/>api/<wbr/>v1');
    expect(html('fe80::1')).toBe('fe80:<wbr/>:<wbr/>1');
    expect(html('ci-deploy')).toBe('ci-deploy');
  });
});
