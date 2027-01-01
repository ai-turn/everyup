import { expect, test } from 'vitest';
import type { SystemInfo, SystemMetricsHistory } from '../services/api';
import { historyToCharts } from './systemTransform';

test('a long range keeps the current value off its line of averages', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  const points = [2, 1].map((hours) => ({ timestamp: new Date(now - hours * 3_600_000).toISOString(), cpu: 40, memUsage: 50, diskUsage: 60, netIn: 1, netOut: 1, max: { cpu: 55, memUsage: 51, diskUsage: 60 } }));
  const info = { cpu: { usage: 90, cores: 8 }, memory: { usage: 50 }, disk: { usage: 60 }, network: { in: 1, out: 1 } } as SystemInfo;
  const cpu = historyToCharts({ range: '30d', points } as unknown as SystemMetricsHistory, info, '30d', now).find((chart) => chart.title === 'CPU')!;
  expect(cpu.data.map((row) => [row.cpu, row.cpuMax])).toEqual([[40, 55], [40, 55]]);
  expect(cpu.now?.cpu).toBe(90);
});
