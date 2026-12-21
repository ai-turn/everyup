import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LogServiceSummary } from '../../services/api';
import { withLogSummaries } from './logServiceRows';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-20T10:30:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const bucket = (time: string, error: number) => ({ time, error, warn: 0, info: 0, debug: 0, trace: 0 });
const summary = (serviceId: string, error: number, buckets: LogServiceSummary['buckets']): LogServiceSummary =>
  ({ serviceId, serviceName: serviceId, error, warn: 0, buckets });

it('puts the app erroring this hour above one that erred more earlier, then 24h errors', () => {
  const rows = ['old', 'now', 'quiet', 'more'].map((id) => ({ key: `direct:${id}`, name: id, to: '' }));
  const { rows: sorted } = withLogSummaries(rows, [
    summary('old', 50, [bucket('2026-12-19T14:00:00Z', 50)]),
    summary('now', 3, [bucket('2026-12-20T10:00:00Z', 3)]),
    summary('more', 60, [bucket('2026-12-20T02:00:00Z', 60)]),
  ], []);
  expect(sorted.map((row) => row.name)).toEqual(['now', 'more', 'old', 'quiet']);
});
