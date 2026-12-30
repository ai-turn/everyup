import { useCallback, useState } from 'react';

type Row = { id: string };
type Held<T> = ReadonlyMap<string, T>;

/** 바꾸기 직전의 행을 더한다. 이미 있으면 처음 값을 지킨다: 껐다 켜도 처음 누른 자리다. */
export function holdRows<T extends Row>(held: Held<T>, rows: readonly T[]): Held<T> {
  const next = new Map(held);
  for (const row of rows) if (!next.has(row.id)) next.set(row.id, row);
  return next;
}

/**
 * 목록에서 직접 바꾼 행을 제자리에 둔다(DESIGN.md §4.5 목록 필터). 끈 규칙이 곧바로 아래로 내려가면 같은 자리를 다시 눌렀을 때 다른 규칙이 바뀐다.
 *
 * 바꾸기 전에 `hold`로 행을 붙들고, 정렬과 거르기는 `place(row)`(바꾸기 전 값)로 한다. 그리는 값과 개수는 지금 값을 쓴다.
 * 자동 갱신으로는 풀리지 않고, `resetKey`(필터·검색·정렬)가 바뀌거나 화면을 떠나면 풀린다.
 */
export function useHeldRows<T extends Row>(resetKey: string) {
  const [state, setState] = useState<{ key: string; held: Held<T> }>({ key: resetKey, held: new Map() });
  if (state.key !== resetKey) setState({ key: resetKey, held: new Map() });
  const held = state.held;
  const hold = useCallback((rows: readonly T[]) => setState((current) => ({ ...current, held: holdRows(current.held, rows) })), []);
  const place = useCallback((row: T) => held.get(row.id) ?? row, [held]);
  return { hold, place };
}
