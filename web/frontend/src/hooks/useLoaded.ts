import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../utils/errors';

export interface Loaded<T> {
  /** 마지막으로 받은 값. 한 번도 받지 못했으면 undefined다(빈 목록과 구분한다). */
  data: T | undefined;
  /** 마지막 조회의 실패. 다시 부르는 동안에도 다음 답이 올 때까지 남는다. */
  error: string | null;
  pending: boolean;
  updatedAt: Date | null;
  reload: () => Promise<void>;
  /** 받은 값을 화면에서 바로 바꾼다. 진행 중인 조회는 버린다: 바꾸기 전에 읽은 답이 바꾼 결과를 덮지 않게. */
  change: (update: (data: T) => T) => void;
}

/** 다시 부를 수 있는 조회 하나. `read`가 바뀌면(조건이 바뀌면) 다시 부르고, 늦게 온 앞 답은 버린다. `read`는 useCallback으로 넘긴다. */
export function useLoaded<T>(read: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<Pick<Loaded<T>, 'data' | 'error' | 'pending' | 'updatedAt'>>({ data: undefined, error: null, pending: true, updatedAt: null });
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    setState((current) => current.pending ? current : { ...current, pending: true });
    try {
      const data = await read();
      if (mine === turn.current) setState({ data, error: null, pending: false, updatedAt: new Date() });
    } catch (cause) {
      if (mine === turn.current) setState((current) => ({ ...current, error: getErrorMessage(cause), pending: false }));
    }
  }, [read]);
  const drop = useCallback(() => { turn.current++; }, []);
  const change = useCallback((update: (data: T) => T) => {
    drop();
    setState((current) => ({ ...current, pending: false, data: current.data === undefined ? undefined : update(current.data) }));
  }, [drop]);
  useEffect(() => {
    void reload();
    return drop;
  }, [reload, drop]);
  return { ...state, reload, change };
}
