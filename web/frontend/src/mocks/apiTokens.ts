import type { ApiToken, ApiTokenInput, CreatedApiToken } from '../services/api/apiTokens';
import { ApiError } from '../utils/errors';

// 데모의 API 토큰. 메모리에만 있어 새로 고치면 처음으로 돌아간다. 만든 사람 id는 src/mocks/users.ts의 목록과 같다.
const DAY = 86_400_000;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
let tokens: ApiToken[] = [];
let nextId = 6;
let seeded = false;

function seed() {
  if (seeded) return;
  seeded = true;
  tokens = [
    { id: 5, name: 'ci-deploy', prefix: 'eu_a1b2…9xyz', scope: 'write', created_by: 1, creator_name: '데모 관리자', creator_role: 'admin', expires_at: at(89 * DAY), last_used_at: at(-3 * 60_000), last_used_ip: '10.0.4.21', created_at: at(-DAY) },
    { id: 4, name: 'backup-report', prefix: 'eu_k8Lm…Q2rt', scope: 'read', created_by: 1, creator_name: '데모 관리자', creator_role: 'admin', expires_at: at(5 * DAY), last_used_at: at(-26 * 3_600_000), last_used_ip: '10.0.4.30', created_at: at(-25 * DAY) },
    // 만든 사람이 읽기 전용이 된 쓰기 토큰: 목록이 `읽기`와 까닭을 보인다.
    { id: 3, name: 'staging-deploy', prefix: 'eu_t4Wd…7bNs', scope: 'write', created_by: 3, creator_name: '박지호', creator_role: 'viewer', expires_at: at(322 * DAY), last_used_at: at(-2 * 3_600_000), last_used_ip: '10.0.4.35', created_at: at(-43 * DAY) },
    { id: 2, name: 'grafana-readonly', prefix: 'eu_f7qk…m2ab', scope: 'read', created_by: 2, creator_name: '이서연', creator_role: 'admin', expires_at: null, last_used_at: at(-14 * 3_600_000), last_used_ip: '10.0.4.8', created_at: at(-60 * DAY) },
    { id: 1, name: 'terraform-staging', prefix: 'eu_9hd3…q0pe', scope: 'write', created_by: 1, creator_name: '데모 관리자', creator_role: 'admin', expires_at: at(-12 * DAY), last_used_at: at(-33 * DAY), last_used_ip: '10.0.4.21', created_at: at(-102 * DAY) },
  ];
}

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
function demoSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(40));
  return `eu_${Array.from(bytes, (b) => BASE62[b % 62]).join('')}`;
}

/** 사용자를 비활성화·삭제하면 그 사람이 만든 토큰도 폐기된다(서버와 같다). */
export function revokeDemoTokensOf(userId: number) {
  seed();
  tokens = tokens.filter((t) => t.created_by !== userId);
}

/** 토큰은 만든 사람의 지금 역할을 따른다(서버와 같다). */
export function setDemoTokenCreatorRole(userId: number, role: string) {
  seed();
  tokens = tokens.map((t) => (t.created_by === userId ? { ...t, creator_role: role } : t));
}

export function apiTokensMock(endpoint: string, method: string, body: BodyInit | null | undefined): unknown {
  if (!endpoint.startsWith('/api-tokens')) return undefined;
  seed();
  const input = typeof body === 'string' ? JSON.parse(body) : {};
  if (endpoint === '/api-tokens' && method === 'GET') return tokens.map((t) => ({ ...t }));
  if (endpoint === '/api-tokens' && method === 'POST') {
    const { name, scope, expires_in_days: days } = input as ApiTokenInput;
    if (!name?.trim()) throw new ApiError('name is required', 'INVALID_INPUT', 400);
    const secret = demoSecret();
    const token: ApiToken = {
      id: nextId++, name: name.trim(), prefix: `${secret.slice(0, 7)}…${secret.slice(-4)}`, scope, created_by: 1, creator_name: '데모 관리자', creator_role: 'admin',
      expires_at: days > 0 ? at(days * DAY) : null, last_used_at: null, last_used_ip: '', created_at: at(0),
    };
    tokens.unshift(token);
    return { token, secret } satisfies CreatedApiToken;
  }
  const match = endpoint.match(/^\/api-tokens\/(\d+)$/);
  const token = match && tokens.find((t) => t.id === Number(match[1]));
  if (!token) throw new ApiError('API token not found', 'NOT_FOUND', 404);
  if (method === 'PUT') token.name = String(input.name ?? '').trim() || token.name;
  if (method === 'DELETE') tokens = tokens.filter((t) => t !== token);
  return undefined;
}
