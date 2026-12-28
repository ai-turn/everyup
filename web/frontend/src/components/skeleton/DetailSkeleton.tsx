import { Skeleton } from './SkeletonBase';

/**
 * 상세 화면(서버, 앱, 컨테이너, 업타임 모니터)을 불러오는 동안의 자리. 머리말의 높이가 실제와 같다:
 * 좁은 화면의 복귀 줄 44px, 제목 36px, 상태 줄 20px, 탭 줄 42px. 탭이 없는 화면은 `tabs`를 끄고,
 * `연결 정보`가 상태 줄 아래에 있으면(앱) `connection="below"`, 상태 줄 안에 있으면(컨테이너) `"inline"`이다.
 * 화면마다 뼈대를 따로 그렸을 때는 높이가 저마다 달라, 다 불러온 뒤 탭과 본문이 움직였다.
 */
export function DetailSkeleton({ label, tabs = true, connection }: { label: string; tabs?: boolean; connection?: 'below' | 'inline' }) {
  return (
    <div role="status" aria-busy="true" className="page-stack">
      <span className="sr-only">{label}</span>
      <div>
        <div className="mb-3 flex h-11 items-center lg:hidden"><Skeleton className="h-4 w-24" /></div>
        <div className="flex h-9 items-center"><Skeleton className="h-7 w-48 rounded-lg" /></div>
        <div className={`mt-label flex items-center ${connection === 'inline' ? 'h-8' : 'h-5'}`}><Skeleton className="h-3.5 w-72 max-w-full" /></div>
        {connection === 'below' && <div className="mt-label flex h-8 items-center"><Skeleton className="h-3.5 w-80 max-w-full" /></div>}
      </div>
      {tabs && <div className="flex h-10.5 items-center gap-7">
        {['w-8', 'w-14', 'w-12', 'w-16', 'w-12'].map((width, index) => <Skeleton key={index} className={`h-3.5 ${width}`} />)}
      </div>}
      <Skeleton className="h-96 rounded-card" />
    </div>
  );
}
