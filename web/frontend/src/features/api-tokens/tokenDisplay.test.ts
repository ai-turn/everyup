import { describe, expect, it } from 'vitest';
import { curlLine, expiryHint, tokenExpiry } from './tokenDisplay';

const NOW = new Date('2026-12-02T03:00:00Z').getTime();
const inDays = (d: number) => new Date(NOW + d * 86_400_000).toISOString();

describe('tokenExpiry', () => {
  it('says 없음 for a token without expiry', () => {
    expect(tokenExpiry({ expires_at: null }, NOW)).toEqual({ label: '없음', state: 'never' });
  });
  it('warns from 7 days before expiry', () => {
    expect(tokenExpiry({ expires_at: inDays(8) }, NOW).state).toBe('ok');
    expect(tokenExpiry({ expires_at: inDays(7) }, NOW)).toMatchObject({ state: 'soon', detail: '7일 남음' });
    expect(tokenExpiry({ expires_at: inDays(0.5) }, NOW)).toMatchObject({ state: 'soon', detail: '하루 안에 만료' });
  });
  it('marks a passed expiry', () => {
    expect(tokenExpiry({ expires_at: inDays(-1) }, NOW)).toMatchObject({ state: 'expired', detail: '만료됨' });
    expect(tokenExpiry({ expires_at: inDays(0) }, NOW).state).toBe('expired');
  });
});

describe('expiryHint', () => {
  it('names the date, or says the token never expires', () => {
    expect(expiryHint(90, NOW)).toBe('2027년 3월 2일에 만료됩니다.');
    expect(expiryHint(0, NOW)).toBe('만료되지 않습니다. 폐기하기 전까지 유효합니다.');
  });
});

describe('curlLine', () => {
  it('puts the token in a Bearer header against this EveryUp', () => {
    expect(curlLine('eu_abc', 'https://everyup.acme.dev', '/api/v1'))
      .toBe('curl -H "Authorization: Bearer eu_abc" https://everyup.acme.dev/api/v1/servers');
    expect(curlLine('eu_abc', 'https://x.dev', 'https://api.x.dev/api/v1')).toContain(' https://api.x.dev/api/v1/servers');
  });
});
