import { describe, expect, it } from 'vitest';
import { curlLine, effectiveScopeLabel, expiryHint, expiryLine, limitedByCreator, oldTokenNote, originalExpiryDays, serversUrl, tokenExpiry } from './tokenDisplay';

const NOW = new Date('2026-12-02T03:00:00Z').getTime();
const inDays = (d: number) => new Date(NOW + d * 86_400_000).toISOString();

describe('tokenExpiry', () => {
  it('says 없음 for a token without expiry', () => {
    expect(tokenExpiry({ expires_at: null }, NOW)).toEqual({ label: '없음', state: 'never' });
  });
  it('warns from 7 days before expiry', () => {
    expect(tokenExpiry({ expires_at: inDays(8) }, NOW).state).toBe('ok');
    expect(tokenExpiry({ expires_at: inDays(7) }, NOW)).toMatchObject({ state: 'soon', detail: '7일 남음' });
    expect(tokenExpiry({ expires_at: inDays(0.5) }, NOW)).toMatchObject({ state: 'soon', detail: '12시간 남음' });
  });
  it('marks a passed expiry', () => {
    expect(tokenExpiry({ expires_at: inDays(-1) }, NOW)).toMatchObject({ state: 'expired', detail: '만료됨' });
    expect(tokenExpiry({ expires_at: inDays(0) }, NOW).state).toBe('expired');
  });
});

describe('expiryLine', () => {
  it('folds the expiry column into one phrase for the one-column list', () => {
    expect(expiryLine({ expires_at: null }, NOW)).toBe('만료 없음');
    expect(expiryLine({ expires_at: inDays(90) }, NOW)).toBe('2027년 3월 2일 만료');
    expect(expiryLine({ expires_at: inDays(3) }, NOW)).toBe('3일 남음');
    expect(expiryLine({ expires_at: inDays(-1) }, NOW)).toBe('만료됨');
  });
});

describe('oldTokenNote', () => {
  it('says when the old token stops, and that making a new one does not stop it', () => {
    const soon = oldTokenNote({ expires_at: inDays(5) }, NOW);
    expect(soon).toContain('바로 끊기지 않고');
    expect(soon).toMatch(/2026년 12월\s7일 \d\d:\d\d에 만료됩니다/);
    expect(oldTokenNote({ expires_at: inDays(-1) }, NOW)).toMatch(/2026년 12월\s1일 \d\d:\d\d에 만료되어 이미 쓸 수 없습니다/);
  });
});

describe('originalExpiryDays', () => {
  const lasted = (days: number) => originalExpiryDays({ created_at: inDays(-10), expires_at: inDays(days - 10) });
  it('keeps the period the token was made with, or the closest choice', () => {
    expect([7, 30, 90, 365].map(lasted)).toEqual([7, 30, 90, 365]);
    expect(lasted(1)).toBe(7);
    expect(lasted(45)).toBe(30);
    expect(lasted(180)).toBe(90);
    expect(lasted(3650)).toBe(365);
    expect(originalExpiryDays({ created_at: inDays(-10), expires_at: null })).toBe(0);
  });
});

describe('effectiveScopeLabel', () => {
  it('shows what the token can do now, not what it was made for', () => {
    expect(effectiveScopeLabel({ scope: 'write', creator_role: 'admin' })).toBe('읽기·쓰기');
    expect(effectiveScopeLabel({ scope: 'write', creator_role: 'viewer' })).toBe('읽기');
    expect(limitedByCreator({ scope: 'write', creator_role: 'viewer' })).toBe(true);
    // 읽기 토큰은 만든 사람의 역할과 상관없이 그대로다.
    expect(limitedByCreator({ scope: 'read', creator_role: 'viewer' })).toBe(false);
  });
});

describe('expiryHint', () => {
  it('names the date, or says the token never expires', () => {
    expect(expiryHint(90, NOW)).toBe('2027년 3월 2일에 만료됩니다.');
    expect(expiryHint(0, NOW)).toBe('폐기하기 전까지 계속 쓸 수 있습니다.');
  });
});

describe('curlLine', () => {
  it('puts the token in a Bearer header against this EveryUp', () => {
    expect(curlLine('eu_abc', serversUrl('https://everyup.acme.dev', '/api/v1')))
      .toBe('curl -H "Authorization: Bearer eu_abc" https://everyup.acme.dev/api/v1/servers');
    expect(serversUrl('https://x.dev', 'https://api.x.dev/api/v1')).toBe('https://api.x.dev/api/v1/servers');
  });

  it('shows a placeholder host in the static demo', () => {
    expect(serversUrl('https://ai-turn.github.io', '/api/v1', true)).toBe('<EveryUp 주소>/api/v1/servers');
  });
});
