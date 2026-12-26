import { expect, test } from 'vitest';
import { ApiError, getErrorMessage } from './errors';

test('error messages never show raw server or browser text', () => {
  expect(getErrorMessage(new ApiError('server not found', 'NOT_FOUND', 404))).toBe('요청한 항목을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.');
  expect(getErrorMessage(new ApiError('upstream exploded', 'SOME_NEW_CODE', 503))).toBe('EveryUp 서버에 오류가 생겼습니다. 잠시 후 다시 시도하세요.');
  expect(getErrorMessage(new ApiError('HTTP Error: 502', 'UNKNOWN_ERROR', 502))).toBe('EveryUp 서버에 오류가 생겼습니다. 잠시 후 다시 시도하세요.');
  expect(getErrorMessage(new ApiError('bad thing', 'SOME_NEW_CODE', 400))).toBe('처리하지 못했습니다. 다시 시도해도 같으면 EveryUp 서버 로그를 확인하세요.');
  expect(getErrorMessage(new TypeError('Failed to fetch'))).toBe('EveryUp 서버에 연결하지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도하세요.');
  expect(getErrorMessage(new Error('Cannot read properties of undefined'))).toBe('처리하지 못했습니다. 다시 시도해도 같으면 EveryUp 서버 로그를 확인하세요.');
  // 앱이 직접 쓴 한국어 문구는 그대로 둔다.
  expect(getErrorMessage(new Error('Docker 환경을 찾을 수 없습니다'))).toBe('Docker 환경을 찾을 수 없습니다');
});

test('a failed send says the channel reason when it is known, the generic advice otherwise', () => {
  expect(getErrorMessage(new ApiError('webhook returned status 401', 'SEND_ERROR', 502)))
    .toBe('알림을 보내지 못했습니다. 채널이 인증을 거절했습니다(HTTP 401). 채널 설정의 토큰이나 주소를 확인하세요.');
  expect(getErrorMessage(new ApiError('something odd', 'SEND_ERROR', 502)))
    .toBe('알림을 보내지 못했습니다. 채널 설정을 확인한 뒤 다시 시도하세요.');
});

test('an address the server refused names the host or the file to change', () => {
  expect(getErrorMessage(new ApiError("failed to resolve hostname 'db01': lookup db01: no such host", 'TARGET_NOT_FOUND', 400)))
    .toBe('db01의 주소를 찾지 못했습니다. EveryUp 컨테이너에서 찾을 수 있는 이름인지 확인하거나 IP 주소를 입력하세요.');
  expect(getErrorMessage(new ApiError('10.0.0.5 is a private address', 'PRIVATE_TARGET_BLOCKED', 400)))
    .toMatch(/docker-compose\.yml.*\.env.*EVERYUP_ALLOW_PRIVATE_NETWORKS=true.*docker compose up -d/);
});
