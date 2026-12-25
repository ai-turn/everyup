import { request } from './base';

/** read = GET·HEAD만, write = 관리자와 같다. 둘 다 사용자·API 토큰·감사 로그에는 닿지 못한다(서버의 RoleGuard). */
export type ApiTokenScope = 'read' | 'write';

/** 스크립트·CI가 쓰는 접근 토큰. 수집용 API Key(OTLP·Collector)와 다르다. 토큰 값은 만들 때 한 번만 온다. */
export interface ApiToken {
  id: number;
  name: string;
  /** `eu_a1b2…9xyz`: 목록에서 알아보는 데만 쓴다. */
  prefix: string;
  scope: ApiTokenScope;
  created_by: number;
  creator_name: string;
  /** 만든 사람의 지금 역할. 읽기 전용이면 쓰기 토큰도 읽기만 된다. */
  creator_role: string;
  /** null이면 만료되지 않는다. */
  expires_at: string | null;
  last_used_at: string | null;
  last_used_ip: string;
  created_at: string;
}

/** expires_in_days 0은 만료 없음. */
export interface ApiTokenInput { name: string; scope: ApiTokenScope; expires_in_days: number }

export interface CreatedApiToken { token: ApiToken; secret: string }

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const apiTokensApi = {
  getApiTokens: () => request<ApiToken[]>('/api-tokens'),
  createApiToken: (input: ApiTokenInput) => request<CreatedApiToken>('/api-tokens', json('POST', input)),
  renameApiToken: (id: number, name: string) => request<void>(`/api-tokens/${id}`, json('PUT', { name })),
  /** 폐기. 만료된 토큰을 목록에서 지울 때도 같다. */
  revokeApiToken: (id: number) => request<void>(`/api-tokens/${id}`, json('DELETE')),
};
