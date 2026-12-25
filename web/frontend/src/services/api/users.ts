import { request } from './base';

/** 역할은 둘뿐이다. 읽기 전용은 모든 화면을 보지만 바꾸지 못한다(서버의 RoleGuard가 막는다). */
export type UserRole = 'admin' | 'viewer';
/** invited = 초대 링크를 아직 안 썼다, pending = 임시 비밀번호를 아직 안 바꿨다. */
export type UserStatus = 'active' | 'invited' | 'pending' | 'disabled';

export interface TeamUser {
  id: number;
  /** 로그인 ID(보통 이메일). */
  username: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  must_change_password: boolean;
  last_login_at: string | null;
  invite_expires_at?: string | null;
  /** 아직 쓰지 않은 비밀번호 재설정 링크의 만료 시각. 없으면 그런 링크가 없다. */
  reset_expires_at?: string | null;
  created_at: string;
}

/** 초대·재설정 링크. `url`은 EVERYUP_PUBLIC_URL이 있을 때만 채워진다. */
export interface UserLink {
  kind: 'invite' | 'reset';
  path: string;
  url: string;
  expires_at: string;
}

export interface InviteInput {
  name: string;
  username: string;
  role: UserRole;
  method: 'link' | 'password';
}

export interface InviteResult {
  user: TeamUser;
  link?: UserLink;
  temporary_password?: string;
  /** 임시 비밀번호와 함께 건넬 접속 주소. 링크의 `url`처럼 EVERYUP_PUBLIC_URL이 있을 때만 채워진다. */
  login_url?: string;
}

/** 로그인·/auth/me가 돌려주는 지금 사용자. `admins`는 읽기 전용 계정에만 온다(누구에게 요청할지). */
export interface SessionUser {
  user_id: number;
  username: string;
  name?: string;
  role: string;
  must_change_password?: boolean;
  admins?: string[];
}

export interface LinkInfo { name: string; username: string; role: UserRole }

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
/** 공개 링크 화면용: 401로 로그인 화면에 보내지 않는다. */
const open = { redirectOnUnauthorized: false };

export const usersApi = {
  getUsers: () => request<TeamUser[]>('/users'),
  inviteUser: (input: InviteInput) => request<InviteResult>('/users', json('POST', input)),
  setUserRole: (id: number, role: UserRole) => request<void>(`/users/${id}/role`, json('PUT', { role })),
  disableUser: (id: number) => request<void>(`/users/${id}/disable`, json('POST')),
  enableUser: (id: number) => request<void>(`/users/${id}/enable`, json('POST')),
  deleteUser: (id: number) => request<void>(`/users/${id}`, json('DELETE')),
  /** 아직 가입 전이면 새 초대 링크(72시간), 아니면 비밀번호 재설정 링크(24시간). 이전 링크는 무효가 된다. */
  createUserLink: (id: number) => request<UserLink>(`/users/${id}/link`, json('POST')),
  getMe: () => request<SessionUser>('/auth/me'),
  changePassword: (input: { current_password: string; new_password: string; logout_others: boolean }) =>
    request<SessionUser>('/auth/password', json('POST', input)),
  getLinkInfo: (kind: UserLink['kind'], token: string) =>
    request<LinkInfo>(`/auth/${kind === 'reset' ? 'reset-link' : 'invite'}/${encodeURIComponent(token)}`, undefined, open),
  acceptLink: (kind: UserLink['kind'], token: string, input: { name?: string; password: string }) =>
    request<SessionUser>(`/auth/${kind === 'reset' ? 'reset-link' : 'invite'}/${encodeURIComponent(token)}`, json('POST', input), open),
};
