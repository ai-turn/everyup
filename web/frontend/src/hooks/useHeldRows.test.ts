import { describe, expect, it } from 'vitest';
import { holdRows } from './useHeldRows';

describe('holdRows', () => {
  it('keeps the row as it was before the first change, so switching twice stays in place', () => {
    const once = holdRows(new Map(), [{ id: 'a', on: true }]);
    const twice = holdRows(once, [{ id: 'a', on: false }, { id: 'b', on: true }]);
    expect(twice.get('a')).toEqual({ id: 'a', on: true });
    expect(twice.get('b')).toEqual({ id: 'b', on: true });
    expect(once.has('b')).toBe(false);
  });
});
