import { env } from '../../config/env';
import { ApiError } from '../../utils/errors';

export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error?: {
    code: string;
    message: string;
  };
}

/**
 * @param redirectOnUnauthorized 401이면 세션이 끝난 것으로 보고 /login으로 보낸다.
 *   로그인 화면처럼 401이 "자격 증명이 틀림"인 호출은 false로 두고 ApiError를 받는다.
 */
export async function request<T>(endpoint: string, options?: RequestInit, { redirectOnUnauthorized = true } = {}): Promise<T> {
  if (env.useMock) {
    const { mockRouter } = await import('../mockRouter');
    return mockRouter<T>(endpoint, options?.method, options?.body);
  }

  const response = await fetch(`${env.apiBaseUrl}${endpoint}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
    ...options,
  });

  if (response.status === 401 && redirectOnUnauthorized) {
    localStorage.removeItem('everyup_user');
    window.location.href = '/login';
    throw new ApiError('Unauthorized', 'UNAUTHORIZED', 401);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  // Parse JSON regardless of HTTP status to extract structured error codes
  let json: ApiResponse<T>;
  try {
    json = await response.json();
  } catch {
    throw new ApiError(`HTTP Error: ${response.status}`, 'UNKNOWN_ERROR', response.status);
  }

  if (!json.success) {
    throw new ApiError(
      json.error?.message || 'API Error',
      json.error?.code || 'UNKNOWN_ERROR',
      response.status,
    );
  }

  return json.data as T;
}
