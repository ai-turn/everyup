import { expect, test } from 'vitest';
import { mockRouter } from '../services/mockRouter';
import type { ApiRequest, IncidentCompare, IncidentView, ObservedService, SystemMetricsHistory, TimelineIncident, TraceSummary } from '../services/api';

const metrics = (host: string, query: string) => mockRouter<SystemMetricsHistory>(`/hosts/${host}/system/metrics?${query}`).points!;

test('the same moment has the same value whichever range is asked', () => {
  const day = new Map(metrics('infra_mock_edge_01', 'range=24h').map((point) => [point.timestamp, point]));
  const same = metrics('infra_mock_edge_01', 'range=6h').filter((point) => day.has(point.timestamp));
  expect(same.length).toBeGreaterThan(10);
  for (const point of same) expect(point.cpu).toBeCloseTo(day.get(point.timestamp)!.cpu, 6);
  for (const [query, hours] of [['range=5m', 1 / 12], ['range=7d', 168], ['range=365d', 8760]] as const) {
    const points = metrics('infra_mock_edge_01', query);
    expect(points.length).toBeGreaterThan(4);
    expect(points.length).toBeLessThanOrEqual(367);
    expect(Date.parse(points[points.length - 1].timestamp) - Date.parse(points[0].timestamp)).toBeGreaterThan(hours * 3_600_000 * 0.95 - 60_000);
  }
});

test('the last sample is the current value of the list', () => {
  for (const row of mockRouter<{ id: string; cpuUsage?: number; memoryUsage?: number; diskUsage?: number }[]>('/infrastructure-resources').filter((item) => item.cpuUsage !== undefined)) {
    const points = metrics(row.id, 'range=6h'), last = points[points.length - 1];
    expect([last.cpu, last.memUsage, last.diskUsage].map((value) => value.toFixed(1)), row.id).toEqual([row.cpuUsage, row.memoryUsage, row.diskUsage].map((value) => value!.toFixed(1)));
  }
});

test('a past outage has a number, and the requests of its server failed then', () => {
  const past = mockRouter<TimelineIncident[]>('/incidents/timeline').filter((row) => row.source === 'uptime' && !row.active);
  expect(past.length).toBeGreaterThan(1);
  for (const row of past) {
    expect(mockRouter<IncidentView>(`/incidents/${row.id}`)).toMatchObject({ targetName: row.targetName, startedAt: row.startedAt, resolvedAt: row.endedAt });
    const { requests } = mockRouter<IncidentCompare>(`/incidents/${row.id}/compare`);
    const errors = (side: 'before' | 'after') => requests!.reduce((sum, app) => sum + app[side].errors, 0);
    expect(errors('after'), row.targetName).toBeGreaterThan(errors('before'));
  }
});

test('every recent failed request has a trace, and apps send the data their screens show', () => {
  for (const app of mockRouter<ObservedService[]>('/observed-services').filter((row) => row.signals.includes('traces'))) {
    const base = `/observed-services/${app.id}`, from = new Date(Date.now() - 6 * 86_400_000).toISOString();
    const failed = mockRouter<{ data: ApiRequest[] }>(`${base}/requests?errorsOnly=true&from=${from}&limit=200`).data;
    const traces = new Set(mockRouter<TraceSummary[]>(`${base}/traces?errorsOnly=true&limit=100000`).map((row) => row.traceId));
    for (const row of failed) expect(traces.has(row.traceId!), `${app.name} ${row.requestId}`).toBe(true);
  }
  expect(mockRouter<ObservedService[]>('/observed-services').find((row) => row.name === 'checkout-api')!.signals).toContain('traces');
});

test('the last point of a long range is the average of its interval, not the latest value', () => {
  for (const host of ['infra_mock_edge_01', 'infra_mock_db_01']) {
    const points = metrics(host, 'range=365d');
    const [before, last] = points.slice(-2);
    expect(last.max!.cpu).toBeGreaterThan(last.cpu);
    expect(Math.abs(last.cpu - before.cpu)).toBeLessThan(10);
  }
});
