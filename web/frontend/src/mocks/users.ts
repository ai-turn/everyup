import type { InviteInput, SessionUser, TeamUser, UserLink } from '../services/api/users';
import { ApiError } from '../utils/errors';
import { revokeDemoTokensOf, setDemoTokenCreatorRole } from './apiTokens';

// 데모의 사용자 목록. 데모에는 로그인이 없어 보는 사람은 늘 첫 줄의 관리자다. 초대 링크(`/invite/demo-…`)는 이 탭 안에서만
// 열리고, 수락하면 그 계정(대개 읽기 전용)으로 들어가 화면이 어떻게 달라지는지 볼 수 있다. 새로 고치면 처음으로 돌아간다.
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
let users: TeamUser[] = [];
const links = new Map<string, { userId: number; kind: UserLink['kind'] }>();
let nextId = 5;

function seed() {
  if (users.length > 0) return;
  const base = { must_change_password: false, created_at: ago(24 * 60) };
  users = [
    { ...base, id: 1, name: '데모 관리자', username: 'admin@demo.everyup.dev', role: 'admin', status: 'active', last_login_at: ago(0) },
    { ...base, id: 2, name: '이서연', username: 'seoyeon@demo.everyup.dev', role: 'admin', status: 'active', last_login_at: ago(18) },
    { ...base, id: 3, name: '박지호', username: 'jiho@demo.everyup.dev', role: 'viewer', status: 'active', last_login_at: ago(3) },
    { ...base, id: 4, name: '한예린', username: 'yerin@demo.everyup.dev', role: 'viewer', status: 'disabled', last_login_at: ago(24 * 40) },
  ];
}

const ME = 1;
const find = (id: number) => {
  const user = users.find((u) => u.id === id);
  if (!user) throw new ApiError('user not found', 'NOT_FOUND', 404);
  if (id === ME) throw new ApiError('self', 'SELF_CHANGE', 400);
  return user;
};
const activeAdmins = (except: number) => users.filter((u) => u.id !== except && u.role === 'admin' && u.status !== 'disabled' && u.status !== 'invited').length;
const guardLastAdmin = (user: TeamUser) => {
  if (user.role === 'admin' && user.status === 'active' && activeAdmins(user.id) === 0) throw new ApiError('last admin', 'LAST_ADMIN', 409);
};

const dropLinks = (user: TeamUser, kind?: UserLink['kind']) => {
  for (const [token, link] of links) if (link.userId === user.id && (!kind || link.kind === kind)) links.delete(token);
};

function issue(user: TeamUser, kind: UserLink['kind']): UserLink {
  dropLinks(user, kind);
  const token = `demo-${kind}-${user.id}-${Math.random().toString(36).slice(2, 10)}`;
  links.set(token, { userId: user.id, kind });
  const expires = new Date(Date.now() + (kind === 'invite' ? 72 : 24) * 3_600_000).toISOString();
  user[kind === 'invite' ? 'invite_expires_at' : 'reset_expires_at'] = expires;
  // 데모에는 EVERYUP_PUBLIC_URL이 없다. 실제 서버처럼 경로만 돌려준다.
  return { kind, path: `/${kind === 'invite' ? 'invite' : 'reset'}/${token}`, url: '', expires_at: expires };
}

const session = (u: TeamUser): SessionUser => ({ user_id: u.id, username: u.username, name: u.name, role: u.role, must_change_password: false });

export function usersMock(endpoint: string, method: string, body: BodyInit | null | undefined): unknown {
  const linkRoute = endpoint.match(/^\/auth\/(invite|reset-link)\/([^/?]+)$/);
  if (!endpoint.startsWith('/users') && !linkRoute && endpoint !== '/auth/password') return undefined;
  seed();
  const input = typeof body === 'string' ? JSON.parse(body) : {};

  if (linkRoute) {
    const kind = linkRoute[1] === 'invite' ? 'invite' : 'reset';
    const token = decodeURIComponent(linkRoute[2]);
    const link = links.get(token);
    const user = link && link.kind === kind ? users.find((u) => u.id === link.userId) : undefined;
    if (!user) throw new ApiError('link invalid', 'LINK_INVALID', 404);
    if (method === 'GET') return { name: user.name, username: user.username, role: user.role };
    if (!input.password || input.password.length < 8) throw new ApiError('short', 'INVALID_INPUT', 400);
    links.delete(token);
    if (kind === 'invite' && input.name?.trim()) user.name = input.name.trim();
    Object.assign(user, { status: 'active', must_change_password: false, invite_expires_at: null, reset_expires_at: null, last_login_at: new Date().toISOString() });
    return session(user);
  }
  if (endpoint === '/auth/password') return session(users[0]);

  if (endpoint === '/users' && method === 'GET') return users.map((u) => ({ ...u }));
  if (endpoint === '/users' && method === 'POST') {
    const { name, username, role, method: how } = input as InviteInput;
    if (users.some((u) => u.username === username.trim())) throw new ApiError('taken', 'USERNAME_TAKEN', 409);
    const user: TeamUser = {
      id: nextId++, name: name.trim() || username.trim(), username: username.trim(), role,
      status: how === 'password' ? 'pending' : 'invited', must_change_password: how === 'password', last_login_at: null, created_at: new Date().toISOString(),
    };
    users.push(user);
    return how === 'password' ? { user, temporary_password: 'demo-temporary-pw', login_url: '' } : { user, link: issue(user, 'invite') };
  }

  const match = endpoint.match(/^\/users\/(\d+)(?:\/(role|disable|enable|link))?$/);
  if (!match) return undefined;
  const user = find(Number(match[1]));
  switch (match[2]) {
    case 'role':
      if (input.role !== 'admin') guardLastAdmin(user);
      user.role = input.role;
      setDemoTokenCreatorRole(user.id, user.role);
      return undefined;
    case 'disable':
      guardLastAdmin(user);
      Object.assign(user, { status: 'disabled', invite_expires_at: null, reset_expires_at: null });
      dropLinks(user);
      revokeDemoTokensOf(user.id);
      return undefined;
    case 'enable':
      user.status = user.must_change_password ? 'pending' : user.last_login_at ? 'active' : 'invited';
      return undefined;
    case 'link':
      return issue(user, user.status === 'invited' ? 'invite' : 'reset');
    default:
      guardLastAdmin(user);
      users = users.filter((u) => u.id !== user.id);
      revokeDemoTokensOf(user.id);
      return undefined;
  }
}
