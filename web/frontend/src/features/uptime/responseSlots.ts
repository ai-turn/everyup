import type { ServiceHistoryPoint } from '../../services/api';

// 응답 시간 카드(ResponseTimeCard)가 그리는 값. 서버 버킷을 카드의 칸으로 바꾸고, 기간 요약과 빈 구간을 계산한다.
// 화면 없이 단위 테스트한다(responseSlots.test.ts). 선이 끊기는 모양과 툴팁은 e2e(uptime-response.spec.ts)가 본다.

export interface ResponseSlot {
  t: number;
  latencyMs: number | null;
  /** 성공한 체크(원시 값)의 p95. 서버가 성공 20회 이상인 구간에만 준다. */
  p95Ms: number | null;
  state: 'up' | 'partial' | 'down';
  totalChecks: number;
  failedChecks: number;
}

export interface ResponsePoint extends ResponseSlot {
  end: number;
  missing: boolean;
  isolated: boolean;
}

/**
 * 서버 버킷을 카드의 칸으로. latencyMs는 성공한 체크만의 평균이라, 체크가 모두 실패한 버킷에는 응답 시간이 없다(null).
 * 카드는 차트 기간(windowStart의 버킷부터 loadedAt까지)만 말하고, 체크가 없는 버킷은 뺀다.
 */
export function responseSlots(points: ServiceHistoryPoint[], windowStart: number, loadedAt: number, bucketMs: number): ResponseSlot[] {
  return points
    .map((point) => ({ point, t: new Date(point.time).getTime(), failed: Math.max(0, Math.min(point.total, Math.round(point.total * (1 - point.uptimePct / 100)))) }))
    .filter(({ point, t }) => point.total > 0 && t >= Math.floor(windowStart / bucketMs) * bucketMs && t <= loadedAt)
    .map(({ point, t, failed }) => ({
      t,
      latencyMs: point.total > failed ? point.latencyMs : null,
      p95Ms: point.p95Ms ?? null,
      state: failed === 0 ? 'up' : point.uptimePct > 0 ? 'partial' : 'down',
      totalChecks: point.total,
      failedChecks: failed,
    }));
}

/** 기간 요약: 실제 체크 수와 실패 수, 성공한 체크 수로 가중한 평균 응답(성공이 없으면 null). */
export function responseSummary(slots: ResponseSlot[]): { total: number; failed: number; average: number | null } {
  const total = slots.reduce((sum, slot) => sum + slot.totalChecks, 0);
  const failed = slots.reduce((sum, slot) => sum + slot.failedChecks, 0);
  const successful = total - failed;
  const average = successful > 0 ? slots.reduce((sum, slot) => sum + (slot.latencyMs ?? 0) * (slot.totalChecks - slot.failedChecks), 0) / successful : null;
  return { total, failed, average };
}

// The server omits empty buckets. Explicit null rows preserve their real time
// and keep pointer and keyboard tooltips available when every probe fails.
export function responsePoints(slots: ResponseSlot[], [from, to]: [number, number], step: number): ResponsePoint[] {
  const byTime = new Map(slots.map((slot) => [Math.floor(slot.t / step) * step, slot]));
  const points: ResponsePoint[] = [];
  for (let t = from; t <= to; t += step) {
    const slot = byTime.get(t);
    points.push({ ...slot, t, end: Math.min(t + step, to), latencyMs: slot?.latencyMs ?? null, p95Ms: slot?.p95Ms ?? null,
      state: slot?.state ?? 'up', totalChecks: slot?.totalChecks ?? 0, failedChecks: slot?.failedChecks ?? 0,
      missing: !slot, isolated: false });
  }
  return points.map((point, index) => ({ ...point,
    isolated: point.latencyMs !== null && points[index - 1]?.latencyMs == null && points[index + 1]?.latencyMs == null,
  }));
}
