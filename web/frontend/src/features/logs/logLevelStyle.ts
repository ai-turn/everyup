// 로그 레벨 표현: 행의 레벨 글자(LEVEL_TEXT). 막대·범례의 표지(채움·테두리·옅은 채움·빗금)는 components/charts의 LEVEL_MARK다(DESIGN §1.5).

/**
 * 로그 행의 레벨 토큰 — **채움 없이 색 글자만.**
 *
 * 이전에는 `bg-red-100` 계열 불투명 파스텔 틴트를 깔았는데, 그게 부트스트랩 alert
 * 팔레트 그대로라 제일 흔해 보이는 조합이었다(DESIGN.md §9.3이 다른 자리에서는
 * 이미 금지하던 패턴이고, 배지만 예외였다). 틴트를 빼니 대비도 같이 올랐다 —
 * 라이트 기준 red 5.30→6.47, amber 4.51→5.02, sky 5.17→5.93.
 *
 * 서체도 sans에서 mono로 바꿨다. error/warn/info는 기계가 찍는 토큰이고 같은 표의
 * 시간·메시지 컬럼이 전부 mono인데 레벨만 본문 폰트(가변폭)라, 글자폭이 제각각인 만큼
 * 컬럼이 들쭉날쭉했다. 틴트는 그 들쭉날쭉함을 덮는 역할도 하고 있었다 — mono 고정폭
 * + `w-12`로 컬럼 모양을 잡으면 채움이 필요 없어진다.
 */
export const LEVEL_BASE = 'inline-block shrink-0 w-12 font-mono type-label-sm';

export const LEVEL_TEXT: Record<string, string> = {
  error: 'text-crit-text',
  warn:  'text-attn-text',
  info:  'text-accent',
  debug: 'text-text-muted',
  trace: 'text-text-faint',
};

export const MESSAGE_TEXT: Record<string, string> = {
  error: 'text-text',
  warn: 'text-text',
  info: 'text-text-muted',
  debug: 'text-text-muted',
  trace: 'text-text-muted',
};

