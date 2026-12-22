import type { ServiceHistoryPoint, UptimeMonitor } from '../../services/api';

/*
 * 개요 주인공 차트의 대상 고르기(DESIGN.md §4.8). 순수 계산이라 단위 테스트로 지킨다.
 * 일시정지한 모니터는 지금 체크하지 않으므로 주인공도 비교 선도 되지 않는다.
 */

/** 진행 중 장애가 있으면 가장 오래된 장애의 모니터, 없으면 90일 업타임이 가장 낮은 모니터(동률이면 24시간 평균 응답이 큰 것). */
export function pickHero(monitors: readonly UptimeMonitor[]): UptimeMonitor | undefined {
  const active = monitors.filter((monitor) => monitor.isActive);
  const down = active.filter((monitor) => monitor.status === 'unhealthy' && !monitor.maintenance);
  if (down.length > 0) {
    const started = (monitor: UptimeMonitor) => monitor.activeIncident?.active ? Date.parse(monitor.activeIncident.startedAt) : Infinity;
    return [...down].sort((a, b) => started(a) - started(b) || a.name.localeCompare(b.name, 'ko'))[0];
  }
  return [...active].sort((a, b) =>
    (a.uptime90d ?? 101) - (b.uptime90d ?? 101)
    || (b.responseTime ?? -1) - (a.responseTime ?? -1)
    || a.name.localeCompare(b.name, 'ko'))[0];
}

/** 버킷의 응답 시간. 성공한 체크가 없는 버킷(장애·체크 없음)은 선을 끊는다. */
export const bucketLatency = (point: ServiceHistoryPoint): number | null => point.total > 0 && point.uptimePct > 0 ? point.latencyMs : null;

/** 기간의 평균 응답 시간 — 버킷 평균을 성공한 체크 수로 가중한다. 성공한 체크가 없으면 undefined. */
export function averageLatency(points: readonly ServiceHistoryPoint[]): number | undefined {
  let sum = 0;
  let weight = 0;
  for (const point of points) {
    if (bucketLatency(point) === null) continue;
    const successes = (point.total * point.uptimePct) / 100;
    sum += point.latencyMs * successes;
    weight += successes;
  }
  return weight > 0 ? sum / weight : undefined;
}

/** 비교 선: 주인공을 뺀, 응답 시간이 있는 다른 모니터 가운데 같은 기간 평균이 큰 순으로 최대 셋. */
export function pickCompares(monitors: readonly UptimeMonitor[], heroId: string, buckets: Record<string, ServiceHistoryPoint[]>, limit = 3): UptimeMonitor[] {
  return monitors
    .filter((monitor) => monitor.isActive && monitor.id !== heroId)
    .map((monitor) => ({ monitor, average: averageLatency(buckets[monitor.id] ?? []) }))
    .filter((item): item is { monitor: UptimeMonitor; average: number } => item.average !== undefined)
    .sort((a, b) => b.average - a.average || a.monitor.name.localeCompare(b.monitor.name, 'ko'))
    .slice(0, limit)
    .map((item) => item.monitor);
}

/**
 * 오른쪽 이름표 자리에서 이름표 위치(px)를 고른다. `wanted`는 선 끝 높이에 맞춘 위쪽 좌표이고, 결과는 같은 순서다.
 * 값이 비슷한 선은 `gap`만큼 아래로 띄우고, 바닥(`height - size`)을 넘으면 위로 되민다. 자리가 모자라면 위에서부터 붙인다.
 */
export function stackLabels(wanted: number[], height: number, size: number, gap = 2): number[] {
  const order = wanted.map((top, i) => [top, i] as const).sort((a, b) => a[0] - b[0]);
  const tops = new Array<number>(wanted.length);
  let prev = -Infinity;
  for (const [top, i] of order) prev = tops[i] = Math.max(0, top, prev + size + gap);
  let next = Infinity;
  for (const [, i] of [...order].reverse()) next = tops[i] = Math.max(0, Math.min(tops[i], height - size, next - size - gap));
  return tops;
}
