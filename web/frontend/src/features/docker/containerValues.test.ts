import { describe, expect, it } from 'vitest';
import { containerLatency } from './containerValues';

describe('containerLatency', () => {
  it('rounds Go durations to whole milliseconds', () => {
    expect(containerLatency({ lastLatency: '12.345ms', checkType: 'http' })).toBe('12ms');
    expect(containerLatency({ lastLatency: '1.2s', checkType: 'http' })).toBe('1,200ms');
    expect(containerLatency({ lastLatency: '1m2.5s', checkType: 'tcp' })).toBe('62,500ms');
    expect(containerLatency({ lastLatency: '850µs', checkType: 'tcp' })).toBe('1ms 미만');
  });

  it('has no value for Docker state checks, zero and unreadable input', () => {
    expect(containerLatency({ lastLatency: '0s', checkType: 'docker' })).toBeUndefined();
    expect(containerLatency({ lastLatency: '0s', checkType: 'http' })).toBeUndefined();
    expect(containerLatency({ lastLatency: '', checkType: 'http' })).toBeUndefined();
    expect(containerLatency({ lastLatency: 'soon', checkType: 'http' })).toBeUndefined();
  });
});
