import { ResourceTableSkeleton } from '../../../components/common';
import { Skeleton } from '../../../components/skeleton';

export function LogOverviewSkeleton({ label, view }: { label: string; view: 'grid' | 'card' }) {
  if (view === 'grid') return <ResourceTableSkeleton label={label} />;
  return (
    <div role="status" aria-busy="true" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      <span className="sr-only">{label} 불러오는 중…</span>
      {[0, 1, 2].map(item => <Skeleton key={item} className="h-48 rounded-card" />)}
    </div>
  );
}
