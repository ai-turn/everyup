import { useSyncExternalStore } from 'react';
import type { StatusTone } from '../../components/common/statusTone';
import { worst, type ServerRow } from './serverStatus';

/** 상태별 서버 수. `partial`이면 일부 서버는 지금 확인하지 못해 마지막으로 확인한 상태이거나, 확인한 적이 없어 빠져 있다. */
export interface ServerStates { states: StatusTone[]; total: number; partial: boolean }

/**
 * 서버마다의 상태를 센다. 목록 하나를 불러오지 못하면 그 대상의 장애가 행에서 빠지므로, 확인하지 못한 서버는 마지막으로 확인한 상태와
 * 지금 확인한 상태 중 나쁜 쪽을 쓴다: 조회가 실패했을 뿐인데 장애가 줄어든 것으로 보이지 않게. `confirmed`는 서버마다 모두 확인했을 때의 상태다.
 */
export function countServerStates(rows: Pick<ServerRow, 'server' | 'state' | 'unverified'>[], confirmed: Map<string, StatusTone>, failed = false): ServerStates {
  const states = rows.flatMap(({ server, state, unverified }) => {
    if (!unverified) { confirmed.set(server.id, state); return [state]; }
    const last = confirmed.get(server.id);
    // 장애와 확인 필요는 확인한 것이다. 나머지(대기)는 확인하지 못해서 정한 상태라 세지 않는다.
    if (!last) return state === 'error' || state === 'warn' ? [state] : [];
    return [worst([last, state])!];
  });
  return { states, total: rows.length, partial: failed || rows.some((row) => row.unverified) };
}

// 서버 목록과 사이드바가 같은 값을 센다: useServers가 만든 행의 상태를 여기에 두고 사이드바는 읽기만 한다.
// 따로 조회하면 방금 새로고침한 목록은 `장애 3`인데 사이드바는 30초 동안 `장애 2`로 남는다.
let current: ServerStates | null | undefined;
const confirmed = new Map<string, StatusTone>();
const listeners = new Set<() => void>();

/** null은 조회 실패(보여 줄 이전 값도 없다). `failed`는 서버 목록 자체를 새로 불러오지 못했다. */
export function publishServerStates(rows: ServerRow[] | null, failed: boolean) {
  current = rows && countServerStates(rows, confirmed, failed);
  listeners.forEach((notify) => notify());
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/** 모든 서버의 상태. undefined는 아직 모름, null은 확인 불가. */
export const useServerStates = () => useSyncExternalStore(subscribe, () => current);
