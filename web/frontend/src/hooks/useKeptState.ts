import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

const kept = new Map<string, unknown>();

/**
 * `useState`와 같지만 뒤로·앞으로 가기로 돌아온 기록에서는 떠날 때의 값이다(`더 보기`로 펼친 목록). 접힌 채로 돌아오면 목록이 짧아져
 * MainLayout이 되살린 스크롤 위치도 다른 줄을 가리킨다. 링크로 새로 연 화면은 처음 값이다. 같은 화면의 상태마다 `name`을 다르게 준다.
 * ponytail: 스크롤 위치처럼 메모리에만 있다. 새로고침하면 처음 값이다.
 */
export function useKeptState<T>(name: string, initial: T) {
  const id = `${useLocation().key}:${name}`;
  const restore = (fallback: T) => (kept.has(id) ? kept.get(id) as T : fallback);
  const [state, setState] = useState(() => ({ id, value: restore(initial) }));
  // 화면이 그대로인 채 기록만 바뀌었다(필터, 탭). 새 기록은 지금 값을 잇는다.
  if (state.id !== id) setState({ id, value: restore(state.value) });
  useEffect(() => { kept.set(state.id, state.value); }, [state]);
  const setValue = (next: T | ((current: T) => T)) =>
    setState((current) => ({ ...current, value: typeof next === 'function' ? (next as (current: T) => T)(current.value) : next }));
  return [state.value, setValue] as const;
}
