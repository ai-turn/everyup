import { useKeptState } from '../../hooks/useKeptState';

/**
 * 오류 유형·Endpoint 표의 펼친 행과 처음에 보이는 행. 행마다 따로 여닫는다: 하나를 열 때 다른 것을 닫으면 누른 행이 밀린다.
 * 펼친 상태는 뒤로 가기로 돌아와도 남는다. 한 화면에 표가 둘이라 `name`으로 가른다.
 * 한 번 연 행은 자동 갱신으로 순위가 `limit` 밖으로 밀려도 남는다(값이 false면 닫혔지만 자리는 지킨다). `상위 N개만 보기`가 정리한다.
 */
export function useOpenRows<T>(rows: T[], keyOf: (row: T) => string, limit: number, name: string) {
  const [opened, setOpened] = useKeptState<Record<string, boolean>>(`${name}:rows`, {});
  const [expanded, setExpanded] = useKeptState(`${name}:all`, false);
  return {
    expanded,
    shown: expanded ? rows : rows.filter((row, index) => index < limit || keyOf(row) in opened),
    isOpen: (row: T) => opened[keyOf(row)] ?? false,
    toggle: (row: T) => setOpened(current => ({ ...current, [keyOf(row)]: !current[keyOf(row)] })),
    toggleExpanded: () => {
      if (expanded) {
        const top = new Set(rows.slice(0, limit).map(keyOf));
        setOpened(current => Object.fromEntries(Object.entries(current).filter(([key]) => top.has(key))));
      }
      setExpanded(!expanded);
    },
  };
}
