import { Search } from 'lucide-react';
import { Button, EmptyState, SearchInput } from '../../components/common';
import { metricIdentity, metricKind } from './metricPresentation';
import type { Cell } from './metricOverview';
import type { OtelMetricName } from '../../services/api';
import { useMetricQuery } from './useMetricQuery';

// 메트릭 보드(대상 하나)와 전체 보기가 함께 쓰는 줄.

export function MetricSearch() {
  const query = useMetricQuery();
  return <SearchInput value={query.search} onChange={event => query.setSearch(event.target.value)} onClear={() => query.setSearch(null)}
    placeholder="메트릭 이름 또는 설명 검색" aria-label="메트릭 이름 또는 설명 검색" wrapperClassName="w-full sm:w-80" />;
}

/** 주소의 메트릭이 없거나 이름이 같은 메트릭이 여럿일 때의 안내. */
export function MetricNotice<T extends Cell['meta']>({ found, onOpen, onClose }: { found: T[]; onOpen: (meta: T) => void; onClose: () => void }) {
  return <section aria-label="메트릭 선택" className="surface-card p-4 sm:p-5">
    {found.length ? <div className="space-y-label"><p className="type-body text-text-muted">이름이 같은 메트릭이 여러 개입니다. 타입과 단위를 보고 선택하세요.</p>
      <div className="flex flex-wrap gap-2">{found.map(meta => <Button key={metricIdentity(meta as unknown as OtelMetricName)} variant="secondary" onClick={() => onOpen(meta)} className="h-auto min-h-11 flex-wrap gap-x-3 py-2">
        <span className="min-w-0 break-all">{meta.metricName}</span><span>{metricKind(meta.metricType)}</span><span>{meta.unit || '단위 없음'}</span></Button>)}</div></div>
      : <EmptyState icon={Search} title="메트릭을 찾을 수 없습니다" description="이 앱이나 컨테이너에는 선택한 메트릭이 없습니다." action={{ label: '닫기', onClick: onClose }} />}
  </section>;
}

/** kept: 이전에 받은 기준이 남아 있다. */
export function RulesFailed({ kept, onRetry }: { kept: boolean; onRetry: () => void }) {
  return <span>{kept ? '최신 알림 기준을 불러오지 못했습니다' : '알림 기준을 불러오지 못했습니다'} <button type="button" className="cursor-pointer link-underline text-text" onClick={onRetry}>다시 시도</button></span>;
}
