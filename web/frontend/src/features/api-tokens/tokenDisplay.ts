import type { ApiToken, ApiTokenScope } from '../../services/api/apiTokens';
import { formatLongDate, formatLongDateTime } from '../../utils/incidentFormat';
import { lastLoginLabel, remainingLabel } from '../users/userDisplay';

export const API_TOKENS_PATH = '/settings/api-tokens';

/** 만들기 창의 처음 값. `같은 설정으로 다시 만들기`는 이름·범위를 채워 연다. */
export interface TokenDraft { name: string; scope: ApiTokenScope }
export const EMPTY_TOKEN: TokenDraft = { name: '', scope: 'read' };

export const SCOPE_LABEL: Record<ApiTokenScope, string> = { read: '읽기', write: '읽기·쓰기' };

// 범위 설명의 단일 출처(만들기 창). 한 구절만 쓰고, 나머지 규칙(만든 사람의 지금 역할까지만 된다)은 문서에 둔다.
// 서버(middleware/jwtauth.go tokenGuard)는 어느 범위든 사용자·토큰·감사 로그를 막는다.
export const SCOPE_DESCRIPTION: Record<ApiTokenScope, string> = {
  read: '사용자·API 토큰·감사 로그를 뺀 조회',
  write: '사용자·API 토큰·감사 로그를 뺀 조회와 추가·수정·삭제',
};

/**
 * 쓰기 토큰인데 읽기만 된다: 토큰은 만든 사람의 지금 역할을 넘지 못한다(서버의 tokenGuard). 목록의 범위는 실제로 되는 일을 보인다.
 */
export const limitedByCreator = (token: Pick<ApiToken, 'scope' | 'creator_role'>) => token.scope === 'write' && token.creator_role !== 'admin';
export const LIMITED_BY_CREATOR = '만든 사람이 읽기 전용';
export const effectiveScopeLabel = (token: Pick<ApiToken, 'scope' | 'creator_role'>) => SCOPE_LABEL[limitedByCreator(token) ? 'read' : token.scope];

/** 한 번도 쓰지 않은 토큰의 마지막 사용. 목록의 열, 좁은 폭의 접은 줄, 폐기 확인이 같은 말을 쓴다. */
export const NEVER_USED = '사용 전';
/** 마지막 사용: `3분 전`(하루 안) 또는 날짜, 쓰지 않았으면 `사용 전`. */
export const lastUsedLabel = (token: Pick<ApiToken, 'last_used_at'>) => (token.last_used_at ? lastLoginLabel(token.last_used_at) : NEVER_USED);

/** 만료 선택지. 0은 만료 없음. 기본은 90일. */
export const EXPIRY_OPTIONS = [
  { days: 7, label: '7일' },
  { days: 30, label: '30일' },
  { days: 90, label: '90일' },
  { days: 365, label: '1년' },
  { days: 0, label: '없음' },
] as const;
export const DEFAULT_EXPIRY_DAYS = 90;

/** 다시 만들기의 처음 만료: 원래 토큰의 기간. 같은 선택지가 없으면(API로 만든 토큰) 가장 가까운 것이다. */
export function originalExpiryDays(token: Pick<ApiToken, 'created_at' | 'expires_at'>): number {
  if (!token.expires_at) return 0;
  const days = (new Date(token.expires_at).getTime() - new Date(token.created_at).getTime()) / 86_400_000;
  return EXPIRY_OPTIONS.filter((o) => o.days > 0).reduce((best, o) => (Math.abs(o.days - days) < Math.abs(best.days - days) ? o : best)).days;
}

/** 만료 7일 전부터 목록에서 알린다. */
const SOON_MS = 7 * 86_400_000;

/** 다시 만들기 창의 첫 문장: 기존 토큰이 언제 끊기는지. 새로 만들어도 기존 토큰은 폐기되지 않는다. */
export function oldTokenNote(token: Pick<ApiToken, 'expires_at'>, now = Date.now()): string {
  if (!token.expires_at) return '기존 토큰은 폐기하기 전까지 계속 쓸 수 있습니다.';
  const at = formatLongDateTime(token.expires_at);
  return isExpired(token, now)
    ? `기존 토큰은 ${at}에 만료되어 이미 쓸 수 없습니다.`
    : `새 토큰을 만들어도 기존 토큰은 바로 끊기지 않고 ${at}에 만료됩니다. 그 전에 새 토큰으로 바꾸세요.`;
}

/** 만들기 창의 만료 안내. */
export function expiryHint(days: number, now = Date.now()): string {
  if (days === 0) return '폐기하기 전까지 계속 쓸 수 있습니다.';
  return `${formatLongDate(new Date(now + days * 86_400_000))}에 만료됩니다.`;
}

/** 목록의 만료 칸: 날짜와, 7일 안이면 남은 시간(attn), 지났으면 `만료됨`(중립). 색은 `EXPIRY_TEXT`(userDisplay)다. */
export function tokenExpiry(token: Pick<ApiToken, 'expires_at'>, now = Date.now()): { label: string; state: 'never' | 'ok' | 'soon' | 'expired'; detail?: string } {
  if (!token.expires_at) return { label: '없음', state: 'never' };
  const left = new Date(token.expires_at).getTime() - now;
  const label = formatLongDate(token.expires_at);
  if (left <= 0) return { label, state: 'expired', detail: '만료됨' };
  // 초대 링크와 같은 남은 시간 문구(`3일 남음`, `5시간 남음`)다.
  if (left <= SOON_MS) return { label, state: 'soon', detail: remainingLabel(token.expires_at, now) };
  return { label, state: 'ok' };
}

/** 1열 목록(휴대폰)의 접은 만료 줄: 만료 열이 숨으므로 날짜와 상태를 한 덩어리로 쓴다. 곧 만료면 남은 시간, 지났으면 `만료됨`. */
export function expiryLine(token: Pick<ApiToken, 'expires_at'>, now = Date.now()): string {
  const e = tokenExpiry(token, now);
  if (e.state === 'never') return '만료 없음';
  return e.detail ?? `${e.label} 만료`;
}

export const isExpired = (token: Pick<ApiToken, 'expires_at'>, now = Date.now()) => tokenExpiry(token, now).state === 'expired';

/**
 * 예시 명령의 서버 목록 주소. 지금 보고 있는 EveryUp(브라우저 주소)의 API 경로다.
 * 공개 데모는 정적 호스트라 그 주소로 부르면 404가 나서, 바꿔 넣을 자리(`<EveryUp 주소>`)를 보인다.
 */
export function serversUrl(origin: string, apiBase: string, demo = false): string {
  if (demo) return `<EveryUp 주소>${apiBase.startsWith('/') ? apiBase : '/api/v1'}/servers`;
  return new URL(`${apiBase}/servers`, origin).href;
}

/** 바로 써 볼 curl 한 줄. */
export function curlLine(token: string, url: string): string {
  return `curl -H "Authorization: Bearer ${token}" ${url}`;
}
