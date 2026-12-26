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
