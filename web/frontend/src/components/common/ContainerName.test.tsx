import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { ContainerName } from './ContainerName';

const html = (name: string | undefined, text?: string, wrap = false) => renderToStaticMarkup(<ContainerName name={name} text={text} wrap={wrap} />);
const faint = (markup: string) => [...markup.matchAll(/text-text-faint">([^<]*)</g)].map((match) => match[1]).join('');

test('only the Compose project and the slash are faint, and the whole name is what a screen reader gets', () => {
  expect(html('shop/api')).toContain('<span class="sr-only">shop/api</span>');
  expect(faint(html('shop/api'))).toBe('shop/');
  expect(html('shop/api', 'shop/api 응답 없음', true)).toBe('<span class="text-text-faint">shop/</span>api 응답 없음');
});

test('names without a project and text without the name stay plain', () => {
  expect(html('postgres')).toBe('postgres');
  expect(html(undefined, 'team/api')).toBe('team/api');
  expect(html('shop/api', '연결 끊김')).toBe('연결 끊김');
});
