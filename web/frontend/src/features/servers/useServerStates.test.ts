import { expect, it } from 'vitest';
import type { StatusTone } from '../../components/common/statusTone';
import { countServerStates } from './useServerStates';

const row = (id: string, state: StatusTone, unverified = false) => ({ server: { id, name: id, createdAt: '', updatedAt: '' }, state, unverified });

it('keeps the last confirmed count while a list fails, and says so', () => {
  const confirmed = new Map<string, StatusTone>();
  expect(countServerStates([row('a', 'error'), row('b', 'healthy'), row('c', 'warn')], confirmed)).toEqual({ states: ['error', 'healthy', 'warn'], total: 3, partial: false });
  // 컨테이너 장애가 빠진 a와 b는 마지막 상태를 지키고, 새로 확인한 장애(c)는 바로 센다.
  expect(countServerStates([row('a', 'warn', true), row('b', 'idle', true), row('c', 'error', true)], confirmed)).toEqual({ states: ['error', 'healthy', 'error'], total: 3, partial: true });
  expect(countServerStates([row('a', 'healthy'), row('b', 'healthy'), row('c', 'healthy')], confirmed).states).toEqual(['healthy', 'healthy', 'healthy']);
});

it('counts only what it knows when the first load already failed', () => {
  expect(countServerStates([row('a', 'error', true), row('b', 'idle', true)], new Map())).toEqual({ states: ['error'], total: 2, partial: true });
});
