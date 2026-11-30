import { describe, expect, it } from 'vitest';
import { infraCollection, peakUsage, usageLevel } from './usage';

describe('usageLevel', () => {
  it('colors from 70% and 85% inclusive', () => {
    expect([69.9, 70, 84.9, 85, 100].map(usageLevel)).toEqual(['normal', 'warning', 'warning', 'critical', 'critical']);
  });
});

describe('peakUsage', () => {
  it('sorts hosts without any value last, but keeps a real 0%', () => {
    expect(peakUsage({ cpuUsage: undefined, memoryUsage: undefined, diskUsage: undefined })).toBe(-1);
    expect(peakUsage({ cpuUsage: 0, memoryUsage: undefined, diskUsage: undefined })).toBe(0);
    expect(peakUsage({ cpuUsage: 12, memoryUsage: 64, diskUsage: 30 })).toBe(64);
  });
});

describe('infraCollection', () => {
  it('waits for a host that never reported and marks an old report as delayed', () => {
    expect(infraCollection({ lastSeenAt: undefined })).toBe('waiting');
    expect(infraCollection({ lastSeenAt: new Date().toISOString() })).toBe('collecting');
    expect(infraCollection({ lastSeenAt: '2020-01-01T00:00:00Z' })).toBe('delayed');
  });
});
