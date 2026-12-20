import type { CollectionStatus } from '../../components/common';
import type { InfrastructureResource } from '../../services/api';
import { isCollectorFresh } from '../../utils/operationalStatus';

// 사용률의 확인 필요 선. 알림 임계값(사용자가 규칙에서 정함)과는 별개인 화면용 선이다.
// 서버 상태, 서버 목록 막대, 게이지, 사용률 차트의 기준선이 모두 이 값 하나를 쓴다. 화면에 70을 다시 적지 않는다.
// 사용률은 장애가 아니라서(DESIGN §5.4) 그 위의 빨강 단계는 두지 않는다.
export const WARNING_PCT = 70;

/** 사용률이 확인 필요 선 이상인가. */
export const overUsage = (pct: number) => pct >= WARNING_PCT;

/**
 * 사용률 막대의 채움: 선 이상이면 확인 필요(attn), 아니면 중립(fill-neutral). 정상을 초록으로 칠하면 표 아래쪽 정상 행의
 * 초록 면적이 위쪽 문제 행보다 넓었다(DESIGN §5.3 "건수·사용률은 중립"). 색이 실린 막대는 기준을 넘은 것뿐이다.
 */
export const usageFill = (pct: number) => (overUsage(pct) ? 'bg-attn' : 'bg-fill-neutral');

/** 목록 정렬 키 — 가장 높은 사용률. 값이 하나도 없으면 맨 뒤로. */
export function peakUsage(resource: Pick<InfrastructureResource, 'cpuUsage' | 'memoryUsage' | 'diskUsage'>) {
  const values = [resource.cpuUsage, resource.memoryUsage, resource.diskUsage].filter((value): value is number => value != null);
  return values.length ? Math.max(...values) : -1;
}

/** 사용률 차트 카드의 기준(차트의 계열 키). 상태 줄의 원인(`메모리 72.8%`)이 이 카드로 옮겨 온다. */
export const infraTrendId = (seriesKey: string) => `infra-trend-${seriesKey}`;

/** 사용률 차트 카드로 옮겨 가 포커스한다. 휴대폰에서 메모리 차트는 CPU 차트 아래라 원인 글자와 차트가 멀다. */
export function goToInfraTrend(seriesKey: string) {
  const card = document.getElementById(infraTrendId(seriesKey));
  card?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  card?.focus({ preventScroll: true });
}

/** 확인 필요 선을 넘은 가장 높은 사용률의 차트 계열 키(systemTransform의 cpu·memUsage·diskUsage). 넘은 것이 없으면 없다. */
export function peakSeries(resource: Pick<InfrastructureResource, 'cpuUsage' | 'memoryUsage' | 'diskUsage'>): string | undefined {
  const peak = peakUsage(resource);
  if (!overUsage(peak)) return undefined;
  return ([['cpuUsage', 'cpu'], ['memoryUsage', 'memUsage'], ['diskUsage', 'diskUsage']] as const).find(([field]) => resource[field] === peak)?.[1];
}

// 목록과 상세가 같은 말로 수집 상태를 부르게 한다 — 상세가 "연결 활성"이라 쓰면 수신 전 호스트도 정상처럼 보였다.
export function infraCollection(resource: Pick<InfrastructureResource, 'lastSeenAt'>): CollectionStatus {
  if (!resource.lastSeenAt) return 'waiting';
  return isCollectorFresh(resource.lastSeenAt) ? 'collecting' : 'delayed';
}
