// check-theme-contrast.mjs의 계산이 실제 실패를 놓치지 않는지 본다. `pnpm lint`가 `node --test`로 돌린다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMixes, check, color, contrast, parseThemes, ratio } from './check-theme-contrast.mjs';

// 2026-12-06 점검에서 Solarized 사이드바 현재 위치가 4.49:1인데 검사기는 통과시켰다. 알파 0.1을 실수로 섞고 반올림했기 때문이다.
const solarized = { accent: '#1c669a', 'accent-bg': 'rgba(38, 139, 210, 0.1)', 'bg-subtle': '#eee8d5' };

test('알파를 8비트로 자르고 불리한 반올림으로 재면 4.49 쌍이 실패한다', () => {
  assert.ok(ratio(color(solarized, 'accent'), color(solarized, 'accent-bg/bg-subtle')) < 4.5);
});

test('불리한 반올림은 반올림한 값보다 높게 나오지 않는다', () => {
  const bg = color(solarized, 'accent-bg/bg-subtle');
  const hex = '#' + bg.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
  assert.ok(ratio(color(solarized, 'accent'), bg) <= contrast('#1c669a', hex));
});

test('hex끼리는 WCAG 공식 값과 같다', () => {
  assert.equal(contrast('#000000', '#ffffff').toFixed(2), '21.00');
  assert.equal(ratio(color({ a: '#767676' }, 'a'), color({ b: '#ffffff' }, 'b')).toFixed(2), '4.54');
});

test('불투명 토큰에 알파를 준 겹(bg-crit/15)을 합성한다', () => {
  assert.deepEqual(color({ crit: '#000000', bg: '#ffffff' }, 'crit@0.5/bg').map(Math.round), [127, 127, 127]);
});

test('color-mix 토큰을 테마마다 만든다', () => {
  const themes = { light: { crit: '#ff0000', text: '#000000' } };
  addMixes(themes, '--color-crit-hover: color-mix(in srgb, var(--crit) 50%, var(--text));');
  assert.deepEqual(themes.light['crit-hover'].map(Math.round), [128, 0, 0]);
});

test('prefers-contrast: more 블록은 평소 테마를 덮어쓴 값으로 읽는다', () => {
  const css = `[data-theme='light'] {\n  --text-faint: #777777;\n  --bg: #ffffff;\n  color-scheme: light;\n}\n@media (prefers-contrast: more) {\n  [data-theme='light'] {\n    --text-faint: #444444;\n  }\n}\n`;
  const { base, more } = parseThemes(css);
  assert.equal(base.light['text-faint'], '#777777');
  assert.equal(more.light['text-faint'], '#444444');
  assert.equal(more.light.bg, '#ffffff');
  assert.equal(check(more, [['text-faint', 'bg', 7]]).length, 0);
  assert.equal(check(base, [['text-faint', 'bg', 7]]).length, 1);
});

test('없는 토큰은 실패로 알린다', () => {
  assert.match(check({ light: { bg: '#ffffff' } }, [['bg', 'crit-hover', 4.5]])[0], /토큰 없음: crit-hover/);
});
