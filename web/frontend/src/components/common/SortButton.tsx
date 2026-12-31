import { ArrowDown, ArrowUp } from 'lucide-react';

export type SortDir = 'asc' | 'desc';

/** 열 머리(`th`)의 정렬 방향. `null`은 이 열로 정렬하지 않은 것이다. */
export const ariaSort = (dir: SortDir | null) => dir === null ? 'none' : dir === 'desc' ? 'descending' : 'ascending';

/**
 * 열 머리의 정렬 버튼. 방향은 `th`의 `aria-sort`가 말하고 화살표는 보이는 표시일 뿐이다. 화살표는 정렬한 열에만 늘 보이고, 다른 열은 가리키거나
 * 키보드로 닿을 때만 흐리게 보인다: 세 열 모두 ↑이면 어느 열로 정렬했는지 굵기로만 갈렸다. 자리는 늘 두어 머리 글자가 움직이지 않는다.
 * `end`(오른쪽 맞춤 열)는 화살표가 글자 앞에 있어 글자 끝이 값의 끝과 맞는다. `first`는 정렬하지 않은 열을 누르면 될 방향이다.
 */
export function SortButton({ label, dir, first = 'asc', end = false, onClick }: { label: string; dir: SortDir | null; first?: SortDir; end?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative inline-flex cursor-pointer align-top items-center gap-1 whitespace-nowrap before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] ${end ? 'flex-row-reverse' : ''} ${dir ? 'text-text' : ''}`}
    >
      {label}
      <span aria-hidden="true" className={dir ? undefined : 'text-text-faint opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}>{(dir ?? first) === 'desc' ? <ArrowDown /> : <ArrowUp />}</span>
    </button>
  );
}
