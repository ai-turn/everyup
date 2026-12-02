// 발송 실패 원문(alerter의 Go 오류, 영어)을 한국어 한 문장으로 바꾼다(L14). 모르는 원문은 그대로 둔다.
// 원문은 화면에서 툴팁으로 남긴다 — 채널 쪽에 문의할 때 필요하다.
const RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/returned status (401|403)\b/i, (m) => `채널이 인증을 거절했습니다(HTTP ${m[1]}). 토큰이나 주소를 확인하세요`],
  [/returned status 404\b/i, () => '채널 주소를 찾을 수 없습니다(HTTP 404)'],
  [/returned status 429\b/i, () => '채널이 요청이 많다며 거절했습니다(HTTP 429)'],
  [/returned status (\d{3})/i, (m) => `채널이 HTTP ${m[1]} 오류로 거절했습니다`],
  [/private address|metadata address/i, () => '내부 주소라 보내지 않았습니다(EVERYUP_ALLOW_PRIVATE_NETWORKS)'],
  [/timeout|timed out|deadline exceeded/i, () => '채널이 제때 응답하지 않았습니다'],
  [/SMTP authentication failed/i, () => '메일 서버 로그인에 실패했습니다'],
  [/recipient .* rejected/i, () => '메일 서버가 받는 사람 주소를 거절했습니다'],
  [/no such host|connection refused|failed to connect|dial tcp/i, () => '채널 서버에 연결하지 못했습니다'],
  [/is required|invalid .* configuration|unsupported channel type/i, () => '채널 설정이 올바르지 않습니다'],
];

export function describeDeliveryError(raw: string): string {
  for (const [pattern, text] of RULES) {
    const match = raw.match(pattern);
    if (match) return text(match);
  }
  return raw;
}
