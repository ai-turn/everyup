import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { isStacked } from './tableColumns';

describe('isStacked', () => {
  it('hides the head when one text column is left below @lg', () => {
    // 서버 목록: 이름만 남고 나머지는 숨는다.
    expect(isStacked([{ label: '서버' }, { label: '상태', hideBelow: '@lg' }, { label: 'CPU', hideBelow: '@3xl' }])).toBe(true);
    // 작업 열(이름이 sr-only 요소)은 세지 않는다.
    expect(isStacked([{ label: '사용자' }, { label: '상태', hideBelow: '@lg' }, { label: createElement('span', { className: 'sr-only' }, '작업') }])).toBe(true);
  });
  it('counts a visible element label as a column', () => {
    // 로그 표의 error·warn은 이름이 요소지만 보이는 열이다.
    expect(isStacked([{ label: '앱' }, { label: createElement('span', null, 'error') }])).toBe(false);
  });
  it('keeps the head when two text columns stay side by side', () => {
    expect(isStacked([{ label: '역할' }, { label: '할 수 있는 일' }, { label: '할 수 없는 일', hideBelow: '@lg' }])).toBe(false);
  });
});
