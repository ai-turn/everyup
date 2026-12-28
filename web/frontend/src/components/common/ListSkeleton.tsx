import { Skeleton } from '../skeleton/SkeletonBase';
import { ResourceTableSkeleton } from './ResourceTable';

/** 표·카드로 보기를 바꾸는 목록을 불러오는 동안의 자리. 고른 보기와 같은 모양이다. */
export function ListSkeleton({ label, view }: { label: string; view: 'grid' | 'card' }) {
  if (view === 'grid') return <ResourceTableSkeleton label={label} />;
  return (
    <div role="status" aria-busy="true" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      <span className="sr-only">{label} 불러오는 중…</span>
      {[0, 1, 2].map(item => <Skeleton key={item} className="h-62 rounded-card" />)}
    </div>
  );
}
