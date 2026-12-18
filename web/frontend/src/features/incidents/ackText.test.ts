import { describe, expect, it } from 'vitest';
import { ackDetail, ackLabel, ackPageTitle, repeatStatus, repeatSummary, subjectParticle, timelineText } from './ackText';

describe('subjectParticle', () => {
  it.each([
    ['김민준', '이'], ['박지호', '가'], ['admin', '이'], ['토큰 ci-deploy', '가'], ['Mike', '가'], ['ops2', '가'], ['web1', '이'], ['', '이'],
  ])('%s → %s', (name, want) => expect(subjectParticle(name)).toBe(want));
});

describe('ackPageTitle', () => {
  const at = new Date();
  at.setHours(12, 41, 0, 0);
  const ack = { by: '김민준', at: at.toISOString(), source: 'link' as const };
  it('puts the target first', () => {
    expect(ackPageTitle({ targetName: 'Checkout API' }, false)).toBe('Checkout API 장애를 확인하기 전입니다');
    expect(ackPageTitle({ targetName: 'Checkout API', ack }, true)).toBe('Checkout API 장애를 확인했습니다');
    expect(ackPageTitle({ targetName: 'Checkout API', ack }, false)).toBe('Checkout API 장애는 김민준이 12:41에 확인했습니다');
    expect(ackPageTitle({ targetName: 'Checkout API', ack, resolvedAt: at.toISOString() }, false)).toBe('Checkout API 장애는 이미 복구되었습니다');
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
    expect(repeatSummary(5400, 6)).toBe('확인할 때까지 90분마다, 최대 6회');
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
    expect(timelineText({ at, kind: 'alert', rule: '결제 API 다운', channels: ['Slack #ops', 'Telegram 운영방'] }).detail)
      .toBe("Slack #ops, Telegram 운영방 · 규칙 ‘결제 API 다운’");
    expect(timelineText({ at, kind: 'repeat', note: '반복 2/6', channels: ['Slack #ops'], failed: ['Telegram 운영방'] }))
      .toEqual({ title: '반복 알림 2회째', detail: 'Slack #ops · 실패: Telegram 운영방', tone: 'idle' });
    expect(timelineText({ at, kind: 'ack', ack: { by: '박지호', at, source: 'link' } }))
      .toEqual({ title: '박지호가 확인', detail: '알림 링크, 반복 알림 중지', tone: 'healthy' });
    expect(timelineText({ at, kind: 'recovered' }).title).toBe('복구');
    expect(timelineText({ at, kind: 'notice' }).title).toBe('확인 알림 보냄');
    expect(timelineText({ at, kind: 'recovery' }).title).toBe('복구 알림 보냄');
  });
});
