import { expect, it } from 'vitest';
import type { DiskForecast, SystemMetricsHistory } from '../services/api';
import { diskForecastText, historyToCharts } from './systemTransform';

const GB = 1024 ** 3;
const forecast: DiskForecast = { mount: '/data', percent: 86.2, bytesPerHour: 2.4 * GB, hoursLeft: 5.2 };
const plain = (text: string) => text.replace(/\u00a0/g, ' ');
const diskChart = (history: Partial<SystemMetricsHistory>) => historyToCharts({
  range: '6h', points: [{ timestamp: new Date().toISOString(), cpu: 1, memUsage: 1, diskUsage: 88, diskMount: '/' }], ...history,
} as SystemMetricsHistory).find(({ title }) => title === '디스크')!;

it('says when a disk is full in the words of the alert', () => {
  expect(plain(diskForecastText(forecast))).toBe('/data 86.2%, 약 5시간 뒤 가득 참(시간당 2.4 GB 증가)');
  expect(plain(diskForecastText({ ...forecast, hoursLeft: 0.4, bytesPerHour: 300 * 1024 ** 2 }, '/data'))).toBe('1시간 안에 가득 참(시간당 300 MB 증가)');
  expect(plain(diskForecastText({ ...forecast, mount: '', hoursLeft: 71 }))).toBe('약 3일 뒤 가득 참(시간당 2.4 GB 증가)');
});

it('warns on the disk card only when a disk is about to be full', () => {
  expect(diskChart({}).caption?.map(({ text }) => text)).toEqual(['마운트']);
  expect(diskChart({ diskForecasts: [forecast] }).caption?.slice(-1)[0]).toMatchObject({ warning: true });
});

it('draws the disk that was asked for instead of the fullest one', () => {
  const chart = diskChart({ diskForecasts: [forecast], disk: { mount: '/data', points: [{ timestamp: new Date().toISOString(), usage: 86.24 }] } });
  expect(chart.data.map((row) => row.diskUsage)).toEqual([86.2]);
  expect(chart.caption?.[0]).toEqual({ text: '마운트', code: '/data' });
  expect(chart.caption?.slice(-1)[0].text).not.toContain('/data');
});
