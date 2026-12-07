import type { CollectionStatus } from '../../components/common';
import type { InfrastructureResource } from '../../services/api';
import { isCollectorFresh } from '../../utils/operationalStatus';

// 사용률의 확인 필요 선. 알림 임계값(사용자가 규칙에서 정함)과는 별개인 화면용 선이다.
// 서버 상태, 서버 목록 막대, 게이지, 사용률 차트의 기준선이 모두 이 값 하나를 쓴다. 화면에 70을 다시 적지 않는다.
// 사용률은 장애가 아니라서(DESIGN §5.4) 그 위의 빨강 단계는 두지 않는다.
export const WARNING_PCT = 70;

/** 사용률이 확인 필요 선 이상인가. */
export const overUsage = (pct: number) => pct >= WARNING_PCT;

/** 사용률 막대의 채움: 선 이상이면 확인 필요(attn), 아니면 정상(ok). */
export const usageFill = (pct: number) => (overUsage(pct) ? 'bg-attn' : 'bg-ok');

/** 목록 정렬 키 — 가장 높은 사용률. 값이 하나도 없으면 맨 뒤로. */
export function peakUsage(resource: Pick<InfrastructureResource, 'cpuUsage' | 'memoryUsage' | 'diskUsage'>) {
  const values = [resource.cpuUsage, resource.memoryUsage, resource.diskUsage].filter((value): value is number => value != null);
  return values.length ? Math.max(...values) : -1;
}

// 목록과 상세가 같은 말로 수집 상태를 부르게 한다 — 상세가 "연결 활성"이라 쓰면 수신 전 호스트도 정상처럼 보였다.
export function infraCollection(resource: Pick<InfrastructureResource, 'lastSeenAt'>): CollectionStatus {
  if (!resource.lastSeenAt) return 'waiting';
  return isCollectorFresh(resource.lastSeenAt) ? 'collecting' : 'delayed';
}
