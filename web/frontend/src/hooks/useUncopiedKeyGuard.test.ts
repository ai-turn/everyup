import { describe, expect, it } from 'vitest';
import { objectParticle } from './useUncopiedKeyGuard';

describe('objectParticle', () => {
  it('picks 을 after a final consonant and 를 otherwise, reading Latin endings as 키', () => {
    expect(objectParticle('토큰')).toBe('을');
    expect(objectParticle('임시 비밀번호')).toBe('를');
    expect(objectParticle('초대 링크')).toBe('를');
    expect(objectParticle('API Key')).toBe('를');
  });
});
