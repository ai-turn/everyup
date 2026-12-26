import { ALLOW_PRIVATE_HOWTO, targetNotFound } from '../../utils/addressErrors';

// 발송 실패 원문(alerter의 Go 오류, 영어)을 한국어 한 문장으로 바꾼다(L14). 모르는 원문은 그대로 둔다.
// 원문은 화면에서 툴팁으로 남긴다 — 채널 쪽에 문의할 때 필요하다.
// 문장마다 할 일을 붙인다: 무엇이 틀렸는지만 말하면 다음에 무엇을 고칠지 알 수 없었다(alerts#21).
const RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/returned status (401|403)\b/i, (m) => `채널이 인증을 거절했습니다(HTTP ${m[1]}). 채널 설정의 토큰이나 주소를 확인하세요`],
  [/returned status 404\b/i, () => '채널 주소를 찾을 수 없습니다(HTTP 404). 채널 설정의 주소를 확인하세요'],
  [/returned status 429\b/i, () => '채널이 요청이 많다며 거절했습니다(HTTP 429). 알림이 몰리지 않는지 확인하세요'],
  [/returned status (\d{3})/i, (m) => `채널이 HTTP ${m[1]} 오류로 거절했습니다. 채널 쪽 상태를 확인하세요`],
  // 업타임·채널 저장의 같은 오류(utils/errors.ts PRIVATE_TARGET_BLOCKED)와 같은 안내다.
  [/private address/i, () => `내부 주소라 보내지 않았습니다. ${ALLOW_PRIVATE_HOWTO}`],
  [/metadata address/i, () => '링크 로컬·클라우드 메타데이터 주소라 보내지 않았습니다. 채널 설정의 주소를 바꾸세요'],
  [/failed to resolve hostname '|lookup \S+(?: on \S+)?: no such host/i, (m) => targetNotFound(m.input ?? '') ?? '채널 주소를 찾지 못했습니다. 채널 설정의 주소를 확인하세요'],
  [/timeout|timed out|deadline exceeded/i, () => '채널이 제때 응답하지 않았습니다. 채널 주소와 네트워크를 확인하세요'],
  [/SMTP authentication failed/i, () => '메일 서버 로그인에 실패했습니다. 채널 설정의 사용자 이름과 비밀번호를 확인하세요'],
  [/recipient .* rejected/i, () => '메일 서버가 받는 사람 주소를 거절했습니다. 받는 주소를 확인하세요'],
  [/no such host|connection refused|failed to connect|dial tcp/i, () => '채널 서버에 연결하지 못했습니다. 주소와 EveryUp 서버의 네트워크를 확인하세요'],
  [/is required|invalid .* configuration|unsupported channel type/i, () => '채널 설정이 올바르지 않습니다. 채널을 수정해 빠진 값을 채우세요'],
];

export function describeDeliveryError(raw: string): string {
  for (const [pattern, text] of RULES) {
    const match = raw.match(pattern);
    if (match) return text(match);
  }
  return raw;
}
