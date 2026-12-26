import { describe, expect, it } from 'vitest';
import { describeDeliveryError } from './deliveryError';

describe('describeDeliveryError', () => {
  it.each([
    ['Webhook delivery timeout', '채널 서버의 응답 시간이 초과되었습니다. 채널 주소와 네트워크를 확인하세요'],
    ['failed to send Slack webhook: context deadline exceeded', '채널 서버의 응답 시간이 초과되었습니다. 채널 주소와 네트워크를 확인하세요'],
    ['Discord webhook returned status 401', '인증에 실패했습니다(HTTP 401). 채널 설정의 토큰이나 주소를 확인하세요'],
    ['Slack webhook returned status 404', '채널 주소를 찾을 수 없습니다(HTTP 404). 채널 설정의 주소를 확인하세요'],
    ['Telegram API returned status 500: Internal', '채널 서버가 HTTP 500 오류를 반환했습니다. 해당 서비스의 상태를 확인하세요'],
    ['failed to connect to SMTP server: dial tcp: lookup smtp.x on 127.0.0.11:53: no such host', 'smtp.x의 주소를 찾지 못했습니다. EveryUp 컨테이너에서 찾을 수 있는 이름인지 확인하거나 IP 주소를 입력하세요'],
    ['10.0.0.5 is a private address (set EVERYUP_ALLOW_PRIVATE_NETWORKS=true to allow)', '내부 주소라 보내지 않았습니다. EveryUp 서버에서 docker-compose.yml과 같은 폴더의 .env에 EVERYUP_ALLOW_PRIVATE_NETWORKS=true를 추가하고 docker compose up -d를 실행하세요'],
    ['dial tcp 10.0.0.9:443: connect: connection refused', '채널 서버에 연결하지 못했습니다. 주소와 EveryUp 서버의 네트워크를 확인하세요'],
    ['SMTP authentication failed: 535', '메일 서버 로그인에 실패했습니다. 채널 설정의 사용자 이름과 비밀번호를 확인하세요'],
  ])('%s', (raw, expected) => {
    expect(describeDeliveryError(raw)).toBe(expected);
  });

  it('keeps an unknown message as is', () => {
    expect(describeDeliveryError('알 수 없는 문제')).toBe('알 수 없는 문제');
  });
});
