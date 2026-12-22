import { useSyncExternalStore } from 'react';
import type { StatusTone } from '../../components/common/statusTone';

// 서버마다의 상태. 서버 목록과 사이드바가 같은 값을 센다: useServers가 만든 행의 상태를 여기에 두고 사이드바는 읽기만 한다.
// 따로 조회하면 방금 새로고침한 목록은 `장애 3`인데 사이드바는 30초 동안 `장애 2`로 남는다.
let current: StatusTone[] | null | undefined;
const listeners = new Set<() => void>();

/** null은 조회 실패(보여 줄 이전 값도 없다). */
export function publishServerStates(states: StatusTone[] | null) {
  current = states;
  listeners.forEach((notify) => notify());
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/** 모든 서버의 상태. undefined는 아직 모름, null은 확인 불가. */
export const useServerStates = () => useSyncExternalStore(subscribe, () => current);
