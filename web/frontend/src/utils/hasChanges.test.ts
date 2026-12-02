import { describe, expect, it } from 'vitest';
import { hasChanges } from './hasChanges';

describe('hasChanges', () => {
  it('is clean when the values match the initial ones, whatever the key order', () => {
    expect(hasChanges({ name: '', ids: ['a'], nested: { on: true, n: 1 } }, { nested: { n: 1, on: true }, ids: ['a'], name: '' })).toBe(false);
    expect(hasChanges(Number.NaN, Number.NaN)).toBe(false);
  });

  it('is dirty when a field, an array item or the array length differs', () => {
    expect(hasChanges({ name: 'x' }, { name: '' })).toBe(true);
    expect(hasChanges({ ids: ['a', 'b'] }, { ids: ['a'] })).toBe(true);
    expect(hasChanges({ ids: ['b'] }, { ids: ['a'] })).toBe(true);
    expect(hasChanges({ port: '80' }, { port: 80 })).toBe(true);
  });

  it('treats a missing field as a change from a set one, and an array as different from an object', () => {
    expect(hasChanges({ a: 1 }, { a: 1, b: 2 })).toBe(true);
    expect(hasChanges([], {})).toBe(true);
    expect(hasChanges({ a: null }, { a: {} })).toBe(true);
  });
});
