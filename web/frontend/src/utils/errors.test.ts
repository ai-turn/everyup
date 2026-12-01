import { expect, test } from 'vitest';
import { ApiError, getErrorMessage } from './errors';

test('error messages never show raw server or browser text', () => {
  expect(getErrorMessage(new ApiError('server not found', 'NOT_FOUND', 404))).toBe('요청한 항목을 찾을 수 없습니다.');
  expect(getErrorMessage(new ApiError('upstream exploded', 'SOME_NEW_CODE', 503))).toBe('서버 오류가 발생했습니다. 잠시 후 다시 시도하세요.');
  expect(getErrorMessage(new ApiError('HTTP Error: 502', 'UNKNOWN_ERROR', 502))).toBe('서버 오류가 발생했습니다. 잠시 후 다시 시도하세요.');
  expect(getErrorMessage(new ApiError('bad thing', 'SOME_NEW_CODE', 400))).toBe('알 수 없는 오류가 발생했습니다.');
  expect(getErrorMessage(new TypeError('Failed to fetch'))).toBe('서버에 연결하지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도하세요.');
  expect(getErrorMessage(new Error('Cannot read properties of undefined'))).toBe('알 수 없는 오류가 발생했습니다.');
  // 앱이 직접 쓴 한국어 문구는 그대로 둔다.
  expect(getErrorMessage(new Error('Docker 환경을 찾을 수 없습니다'))).toBe('Docker 환경을 찾을 수 없습니다');
});
