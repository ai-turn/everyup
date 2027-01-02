import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getErrorMessage } from '../utils/errors';

/**
 * 기간·조건을 바꾸거나 자동으로 갱신하는 조회. 새 자료가 올 때까지 이전 자료를 남긴다(DESIGN.md §2.8).
 *
 * - `subject`(앱, 컨테이너)가 바뀌면 이전 자료를 바로 버린다. 다른 대상의 값이다.
 * - `condition`(기간, 필터, 쪽)이 바뀌면 이전 자료를 남기고 `stale`이다. `load`는 자료와 함께 그 자료의 기간·간격을 돌려주고,
 *   화면은 지금 고른 조건이 아니라 받은 조건으로 이름과 축을 그린다.
 * - 같은 조건의 갱신이 실패하면 이전 자료와 `error`가 함께 있다. 바뀐 조건의 조회가 실패하면 `error`만 있다.
 *   실패는 다음에 성공할 때까지 남는다. 갱신을 시작할 때마다 지우면 화면이 두 모양을 오간다.
 * - 서버가 너무 오래 걸려 멈춘 조회(`QUERY_TOO_LONG`)는 같은 조건으로 다시 보내지 않는다. 갱신할 때마다 서버를 13초씩 붙잡고 또 실패했다. 조건을 바꾸거나 `retry`하면 보낸다.
 */
export function useHeldQuery<T>(load: () => Promise<T>, subject: string, condition: string, refreshKey = 0) {
  const key = JSON.stringify([subject, condition]);
  const [state, setState] = useState<{ data: { value: T; subject: string; key: string } | null; error: { message: string; key: string } | null }>({ data: null, error: null });
  const [tick, setTick] = useState(0);
  const [retrying, setRetrying] = useState(false);
  // 요청 순서가 아니라 조건으로 견준다: 갱신 주기보다 느린 응답도 버려지지 않는다. 같은 조건에서 먼저 보낸 응답이 늦게 오면 버린다.
  const request = useRef({ key: '', sent: 0, applied: 0, gaveUp: false });

  useEffect(() => {
    const current = request.current;
    if (current.key !== key) current.gaveUp = false;
    else if (current.gaveUp) return;
    current.key = key;
    const ticket = ++current.sent;
    const accept = () => {
      if (current.key !== key || ticket < current.applied) return false;
      current.applied = ticket;
      setRetrying(false);
      return true;
    };
    load().then(
      value => { if (accept()) setState({ data: { value, subject, key }, error: null }); },
      cause => { if (accept()) { current.gaveUp = cause instanceof ApiError && cause.code === 'QUERY_TOO_LONG'; setState(old => ({ data: old.data?.key === key ? old.data : null, error: { message: getErrorMessage(cause), key } })); } },
    );
  }, [load, subject, key, refreshKey, tick]);

  const data = state.data?.subject === subject ? state.data : null;
  const refresh = useCallback(() => setTick(value => value + 1), []);
  const retry = useCallback(() => { request.current.gaveUp = false; setRetrying(true); refresh(); }, [refresh]);
  return {
    data: data?.value ?? null,
    /** 보이는 자료가 지금 고른 조건의 것이 아니다. */
    stale: data !== null && data.key !== key,
    error: state.error?.key === key ? state.error.message : null,
    refresh, retry, retrying,
  };
}

/** 이전 자료를 흐리게 남기는 모양. 응답이 바로 오면 흐려지기 전에 바뀌어 깜박이지 않는다. */
export const staleClass = (stale: boolean) => `transition-opacity ${stale ? 'opacity-60 delay-200' : ''}`;
