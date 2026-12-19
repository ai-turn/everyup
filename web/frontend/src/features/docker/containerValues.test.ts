import { describe, expect, it } from 'vitest';
import { containerLatency, formatMetricValue } from './containerValues';

describe('containerLatency', () => {
  it('rounds Go durations to whole milliseconds', () => {
    expect(containerLatency({ lastLatency: '12.345ms', checkType: 'http' })).toBe('12\u00a0ms');
    expect(containerLatency({ lastLatency: '1.2s', checkType: 'http' })).toBe('1,200\u00a0ms');
    expect(containerLatency({ lastLatency: '1m2.5s', checkType: 'tcp' })).toBe('62,500\u00a0ms');
    expect(containerLatency({ lastLatency: '850µs', checkType: 'tcp' })).toBe('1\u00a0ms 미만');
  });

  it('has no value for Docker state checks, zero and unreadable input', () => {
    expect(containerLatency({ lastLatency: '0s', checkType: 'docker' })).toBeUndefined();
    expect(containerLatency({ lastLatency: '0s', checkType: 'http' })).toBeUndefined();
    expect(containerLatency({ lastLatency: '', checkType: 'http' })).toBeUndefined();
    expect(containerLatency({ lastLatency: 'soon', checkType: 'http' })).toBeUndefined();
  });
});

describe('formatMetricValue', () => {
  const nb = String.fromCharCode(160);
  it('uses the chart display unit instead of raw OTel annotations', () => {
    expect(formatMetricValue(20, '{message}')).toBe('20건');
    expect(formatMetricValue(512 * 1024 ** 2, 'By')).toBe(`512.0${nb}MiB`);
    expect(formatMetricValue(0.39, '1')).toBe('39%');
    expect(formatMetricValue(12.345, 'ms')).toBe(`12.35${nb}ms`);
    expect(formatMetricValue(7)).toBe('7');
  });
});
