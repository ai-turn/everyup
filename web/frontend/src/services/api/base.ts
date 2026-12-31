import { env } from '../../config/env';
import { loginRedirect } from '../../utils/loginReturn';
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

/** 응답을 기다리는 조회. 사이드바와 본문이 같은 목록을 함께 부르면 한 번만 보내고 답을 나눠 갖는다. 답이 오면 지우므로 캐시가 아니다. */
const inFlight = new Map<string, { sent: Promise<unknown>; at: number }>();

/** 기본 설정의 조회(옵션 없음)는 같은 주소로 진행 중인 요청에 합친다. 나머지는 그대로 보낸다. */
export async function request<T>(endpoint: string, options?: RequestInit, settings?: RequestSettings): Promise<T> {
  if (options?.method && options.method !== 'GET') {
    // 쓰기 앞에 보낸 조회의 답은 옛 값일 수 있다. 쓰는 동안과 쓴 뒤의 조회는 새로 보낸다.
    inFlight.clear();
    try { return await send<T>(endpoint, options, settings); } finally { inFlight.clear(); }
  }
  if (options || settings) return send<T>(endpoint, options, settings);
  const pending = inFlight.get(endpoint);
  // 시간 제한을 넘긴 요청에는 합치지 않는다. 절전에서 깨어난 직후의 조회가 곧 끊길 요청과 함께 실패하지 않게 한다.
  if (pending && Date.now() - pending.at < REQUEST_TIMEOUT_MS) return pending.sent as Promise<T>;
  const sent = send<T>(endpoint).finally(() => { if (inFlight.get(endpoint)?.sent === sent) inFlight.delete(endpoint); });
  inFlight.set(endpoint, { sent, at: Date.now() });
  return sent;
}

interface RequestSettings { redirectOnUnauthorized?: boolean; timeoutMs?: number }

/**
 * @param redirectOnUnauthorized 401이면 세션이 끝난 것으로 보고 /login으로 보낸다.
 *   로그인 화면처럼 401이 "자격 증명이 틀림"인 호출은 false로 두고 ApiError를 받는다.
 * @param timeoutMs 서버가 일부러 오래 붙잡는 호출(SMTP 테스트 발송은 20초)만 늘린다.
 */
async function send<T>(endpoint: string, options?: RequestInit, { redirectOnUnauthorized = true, timeoutMs = REQUEST_TIMEOUT_MS }: RequestSettings = {}): Promise<T> {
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
    // 돌아올 주소를 남긴다(세션이 끝난 채 알림의 확인 처리 링크를 열어도 로그인 뒤 그 장애로 돌아온다).
    window.location.href = loginRedirect(window.location.pathname, window.location.search, import.meta.env.BASE_URL);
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
