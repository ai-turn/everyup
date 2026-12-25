import { describe, expect, it } from 'vitest';
import { ackDetail, ackLabel, incidentFacts, incidentTone, repeatStatus, repeatSummary, subjectParticle, timelineText } from './ackText';

describe('subjectParticle', () => {
  it.each([
    ['김민준', '이'], ['박지호', '가'], ['admin', '이'], ['토큰 ci-deploy', '가'], ['Mike', '가'], ['ops2', '가'], ['web1', '이'], ['', '이'],
  ])('%s → %s', (name, want) => expect(subjectParticle(name)).toBe(want));
});

describe('incidentFacts', () => {
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  const at = (min: number) => new Date(start.getTime() + min * 60_000);
  it('says how long it has run, when it started, and which rule fired', () => {
    expect(incidentFacts({ startedAt: start.toISOString(), rule: 'CPU 높음' }, at(45).getTime())).toEqual({ elapsed: '45분째', start: '시작 12:00', rule: '규칙 CPU 높음' });
  });
  it('counts a recovered one up to its recovery, and an outage has no rule', () => {
    expect(incidentFacts({ startedAt: start.toISOString(), resolvedAt: at(90).toISOString() }, at(600).getTime())).toEqual({ elapsed: '지속 1시간 30분', start: '시작 12:00' });
  });
});

describe('incidentTone', () => {
  it('takes a breach status from its rule severity', () => {
    expect(incidentTone({ severity: 'critical' })).toEqual({ tone: 'error', label: '장애', pulse: true });
    expect(incidentTone({ severity: 'warning' })).toEqual({ tone: 'warn', label: '확인 필요', pulse: false });
    expect(incidentTone({})).toMatchObject({ tone: 'error' });
    expect(incidentTone({ severity: 'warning', resolvedAt: new Date().toISOString() })).toMatchObject({ tone: 'healthy', label: '복구됨' });
    expect(incidentTone({ severity: 'critical', active: false })).toMatchObject({ tone: 'healthy' });
  });
});

describe('ack text', () => {
  const today = new Date();
  today.setHours(12, 41, 0, 0);
  it('names who and when', () => {
    expect(ackLabel({ by: '김민준', at: today.toISOString(), source: 'screen' })).toBe('김민준이 12:41에 확인');
    expect(ackLabel({ by: '박지호', at: today.toISOString(), source: 'link' })).toBe('박지호가 12:41에 확인');
    expect(ackDetail({ by: '박지호', at: today.toISOString(), source: 'link' })).toBe('12:41, 알림 링크');
  });
  it('adds the date for an earlier day', () => {
    const earlier = new Date(today.getTime() - 3 * 86_400_000);
    expect(ackLabel({ by: '김민준', at: earlier.toISOString(), source: 'screen' })).toMatch(/^김민준이 \d+월 \d+일 12:41에 확인$/);
  });
});

describe('repeat text', () => {
  it('summarises the rule setting', () => {
    expect(repeatSummary(0, 6)).toBe('끔');
    expect(repeatSummary(600, 6)).toBe('확인할 때까지 10분마다, 최대 6회');
    expect(repeatSummary(3600, 0)).toBe('확인할 때까지 1시간마다, 복구될 때까지');
    expect(repeatSummary(5400, 6)).toBe('확인할 때까지 1시간 30분마다, 최대 6회');
  });
  it('reports what was sent and why it stopped', () => {
    expect(repeatStatus({ intervalSec: 600, sent: 2, max: 6 })).toBe('10분마다, 2/6회 보냄');
    expect(repeatStatus({ intervalSec: 600, sent: 1, max: 0, stopped: 'acked' })).toBe('10분마다, 1회 보냄, 확인으로 중지');
  });
});

describe('timelineText', () => {
  const at = new Date().toISOString();
  it('words each kind of event', () => {
    expect(timelineText({ at, kind: 'start', message: 'HTTP 503' })).toEqual({ title: '장애 시작', detail: 'HTTP 503', tone: 'error' });
    expect(timelineText({ at, kind: 'start', message: '메모리 84.6%' }, 'warn')).toEqual({ title: '기준 초과 시작', detail: '메모리 84.6%', tone: 'warn' });
    expect(timelineText({ at, kind: 'alert', rule: '결제 API 다운', channels: ['Slack #ops', 'Telegram 운영방'] }).detail)
      .toBe("Slack #ops, Telegram 운영방 · 규칙 ‘결제 API 다운’");
    expect(timelineText({ at, kind: 'repeat', note: '반복 2/6', channels: ['Slack #ops'], failed: ['Telegram 운영방'] }))
      .toEqual({ title: '반복 알림 2회째', detail: 'Slack #ops · 실패: Telegram 운영방', tone: 'sent' });
    expect(timelineText({ at, kind: 'ack', ack: { by: '박지호', at, source: 'link' } }))
      .toEqual({ title: '박지호가 확인', detail: '알림 링크, 반복 알림 중지', tone: 'healthy' });
    expect(timelineText({ at, kind: 'recovered' }).title).toBe('복구');
    expect(timelineText({ at, kind: 'notice' }).title).toBe('확인 알림 보냄');
    expect(timelineText({ at, kind: 'recovery' }).title).toBe('복구 알림 보냄');
  });
});
