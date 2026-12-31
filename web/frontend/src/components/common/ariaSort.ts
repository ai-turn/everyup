export type SortDir = 'asc' | 'desc';

/** 열 머리(`th`)의 정렬 방향. `null`은 이 열로 정렬하지 않은 것이다. */
export const ariaSort = (dir: SortDir | null) => dir === null ? 'none' : dir === 'desc' ? 'descending' : 'ascending';
