import { describe, expect, it } from 'vitest';
import { containerLatency, containerOutage, formatMetricValue } from './containerValues';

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
    expect(formatMetricValue(512 * 1024 ** 2, 'By')).toBe(`512${nb}MiB`);
    expect(formatMetricValue(0.39, '1')).toBe('39%');
    expect(formatMetricValue(12.345, 'ms')).toBe(`12.3${nb}ms`);
    expect(formatMetricValue(7)).toBe('7');
  });
});

// 이름은 알림 문장(백엔드 plain.go)과 문서가 부르는 말과 같다.
it.each([
  ['docker', 'Exited (137) 2 minutes ago (OOMKilled)', '멈춤', 'Exited (137) 2 minutes ago (OOMKilled)'],
  ['docker', 'Dead', '멈춤', 'Dead'],
  ['docker', 'Up 8 minutes (unhealthy)', '상태 확인 실패', 'Up 8 minutes (unhealthy)'],
  ['docker', '컨테이너가 재시작을 반복합니다(15분 동안 6번)', '재시작 반복', '15분 동안 6번'],
  ['docker', 'Up 8 minutes (Paused)', '비정상', 'Up 8 minutes (Paused)'],
  ['docker', undefined, '비정상', undefined],
  ['http', 'dial tcp: refused', '응답 없음', 'dial tcp: refused'],
])('names an outage of a %s check: %s', (checkType, lastError, label, reason) => {
  expect(containerOutage({ checkType, lastError })).toEqual({ label, reason });
});
