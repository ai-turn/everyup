import type { ServiceHistoryPoint } from '../../services/api';

/** 24시간 20분 버킷(72개)을 둘씩 묶어 36칸으로 그린다 — 180px 폭에서 칸이 4px쯤 된다. */
const PER_SLOT = 2;

/** total·pct는 점검 중 체크를 뺀 값이고, maintenance는 점검 중 체크 수다. */
export interface Slot { total: number; pct: number; maintenance?: number }

/**
 * 칸의 모양. 점검 중 체크를 빼고 남은 체크로 색을 정한다: 실패가 있으면 그 색이 점검보다 먼저고,
 * 남은 체크가 모두 성공이거나 없으면 점검 빗금이다(목업 §2.3).
 */
export type SlotKind = 'ok' | 'partial' | 'fail' | 'maintenance' | 'none';
export function slotKind(slot: Slot): SlotKind {
  if (slot.total > 0 && slot.pct <= 0) return 'fail';
  if (slot.total > 0 && slot.pct < 100) return 'partial';
  if (slot.maintenance) return 'maintenance';
  return slot.total > 0 ? 'ok' : 'none';
}

export function mergeBuckets(buckets: ServiceHistoryPoint[], perSlot = PER_SLOT): Slot[] {
  const slots: Slot[] = [];
  for (let i = 0; i < buckets.length; i += perSlot) {
    const part = buckets.slice(i, i + perSlot);
    const total = part.reduce((sum, b) => sum + b.total, 0);
    const pct = total > 0 ? part.reduce((sum, b) => sum + b.uptimePct * b.total, 0) / total : 0;
    const maintenance = part.reduce((sum, b) => sum + (b.maintenance ?? 0), 0);
    slots.push(maintenance ? { total, pct, maintenance } : { total, pct });
  }
  return slots;
}

/**
 * 서버의 업타임 띠: 같은 시각 버킷마다 가장 나빴던 모니터의 결과를 쓴다(서버 업타임 숫자가 가장 낮은 모니터의 값인 것과 같다).
 * 체크가 있는 버킷 가운데 업타임이 가장 낮은 것을 고르고, 체크가 없는 시각은 점검 중인 버킷이 있으면 그것을 쓴다.
 */
export function worstBuckets(series: ServiceHistoryPoint[][]): ServiceHistoryPoint[] {
  const byTime = new Map<string, ServiceHistoryPoint>();
  const rank = (b: ServiceHistoryPoint) => b.total > 0 ? b.uptimePct : b.maintenance ? 101 : 102;
  for (const buckets of series) for (const b of buckets) {
    const prev = byTime.get(b.time);
    if (!prev || rank(b) < rank(prev)) byTime.set(b.time, b);
  }
  return [...byTime.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}

/** 여러 모니터의 같은 시각 버킷을 하나로 합친다(전체 업타임 추이). 체크 수로 가중한다. */
export function combineBuckets(series: ServiceHistoryPoint[][]): ServiceHistoryPoint[] {
  const byTime = new Map<string, ServiceHistoryPoint>();
  for (const buckets of series) for (const b of buckets) {
    const prev = byTime.get(b.time);
    if (!prev) { byTime.set(b.time, { ...b }); continue; }
    const total = prev.total + b.total;
    const maintenance = (prev.maintenance ?? 0) + (b.maintenance ?? 0);
    byTime.set(b.time, { ...prev, total, uptimePct: total > 0 ? (prev.uptimePct * prev.total + b.uptimePct * b.total) / total : 0, ...(maintenance ? { maintenance } : {}) });
  }
  return [...byTime.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
