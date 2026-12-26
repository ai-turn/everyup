import { describe, expect, it } from 'vitest';
import type { TeamUser } from '../../services/api/users';
import { hasOpenLink, lastLoginLabel, linkCopy, loginInfoCopy, remainingLabel, roleLabel, userStatus } from './userDisplay';

const now = Date.parse('2026-12-02T12:00:00Z');
const hoursFromNow = (h: number) => new Date(now + h * 3_600_000).toISOString();
const user = (over: Partial<TeamUser>): TeamUser => ({
  id: 1, username: 'a@example.com', name: 'A', role: 'viewer', status: 'active', must_change_password: false,
  last_login_at: null, created_at: hoursFromNow(-100), ...over,
});

describe('userDisplay', () => {
  it('reads unknown roles as read-only, like the server', () => {
    expect(roleLabel('admin')).toBe('관리자');
    expect(roleLabel('viewer')).toBe('읽기 전용');
    expect(roleLabel('owner')).toBe('읽기 전용');
    expect(roleLabel(undefined)).toBe('읽기 전용');
  });

  it('counts the invite window down in days, then hours', () => {
    expect(remainingLabel(hoursFromNow(72), now)).toBe('3일 남음');
    expect(remainingLabel(hoursFromNow(30), now)).toBe('1일 남음');
    expect(remainingLabel(hoursFromNow(5.2), now)).toBe('5시간 남음');
    expect(remainingLabel(hoursFromNow(71.99), now)).toBe('3일 남음');
    expect(remainingLabel(hoursFromNow(0.2), now)).toBe('1시간 미만 남음');
    expect(remainingLabel(hoursFromNow(-1), now)).toBe('만료됨');
  });

  it('maps each account state to a shape and label', () => {
    expect(userStatus(user({ status: 'invited', invite_expires_at: hoursFromNow(48) }), now)).toEqual({ tone: 'idle', label: '초대됨', detail: '2일 남음' });
    expect(userStatus(user({ status: 'invited', invite_expires_at: null }), now).detail).toBe('링크 만료됨');
    expect(userStatus(user({ status: 'pending' }), now).label).toBe('첫 로그인 전');
    // 비활성 계정은 장애가 아니라 중립이다. 만료 덧붙임은 곧 만료면 attn, 지났으면 중립.
    expect(userStatus(user({ status: 'disabled' }), now).tone).toBe('idle');
    expect(userStatus(user({ status: 'invited', invite_expires_at: hoursFromNow(5) }), now).expiry).toBe('soon');
    expect(userStatus(user({ status: 'invited', invite_expires_at: hoursFromNow(-1) }), now)).toMatchObject({ detail: '링크 만료됨', expiry: 'expired' });
    expect(userStatus(user({}), now)).toEqual({ label: '활성' }); // 평범한 상태에는 모양이 없다
  });

  it('knows whether a link already sent would be cut off', () => {
    expect(hasOpenLink(user({ status: 'invited', invite_expires_at: hoursFromNow(5) }), now)).toBe(true);
    expect(hasOpenLink(user({ status: 'invited', invite_expires_at: hoursFromNow(-1) }), now)).toBe(false);
    expect(hasOpenLink(user({ reset_expires_at: hoursFromNow(5) }), now)).toBe(true);
    expect(hasOpenLink(user({ reset_expires_at: hoursFromNow(-1) }), now)).toBe(false);
    expect(hasOpenLink(user({}), now)).toBe(false);
  });

  it('copies the address, login ID and temporary password together', () => {
    const result = { user: user({}), temporary_password: 'tmp-pw', login_url: '' };
    expect(loginInfoCopy(result, 'http://localhost:3001/')).toMatchObject({
      text: '접속 주소: http://localhost:3001/\n로그인 ID: a@example.com\n임시 비밀번호: tmp-pw', localOnly: true,
    });
    expect(loginInfoCopy({ ...result, login_url: 'https://up.acme.dev' }, 'http://localhost:3001/')).toMatchObject({
      text: expect.stringContaining('접속 주소: https://up.acme.dev\n'), localOnly: false,
    });
  });

  it('shows recent logins as ago and older ones as a date', () => {
    expect(lastLoginLabel(null, now)).toBe('-');
    expect(lastLoginLabel(hoursFromNow(-3), now)).toBe('3시간 전');
    expect(lastLoginLabel(new Date(now - 30_000).toISOString(), now)).toBe('30초 전');
    expect(lastLoginLabel(hoursFromNow(-24 * 4), now)).toMatch(/11월 \d+일/);
  });

  const link = { kind: 'invite', path: '/invite/abc', url: '', expires_at: '' } as const;
  it('hands over the configured public address, whatever address the admin is on', () => {
    expect(linkCopy({ ...link, url: 'https://up.acme.dev/invite/abc' }, 'http://localhost:3001/'))
      .toEqual({ text: 'https://up.acme.dev/invite/abc', noun: '초대 링크', label: '링크 복사', localOnly: false });
  });

  it('puts the address the admin has open in front of a bare path, keeping a sub-path', () => {
    expect(linkCopy(link, 'http://10.0.4.2:3001/')).toMatchObject({ text: 'http://10.0.4.2:3001/invite/abc', localOnly: false });
    expect(linkCopy({ ...link, kind: 'reset', path: '/reset/y' }, 'https://acme.dev/up/')).toMatchObject({ text: 'https://acme.dev/up/reset/y', noun: '재설정 링크' });
  });

  it('flags an address nobody else can open', () => {
    for (const host of ['localhost:3001', 'app.localhost', '127.0.0.1', '127.1.2.3:80', '[::1]:3001', '0.0.0.0:3001']) expect(linkCopy(link, `http://${host}/`).localOnly, host).toBe(true);
    for (const host of ['10.0.4.2', 'localhost.acme.dev', 'monitor']) expect(linkCopy(link, `http://${host}/`).localOnly, host).toBe(false);
  });
});
