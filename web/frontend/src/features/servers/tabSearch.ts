import { parseTimeRange } from '../../components/common/timeRange';
import type { ServerCapability } from './serverPaths';

// 컨테이너 탭은 Docker Collector가 있는 서버에만 있다(ADR 0012).
export type ServerTab = 'overview' | 'containers' | ServerCapability;
export type TabSearches = Partial<Record<ServerTab, string>>;

/** 앱 하나를 고르는 탭. 고른 앱을 함께 쓴다. 메트릭은 고르지 않으면 전체라 자기 선택을 따로 갖는다. */
const APP_TABS: readonly ServerTab[] = ['api', 'logs'];

/**
 * 서버 상세의 탭을 옮길 때 새 탭의 주소 쿼리. 그 탭에서 보던 조건을 되살리되 기간은 지금 것을 따른다(없으면 기본 기간이다).
 * API 요청과 로그는 앱도 지금 것을 따르고, 앱이 바뀌었으면 앞 앱의 조건은 버린다.
 */
export function tabSearch(to: ServerTab, from: ServerTab, current: string, visited: TabSearches): string {
  const now = new URLSearchParams(current);
  let next = new URLSearchParams(visited[to]);
  if (APP_TABS.includes(to) && APP_TABS.includes(from) && now.get('app') !== next.get('app')) {
    next = new URLSearchParams(now.has('app') ? { app: now.get('app')! } : {});
  }
  const range = parseTimeRange(now.get('range'));
  if (range) next.set('range', range); else next.delete('range');
  return next.toString();
}
