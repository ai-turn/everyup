import type { StatusTone } from '../../components/common/statusTone';
import type { TeamUser, UserLink, UserRole } from '../../services/api/users';
import { formatIncidentTime } from '../../utils/incidentFormat';

export const ROLE_LABEL: Record<UserRole, string> = { admin: '관리자', viewer: '읽기 전용' };

/** 모르는 값은 읽기 전용으로 읽는다(서버도 admin이 아니면 읽기 전용으로 막는다). */
export const roleLabel = (role: string | undefined) => ROLE_LABEL[role === 'admin' ? 'admin' : 'viewer'];

/** 역할 표(사용자 화면)의 할 수 있는 일·없는 일. 초대 창의 설명(ROLE_DESCRIPTION)과 같은 내용이다. */
export const ROLE_PERMISSIONS: Record<UserRole, { can: string; cannot: string }> = {
  admin: { can: '모든 화면과 설정, 사용자·API 토큰 관리', cannot: '없음' },
  viewer: { can: '모든 화면 보기, 장애 확인, 캡처된 바디 열람(기록됨)', cannot: '추가·수정·삭제, 환경 설정 변경, 사용자·API 토큰 관리' },
};

export const ROLE_DESCRIPTION: Record<UserRole, string> = {
  viewer: '모든 화면을 보고 장애를 확인할 수 있습니다. 추가·수정·삭제, 환경 설정 변경, 사용자·API 토큰 관리는 할 수 없습니다.',
  admin: '사용자·API 토큰 관리를 포함해 모든 화면과 설정을 바꿀 수 있습니다.',
};

/**
 * 만료 덧붙임의 글자색. 곧 만료되면 확인 필요(attn)이고, 이미 만료된 것은 중립이다: 끝난 링크·토큰은 장애가 아니다
 * (2026-12-07 소유자 결정 2). 초대 링크와 API 토큰이 같은 규칙을 쓴다.
 */
export const EXPIRY_TEXT = { soon: 'text-attn-text', expired: 'text-text-muted' } as const;
export type ExpiryState = keyof typeof EXPIRY_TEXT;

/** 초대 링크가 이 시간 안에 만료되면 곧 만료로 본다. 링크는 72시간이라 하루를 남기면 알린다. */
const INVITE_SOON_MS = 86_400_000;

/** 72시간 → `3일 남음`, 5시간 → `5시간 남음`, 지났으면 `만료됨`. */
export function remainingLabel(expiresAt: string, now = Date.now()): string {
  const left = new Date(expiresAt).getTime() - now;
  if (left <= 0) return '만료됨';
  // 막 만든 72시간 링크가 `2일 남음`으로 보이지 않게 시간 단위로 반올림한다.
  const hours = Math.round(left / 3_600_000);
  if (hours >= 24) return `${Math.floor(hours / 24)}일 남음`;
  return hours >= 1 ? `${hours}시간 남음` : '1시간 미만 남음';
}

/** 목록의 상태 칸: 모양(StatusShape) + 글자 + 덧붙임(초대 남은 시간)과 덧붙임의 만료 상태. */
export function userStatus(user: TeamUser, now = Date.now()): { tone: StatusTone; label: string; detail?: string; expiry?: ExpiryState } {
  switch (user.status) {
    case 'invited': {
      const left = user.invite_expires_at ? new Date(user.invite_expires_at).getTime() - now : 0;
      if (left <= 0) return { tone: 'idle', label: '초대됨', detail: '링크 만료됨', expiry: 'expired' };
      return { tone: 'idle', label: '초대됨', detail: remainingLabel(user.invite_expires_at!, now), expiry: left <= INVITE_SOON_MS ? 'soon' : undefined };
    }
    case 'pending':
      return { tone: 'idle', label: '첫 로그인 전' };
    case 'disabled':
      // 관리자가 멈춘 계정은 장애가 아니다. 대기와 같은 중립 모양이다(소유자 결정 2).
      return { tone: 'idle', label: '비활성' };
    default:
      return { tone: 'healthy', label: '활성' };
  }
}

/** 방금, 3분 전, 2시간 전, 4일 전. */
function formatAgo(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}시간 전` : `${Math.floor(hours / 24)}일 전`;
}

/** 하루 안이면 `3시간 전`, 그 전이면 `11월 28일`, 없으면 `-`. */
export function lastLoginLabel(at: string | null, now = Date.now()): string {
  if (!at) return '-';
  const ago = now - new Date(at).getTime();
  return ago < 86_400_000 ? formatAgo(ago) : formatIncidentTime(at);
}

/** 이름 첫 글자(아바타). */
export const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase();

/**
 * 건넬 링크. EVERYUP_PUBLIC_URL이 없으면 서버가 자기 공개 주소를 몰라 경로만 온다. 그때는 경로를 보이고 경고한다
 * (브라우저의 지금 주소는 프록시 뒤의 내부 주소일 수 있어 대신 붙이지 않는다).
 */
export const linkText = (link: UserLink) => ({ text: link.url || link.path, relative: !link.url });
