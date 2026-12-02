import { env } from '../../config/env';
import { ApiError } from '../../utils/errors';

/** 이보다 오래 응답이 없으면 요청을 끊고 ApiError('TIMEOUT')로 끝낸다. */
export const REQUEST_TIMEOUT_MS = 15_000;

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
 * @param timeoutMs 서버가 일부러 오래 붙잡는 호출(SMTP 테스트 발송은 20초)만 늘린다.
 */
export async function request<T>(endpoint: string, options?: RequestInit, { redirectOnUnauthorized = true, timeoutMs = REQUEST_TIMEOUT_MS } = {}): Promise<T> {
  if (env.useMock) {
    const { mockRouter } = await import('../mockRouter');
    return mockRouter<T>(endpoint, options?.method, options?.body);
  }

  // 응답하지 않는 서버에 화면이 스켈레톤으로 멈추지 않게 시간 제한을 둔다(호출자가 준 signal과 함께).
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const timedOut = (error: unknown) => {
    if (timeout.aborted && !options?.signal?.aborted) return new ApiError('Request timed out', 'TIMEOUT');
    return error;
  };

  let response: Response;
  try {
    response = await fetch(`${env.apiBaseUrl}${endpoint}`, {
      ...options,
      credentials: 'include',
      // options를 먼저 펼친다: 뒤에 두면 호출자의 headers가 Content-Type을 지운다.
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
      signal,
    });
  } catch (error) {
    throw timedOut(error);
  }

  if (response.status === 401 && redirectOnUnauthorized) {
    localStorage.removeItem('everyup_user');
    // 돌아올 주소를 남긴다(세션이 끝난 채 알림의 확인하기 링크를 열어도 로그인 뒤 그 장애로 돌아온다). basename은 뺀다.
    const here = window.location.pathname.slice(import.meta.env.BASE_URL.length - 1) + window.location.search;
    window.location.href = here === '/' || here.startsWith('/login') ? '/login' : `/login?from=${encodeURIComponent(here)}`;
    throw new ApiError('Unauthorized', 'UNAUTHORIZED', 401);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  // Parse JSON regardless of HTTP status to extract structured error codes
  let json: ApiResponse<T>;
  try {
    json = await response.json();
  } catch (error) {
    const timeoutError = timedOut(error);
    if (timeoutError instanceof ApiError) throw timeoutError;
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
