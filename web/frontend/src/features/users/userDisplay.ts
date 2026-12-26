import type { StatusTone } from '../../components/common/statusTone';
import type { InviteResult, TeamUser, UserLink, UserRole } from '../../services/api/users';
import { formatAgo, formatIncidentTime } from '../../utils/incidentFormat';
import { isLoopbackHost } from '../services/connectionAddress';

export const ROLE_LABEL: Record<UserRole, string> = { admin: '관리자', viewer: '읽기 전용' };

/** 모르는 값은 읽기 전용으로 읽는다(서버도 admin이 아니면 읽기 전용으로 막는다). */
export const roleLabel = (role: string | undefined) => ROLE_LABEL[role === 'admin' ? 'admin' : 'viewer'];

/** 역할 설명의 단일 출처. 역할을 고르는 자리(초대, 역할 바꾸기)에서만 보인다. */
export const ROLE_DESCRIPTION: Record<UserRole, string> = {
  viewer: '모니터링 화면과 요청·응답 바디를 보고 장애를 확인 처리할 수 있습니다. 설정은 바꿀 수 없습니다.',
  admin: '모든 설정을 바꾸고 사용자와 API 토큰을 관리할 수 있습니다.',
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

/**
 * 목록의 상태 칸: 모양(StatusShape) + 글자 + 덧붙임(초대 남은 시간)과 덧붙임의 만료 상태.
 * 평범한 `활성`에는 모양이 없다: 거의 모든 행에 초록 점이 찍히면 비활성·초대됨 같은 예외가 묻힌다.
 */
export function userStatus(user: TeamUser, now = Date.now()): { tone?: StatusTone; label: string; detail?: string; expiry?: ExpiryState } {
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
      return { label: '활성' };
  }
}

/** 이미 보낸 링크(초대 중이면 초대, 아니면 재설정)가 아직 유효한가. 새로 만들면 그 링크가 끊기므로 먼저 묻는다. */
export function hasOpenLink(user: TeamUser, now = Date.now()): boolean {
  const expires = user.status === 'invited' ? user.invite_expires_at : user.reset_expires_at;
  return Boolean(expires) && new Date(expires!).getTime() > now;
}

/** 하루 안이면 `3시간 전`, 그 전이면 `11월 28일`, 없으면 `-`. */
export function lastLoginLabel(at: string | null, now = Date.now()): string {
  if (!at) return '-';
  return now - new Date(at).getTime() < 86_400_000 ? formatAgo(at, now) : formatIncidentTime(at);
}

/** 이름 첫 글자(아바타). */
export const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase();

const openAppUrl = () => new URL(import.meta.env.BASE_URL, window.location.origin).href;

/**
 * 건넬 링크와 그 이름. EVERYUP_PUBLIC_URL이 있으면 그 주소다. 없으면 서버는 자기 공개 주소를 모르고(요청의 Host는 보낸 쪽이
 * 정하는 값이라 믿지 않는다) 경로만 주므로, 관리자가 지금 열어 둔 주소(`appUrl`: origin + 하위 경로)를 브라우저에서 붙인다.
 * 그 주소가 받는 사람에게도 열리는지는 관리자가 상자의 전체 주소를 보고 판단하고, 이 컴퓨터에서만 열리는 주소는 `localOnly`로 알린다.
 */
export function linkCopy(link: UserLink, appUrl = openAppUrl()) {
  const text = link.url || new URL(link.path.replace(/^\/+/, ''), appUrl).href;
  return { text, noun: link.kind === 'invite' ? '초대 링크' : '재설정 링크', label: '링크 복사', localOnly: isLoopbackHost(new URL(text).hostname) };
}

/** 임시 비밀번호로 초대한 결과. 보이는 세 줄이 그대로 복사된다. 접속 주소는 초대 링크와 같은 규칙이다(linkCopy). */
export function loginInfoCopy({ user, temporary_password, login_url }: InviteResult, appUrl = openAppUrl()) {
  const address = login_url || appUrl;
  return {
    text: `접속 주소: ${address}\n로그인 ID: ${user.username}\n임시 비밀번호: ${temporary_password ?? ''}`,
    noun: '로그인 정보', label: '로그인 정보 복사', localOnly: isLoopbackHost(new URL(address).hostname),
  };
}
