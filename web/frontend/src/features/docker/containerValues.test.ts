import { describe, expect, it } from 'vitest';
import { containerEvent, containerLatency, containerOutage, deployEvent, formatMetricValue, withoutOngoingStart } from './containerValues';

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
    expect(formatMetricValue(1.254, '{cpu}')).toBe('1.25코어');
  });
});

// 이름은 알림 문장(백엔드 plain.go)과 문서가 부르는 말과 같다.
it.each([
  ['docker', 'Exited (137) 2 minutes ago (OOMKilled)', '종료됨', 'Exited (137) 2 minutes ago (OOMKilled)'],
  ['docker', 'Dead', '종료됨', 'Dead'],
  ['docker', 'Up 8 minutes (unhealthy)', 'healthcheck 실패', 'Up 8 minutes (unhealthy)'],
  ['docker', '컨테이너가 재시작을 반복합니다(15분 동안 6번)', '재시작 반복', '15분 동안 6번'],
  ['docker', 'Up 8 minutes (Paused)', '비정상', 'Up 8 minutes (Paused)'],
  ['docker', undefined, '비정상', undefined],
  ['http', 'dial tcp: refused', '응답 없음', 'dial tcp: refused'],
  ['http', '컨테이너가 재시작을 반복합니다(15분 동안 6번)', '재시작 반복', '15분 동안 6번'],
])('names an outage of a %s check: %s', (checkType, lastError, label, reason) => {
  expect(containerOutage({ checkType, lastError })).toEqual({ label, reason });
});

// 메시지는 Collector(agent.go)가 보내는 그대로다. 이미 저장된 기록도 같은 모양이다.
it.each([
  ['alert_sent', 'payment-worker is down (Exited (137) 2 minutes ago (OOMKilled))', '장애 시작', '종료됨: Exited (137) (OOMKilled)'],
  ['alert_sent', 'web is down (Exited (1) About a minute ago)', '장애 시작', '종료됨: Exited (1)'],
  ['alert_sent', 'web is down (Exited (0) Less than a second ago)', '장애 시작', '종료됨: Exited (0)'],
  ['alert_sent', 'sick is down (Up 2 minutes (unhealthy))', '장애 시작', 'healthcheck 실패: Up 2 minutes (unhealthy)'],
  ['alert_sent', 'http://api:8080/health failed: dial tcp: refused', '장애 시작', '응답 없음: dial tcp: refused'],
  ['alert_sent', 'http://api:8080/health returned status 500 in 12ms', '장애 시작', '응답 없음: HTTP 500'],
  ['alert_sent', undefined, '장애 시작', '응답 없음'],
  ['recovery_sent', 'service recovered', '복구', undefined],
])('reads a Collector event as what happened: %s %s', (type, message, label, detail) => {
  expect(containerEvent({ type, message })).toEqual({ label, detail });
});

it.each([
  ['registry.local/api:1.4.1', '배포', 'registry.local/api:1.4.1 → registry.local/api:1.4.2'],
  ['registry.local/api:1.4.2', '재시작', 'registry.local/api:1.4.2'],
])('calls a container that came back a deployment only when its image changed: from %s', (previousImage, label, detail) => {
  const event = { type: 'deploy', message: 'registry.local/api:1.4.2', metadata: { previousImage } };
  expect(deployEvent(event)).toEqual({ label, detail });
  expect(containerEvent(event)).toEqual({ label, detail: 'registry.local/api:1.4.2' });
});

it('reads the host event of a Collector with its own limits', () => {
  expect(containerEvent({ type: 'alert_sent', targetKey: 'host:metrics', message: 'Host resource threshold exceeded:\nhost cpu 91.0% >= 90.0%\nhost disk 95.5% >= 95.0%' }))
    .toEqual({ label: '기준 초과', detail: 'CPU 91.0%(기준 90.0%), 디스크 95.5%(기준 95.0%)' });
});

it('leaves out only the start that the outage card already tells', () => {
  const event = (type: string, minute: number) => ({ id: minute, agentId: 'a', type, time: `2026-12-25T10:${minute}:00Z`, createdAt: '' });
  const incident = (startedAt: string, endedAt?: string) => ({ key: 'k', serviceName: 'k', durationSec: 0, startedAt, endedAt, active: !endedAt });
  const past = incident('2026-12-25T10:10:00Z', '2026-12-25T10:20:00Z');
  const ongoing = incident('2026-12-25T10:50:00Z');
  // 새것부터. 배포가 장애 시작보다 나중이어도 찾는다.
  const events = [event('deploy', 55), event('alert_sent', 49), event('recovery_sent', 20), event('alert_sent', 10)];
  expect(withoutOngoingStart(events, [ongoing, past]).map(({ id }) => id)).toEqual([55, 20, 10]);
  expect(withoutOngoingStart(events, [past])).toEqual(events);
  // 이번 장애의 기록이 아직 오지 않았으면 지난 장애의 것을 빼지 않는다.
  expect(withoutOngoingStart(events.slice(2), [ongoing, past])).toEqual(events.slice(2));
  expect(withoutOngoingStart(events.slice(3), [ongoing, past])).toEqual(events.slice(3));
});
