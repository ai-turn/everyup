import { SearchInput } from '../../components/common';
import { useMetricQuery } from './useMetricQuery';

// 메트릭 보드(대상 하나)와 전체 보기가 함께 쓰는 줄.

export function MetricSearch() {
  const query = useMetricQuery();
  return <SearchInput value={query.search} onChange={event => query.update({ metricSearch: event.target.value }, true)} onClear={() => query.update({ metricSearch: null }, true)}
    placeholder="메트릭 이름 또는 설명 검색" aria-label="메트릭 이름 또는 설명 검색" wrapperClassName="w-full sm:w-80" />;
}

/** kept: 이전에 받은 기준이 남아 있다. */
export function RulesFailed({ kept, onRetry }: { kept: boolean; onRetry: () => void }) {
  return <span>{kept ? '최신 알림 기준을 불러오지 못했습니다' : '알림 기준을 불러오지 못했습니다'} <button type="button" className="cursor-pointer link-underline text-text" onClick={onRetry}>다시 시도</button></span>;
}
