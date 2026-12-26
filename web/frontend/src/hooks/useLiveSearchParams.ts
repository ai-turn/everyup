import { useCallback } from 'react';
import { useSearchParams, type NavigateOptions } from 'react-router-dom';

/**
 * `useSearchParams`와 같지만 `setParams((current) => …)`의 `current`가 지금 주소다.
 *
 * react-router는 마지막으로 그린 주소를 넘긴다. 이동은 transition으로 늦게 그려지므로, 그사이 바꾼 다른 매개변수가 사라졌다
 * (감사 로그에서 검색어를 지우고 곧바로 고른 종류). 주소를 읽어 바꾸는 곳은 모두 이 훅을 쓴다.
 */
export function useLiveSearchParams() {
  const [params, setSearchParams] = useSearchParams();
  const setParams = useCallback((change: (current: URLSearchParams) => URLSearchParams, options?: NavigateOptions) => {
    setSearchParams(change(new URLSearchParams(window.location.search)), options);
  }, [setSearchParams]);
  return [params, setParams] as const;
}
