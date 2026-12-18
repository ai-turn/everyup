import { describe, expect, it } from 'vitest';
import type { TeamUser } from '../../services/api/users';
import { lastLoginLabel, linkCopy, linkText, remainingLabel, roleLabel, userStatus } from './userDisplay';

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
    expect(userStatus(user({}), now)).toEqual({ tone: 'healthy', label: '활성' });
  });

  it('shows recent logins as ago and older ones as a date', () => {
    expect(lastLoginLabel(null, now)).toBe('-');
    expect(lastLoginLabel(hoursFromNow(-3), now)).toBe('3시간 전');
    expect(lastLoginLabel(new Date(now - 30_000).toISOString(), now)).toBe('30초 전');
    expect(lastLoginLabel(hoursFromNow(-24 * 4), now)).toMatch(/11월 \d+일/);
  });

  it('falls back to the bare path when no public URL is configured', () => {
    expect(linkText({ kind: 'invite', path: '/invite/abc', url: '', expires_at: '' })).toEqual({ text: '/invite/abc', relative: true });
    expect(linkText({ kind: 'invite', path: '/invite/abc', url: 'https://up.example.com/invite/abc', expires_at: '' }))
      .toEqual({ text: 'https://up.example.com/invite/abc', relative: false });
  });

  it('names the copy button after what is shown: the link, or only its path without a public URL', () => {
    const expires_at = hoursFromNow(72);
    expect(linkCopy({ kind: 'invite', url: 'https://up.acme.dev/invite/x', path: '/invite/x', expires_at }))
      .toMatchObject({ text: 'https://up.acme.dev/invite/x', noun: '초대 링크', label: '링크 복사' });
    expect(linkCopy({ kind: 'reset', url: '', path: '/reset/y', expires_at }))
      .toMatchObject({ text: '/reset/y', noun: '재설정 링크', label: '경로 복사' });
  });
});
