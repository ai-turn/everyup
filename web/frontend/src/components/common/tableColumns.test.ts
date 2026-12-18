import { describe, expect, it } from 'vitest';
import { isStacked } from './tableColumns';

describe('isStacked', () => {
  it('hides the head when one text column is left below @lg', () => {
    // 서버 목록: 이름만 남고 나머지는 숨는다.
    expect(isStacked([{ label: '서버' }, { label: '상태', hideBelow: '@lg' }, { label: 'CPU', hideBelow: '@3xl' }])).toBe(true);
    // 작업 열(이름이 sr-only 요소)은 세지 않는다.
    expect(isStacked([{ label: '사용자' }, { label: '상태', hideBelow: '@lg' }, { label: { sr: '작업' } }])).toBe(true);
  });
  it('keeps the head when two text columns stay side by side', () => {
    expect(isStacked([{ label: '역할' }, { label: '할 수 있는 일' }, { label: '할 수 없는 일', hideBelow: '@lg' }])).toBe(false);
  });
});
