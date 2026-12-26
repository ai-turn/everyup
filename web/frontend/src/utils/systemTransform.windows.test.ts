import { expect, it } from 'vitest';
import type { SystemMetricsHistory } from '../services/api';
import { historyToCharts } from './systemTransform';

const captions = (point: object) => historyToCharts({ range: '1h', points: [{ timestamp: new Date().toISOString(), cpu: 1, memUsage: 1, diskUsage: 1, ...point }] } as SystemMetricsHistory)
  .flatMap((chart) => chart.caption?.map(({ text, code }) => [text, code].filter(Boolean).join(' ')) ?? []);

it('names the drive and the page file on Windows and shows no load', () => {
  expect(captions({ diskMount: 'C:', swapUsed: 1024 })).toEqual(['페이지 파일 1.0 KiB', '드라이브 C:']);
});

it('names the mount, swap and load on Linux', () => {
  expect(captions({ diskMount: '/', swapUsed: 0, loadAverage: 0.5 })).toEqual(['load 0.50', '스왑 0 B', '마운트 /']);
});

it('leaves network samples that could not be measured out instead of drawing 0', () => {
  const point = { cpu: 1, memUsage: 1, diskUsage: 1 };
  const [, , , network] = historyToCharts({ range: '1h', points: [
    { ...point, timestamp: new Date(Date.now() - 60_000).toISOString(), netIn: null, netOut: null },
    { ...point, timestamp: new Date().toISOString(), netIn: 2, netOut: 0 },
  ] });
  expect(network.data.map(({ netIn, netOut }) => [netIn, netOut])).toEqual([[undefined, undefined], [2, 0]]);
});
