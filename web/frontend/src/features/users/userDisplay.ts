import type { StatusTone } from '../../components/common/statusTone';
import type { TeamUser, UserLink, UserRole } from '../../services/api/users';
import { formatIncidentTime } from '../../utils/incidentFormat';

export const ROLE_LABEL: Record<UserRole, string> = { admin: '관리자', viewer: '읽기 전용' };

/** 모르는 값은 읽기 전용으로 읽는다(서버도 admin이 아니면 읽기 전용으로 막는다). */
export const roleLabel = (role: string | undefined) => ROLE_LABEL[role === 'admin' ? 'admin' : 'viewer'];

export const ROLE_DESCRIPTION: Record<UserRole, string> = {
  viewer: '모든 화면을 보고 장애를 확인할 수 있습니다. 설정은 바꾸지 못합니다.',
  admin: '사용자와 알림 규칙을 포함한 모든 설정을 바꿀 수 있습니다.',
};

/** 72시간 → `3일 남음`, 5시간 → `5시간 남음`, 지났으면 `만료됨`. */
export function remainingLabel(expiresAt: string, now = Date.now()): string {
  const left = new Date(expiresAt).getTime() - now;
  if (left <= 0) return '만료됨';
  // 막 만든 72시간 링크가 `2일 남음`으로 보이지 않게 시간 단위로 반올림한다.
  const hours = Math.round(left / 3_600_000);
  if (hours >= 24) return `${Math.floor(hours / 24)}일 남음`;
  return hours >= 1 ? `${hours}시간 남음` : '1시간 미만 남음';
}

/** 목록의 상태 칸: 모양(StatusShape) + 글자 + 덧붙임(초대 남은 시간). */
export function userStatus(user: TeamUser, now = Date.now()): { tone: StatusTone; label: string; detail?: string } {
  switch (user.status) {
    case 'invited':
      return { tone: 'idle', label: '초대됨', detail: user.invite_expires_at ? remainingLabel(user.invite_expires_at, now) : '링크 만료됨' };
    case 'pending':
      return { tone: 'idle', label: '첫 로그인 전' };
    case 'disabled':
      return { tone: 'error', label: '비활성' };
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
