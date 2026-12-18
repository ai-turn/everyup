import { expect, test } from 'vitest';
import { nearestRow } from './timeCursor';

test('the shared cursor reads the nearest row, or none inside a collection gap', () => {
  const rows = [{ t: 0 }, { t: 60 }, { t: 120 }, { t: 600 }];
  expect(nearestRow(rows, 25)?.t).toBe(0);
  expect(nearestRow(rows, 35)?.t).toBe(60);
  expect(nearestRow(rows, 30)?.t).toBe(0);
  expect(nearestRow(rows, -50)?.t).toBe(0);
  expect(nearestRow(rows, 9999)?.t).toBe(600);
  expect(nearestRow(rows, 360, 120)).toBeUndefined();
  expect(nearestRow([], 10)).toBeUndefined();
});
