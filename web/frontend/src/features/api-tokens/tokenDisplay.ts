import type { ApiToken, ApiTokenScope } from '../../services/api/apiTokens';

export const API_TOKENS_PATH = '/settings/api-tokens';

/** 만들기 창의 처음 값. `같은 설정으로 다시 만들기`는 이름·범위를 채워 연다. */
export interface TokenDraft { name: string; scope: ApiTokenScope }
export const EMPTY_TOKEN: TokenDraft = { name: '', scope: 'read' };

export const SCOPE_LABEL: Record<ApiTokenScope, string> = { read: '읽기', write: '읽기·쓰기' };

export const SCOPE_DESCRIPTION: Record<ApiTokenScope, string> = {
  read: '서버·모니터·장애·로그를 조회합니다. 대시보드·리포트 스크립트에 맞습니다.',
  write: '모니터·알림 규칙·점검 시간을 만들고 바꿉니다. 사용자·토큰·감사 로그는 다루지 못합니다.',
};

/** 만료 선택지. 0은 만료 없음. 기본은 90일. */
export const EXPIRY_OPTIONS = [
  { days: 7, label: '7일' },
  { days: 30, label: '30일' },
  { days: 90, label: '90일' },
  { days: 365, label: '1년' },
  { days: 0, label: '없음' },
] as const;
export const DEFAULT_EXPIRY_DAYS = 90;

/** 만료 7일 전부터 목록에서 알린다. */
const SOON_MS = 7 * 86_400_000;

const dateFormat = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
export const formatDate = (at: string | Date) => dateFormat.format(new Date(at));

/** 만들기 창의 만료 안내. */
export function expiryHint(days: number, now = Date.now()): string {
  if (days === 0) return '만료되지 않습니다. 폐기하기 전까지 유효합니다.';
  return `${formatDate(new Date(now + days * 86_400_000))}에 만료됩니다.`;
}

/** 목록의 만료 칸: 날짜와, 7일 안이면 남은 날(attn), 지났으면 `만료됨`(crit). */
export function tokenExpiry(token: Pick<ApiToken, 'expires_at'>, now = Date.now()): { label: string; state: 'never' | 'ok' | 'soon' | 'expired'; detail?: string } {
  if (!token.expires_at) return { label: '없음', state: 'never' };
  const left = new Date(token.expires_at).getTime() - now;
  const label = formatDate(token.expires_at);
  if (left <= 0) return { label, state: 'expired', detail: '만료됨' };
  if (left <= SOON_MS) {
    const days = Math.ceil(left / 86_400_000);
    return { label, state: 'soon', detail: days <= 1 ? '하루 안에 만료' : `${days}일 남음` };
  }
  return { label, state: 'ok' };
}

export const isExpired = (token: Pick<ApiToken, 'expires_at'>, now = Date.now()) => tokenExpiry(token, now).state === 'expired';

/** 바로 써 볼 curl 한 줄. 주소는 지금 보고 있는 EveryUp(브라우저 주소)의 API 경로다. */
export function curlLine(secret: string, origin: string, apiBase: string): string {
  return `curl -H "Authorization: Bearer ${secret}" ${new URL(`${apiBase}/servers`, origin).href}`;
}
