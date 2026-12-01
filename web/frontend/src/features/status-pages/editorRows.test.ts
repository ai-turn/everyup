import { describe, expect, it } from 'vitest';
import { badgeSnippets, entriesFrom, missingDisplayName, moveRow, rowsFrom, SLUG_PATTERN } from './editorRows';

describe('editor rows', () => {
  const monitors = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('keeps the saved order, drops deleted monitors and appends the rest unchecked', () => {
    const rows = rowsFrom([{ name: 'API' }, { serviceId: 'b', name: '결제' }, { serviceId: 'gone', name: 'X' }], monitors);
    expect(rows.map((r) => [r.kind, r.key, r.name, r.kind === 'monitor' && r.checked])).toEqual([
      ['section', 's0', 'API', false],
      ['monitor', 'b', '결제', true],
      ['monitor', 'a', '', false],
      ['monitor', 'c', '', false],
    ]);
  });

  it('saves titled sections and checked monitors only, trimmed', () => {
    const rows = rowsFrom([{ name: ' 웹 ' }, { serviceId: 'a', name: ' 사이트 ' }], monitors);
    rows.push({ key: 'new', kind: 'section', name: '  ' });
    expect(entriesFrom(rows)).toEqual([{ name: '웹' }, { serviceId: 'a', name: '사이트' }]);
  });

  it('flags a checked monitor without a display name', () => {
    expect(missingDisplayName([{ key: 'a', kind: 'monitor', serviceId: 'a', name: ' ', checked: true }])).toBe(true);
    expect(missingDisplayName([{ key: 'a', kind: 'monitor', serviceId: 'a', name: '', checked: false }])).toBe(false);
  });

  it('moves a row and ignores moves past either end', () => {
    expect(moveRow([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveRow([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});

describe('slugs and badges', () => {
  it('accepts the server slug rule', () => {
    expect(['acme', 'a', 'acme-2', 'a1'].every((s) => SLUG_PATTERN.test(s))).toBe(true);
    expect(['Acme', '-a', 'a-', 'a_b', '', 'a'.repeat(41)].some((s) => SLUG_PATTERN.test(s))).toBe(false);
  });

  it('builds Markdown, HTML and URL that link to the public page', () => {
    const s = badgeSnippets('https://up.example', 'acme', '결제-api', '결제 API');
    expect(s.url).toBe('https://up.example/status/acme/badge/%EA%B2%B0%EC%A0%9C-api/status.svg');
    expect(s.markdown).toBe(`[![결제 API 상태](${s.url})](https://up.example/status/acme) [![결제 API 업타임](https://up.example/status/acme/badge/%EA%B2%B0%EC%A0%9C-api/uptime.svg)](https://up.example/status/acme)`);
    expect(s.html).toContain('<a href="https://up.example/status/acme"><img src="https://up.example/status/acme/badge/%EA%B2%B0%EC%A0%9C-api/status.svg" alt="결제 API 상태"></a>');
  });
});
