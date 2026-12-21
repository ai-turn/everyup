import { expect, it } from 'vitest';
import type { LogEntry } from '../../services/api';
import { repeatLogs } from './repeatLogs';

it('groups only consecutive repeats within the same second and preserves each original log', () => {
  const first: LogEntry = { id: 1, serviceId: 'billing', level: 'error', message: 'timed out', createdAt: '2026-12-21T12:00:00.125Z' };
  const repeated = { ...first, id: 2, createdAt: '2026-12-21T12:00:00.875Z' };
  const traced = { ...first, id: 3, traceId: 'trace' };
  const interrupted = { ...first, id: 4, level: 'warn' as const };
  const separateRun = { ...first, id: 6 };
  const later = { ...first, id: 5, createdAt: '2026-12-21T12:00:01Z' };
  expect(repeatLogs([first, repeated, traced, interrupted, separateRun, later])).toEqual([
    [first, repeated, traced], [interrupted], [separateRun], [later],
  ]);
});
