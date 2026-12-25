import { expect, it } from 'vitest';
import { passwordError } from './passwordRule';

it('accepts 8 characters up to the 72 bytes the server hashes', () => {
  expect(passwordError('1234567', '새 비밀번호')).toBe('새 비밀번호를 8자 이상 입력하세요');
  expect(passwordError('a'.repeat(72))).toBeUndefined();
  expect(passwordError('가'.repeat(24))).toBeUndefined();
  expect(passwordError('a'.repeat(73))).toBe('영문 72자, 한글 24자 이하로 입력하세요');
  expect(passwordError('가'.repeat(25))).toBe('영문 72자, 한글 24자 이하로 입력하세요');
});
