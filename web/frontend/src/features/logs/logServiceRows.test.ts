import { expect, it } from 'vitest';
import type { LogServiceSummary } from '../../services/api';
import { withLogSummaries } from './logServiceRows';

const summary = (serviceId: string, error: number, errorLastHour: number): LogServiceSummary =>
  ({ serviceId, serviceName: serviceId, error, errorLastHour, warn: 0, buckets: [] });

it('puts the app erroring in the last hour above one that erred more earlier, then 24h errors', () => {
  const rows = ['old', 'now', 'quiet', 'more'].map((id) => ({ key: `direct:${id}`, name: id, to: '' }));
  const { rows: sorted } = withLogSummaries(rows, [summary('old', 50, 0), summary('now', 3, 3), summary('more', 60, 0)], []);
  expect(sorted.map((row) => row.name)).toEqual(['now', 'more', 'old', 'quiet']);
});
