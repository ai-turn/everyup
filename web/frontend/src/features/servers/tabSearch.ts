import { readRange, writeRange } from '../../components/common/timeRange';
import { targetFromParams, targetParams } from '../metrics/metricPresentation';
import type { ServerCapability } from './serverPaths';

// 컨테이너 탭은 Docker Collector가 있는 서버에만 있다(ADR 0012).
export type ServerTab = 'overview' | 'containers' | 'databases' | ServerCapability;
export type TabSearches = Partial<Record<ServerTab, string>>;

/** 대상(앱·컨테이너)을 고르는 탭. 고른 대상을 함께 쓴다. */
const TARGET_TABS: readonly ServerTab[] = ['api', 'logs', 'metrics'];

/**
 * 서버 상세의 탭을 옮길 때 새 탭의 주소 쿼리. 그 탭에서 보던 조건을 되살리되 기간은 지금 것을 따른다(없으면 기본 기간이다).
 * API 요청, 로그, 메트릭은 고른 대상도 지금 것을 따르고, 대상이 바뀌었으면 앞 대상의 조건은 버린다. 옮긴 탭에 그 대상이 없으면
 * 탭은 전체를 보이고 주소에는 대상이 남아, 돌아오면 고른 대상이 그대로다.
 */
export function tabSearch(to: ServerTab, from: ServerTab, current: string, visited: TabSearches): string {
  const now = new URLSearchParams(current);
  let next = new URLSearchParams(visited[to]);
  const target = targetFromParams(now);
  if (TARGET_TABS.includes(to) && TARGET_TABS.includes(from) && target !== targetFromParams(next)) next = targetParams(now, target);
  return writeRange(next, readRange(now)).toString();
}
