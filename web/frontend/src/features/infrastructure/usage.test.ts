import { describe, expect, it } from 'vitest';
import { infraCollection, peakSeries, peakUsage, usageFill } from './usage';

describe('peakUsage', () => {
  it('sorts hosts without any value last, but keeps a real 0%', () => {
    expect(peakUsage({ cpuUsage: undefined, memoryUsage: undefined, diskUsage: undefined })).toBe(-1);
    expect(peakUsage({ cpuUsage: 0, memoryUsage: undefined, diskUsage: undefined })).toBe(0);
    expect(peakUsage({ cpuUsage: 12, memoryUsage: 64, diskUsage: 30 })).toBe(64);
  });
});

describe('peakSeries', () => {
  it('points the status cause at the chart of the usage over the line, and nowhere when none is', () => {
    expect(peakSeries({ cpuUsage: 67.4, memoryUsage: 72.8, diskUsage: 41 })).toBe('memUsage');
    expect(peakSeries({ cpuUsage: 88, memoryUsage: 72.8, diskUsage: 41 })).toBe('cpu');
    expect(peakSeries({ cpuUsage: 12, memoryUsage: 30, diskUsage: 91 })).toBe('diskUsage');
    expect(peakSeries({ cpuUsage: 12, memoryUsage: 69.9, diskUsage: undefined })).toBeUndefined();
  });
});

describe('infraCollection', () => {
  it('waits for a host that never reported and marks an old report as delayed', () => {
    expect(infraCollection({ lastSeenAt: undefined })).toBe('waiting');
    expect(infraCollection({ lastSeenAt: new Date().toISOString() })).toBe('collecting');
    expect(infraCollection({ lastSeenAt: '2020-01-01T00:00:00Z' })).toBe('delayed');
  });
});

// 사용률 기준은 70% 하나다. 85% 빨강 단계는 없앴다: 사용률은 장애가 아니다(DESIGN §5.4).
describe('usageFill', () => {
  it('turns attention at 70% and never turns crit', () => {
    expect(usageFill(69.9)).toBe('bg-fill-neutral');
    expect(usageFill(70)).toBe('bg-attn');
    expect(usageFill(99)).toBe('bg-attn');
  });
});
