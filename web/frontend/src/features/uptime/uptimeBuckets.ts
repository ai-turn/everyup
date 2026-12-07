import type { ServiceHistoryPoint } from '../../services/api';

/** 24시간 20분 버킷(72개)을 둘씩 묶어 36칸으로 그린다 — 180px 폭에서 칸이 4px쯤 된다. */
const PER_SLOT = 2;
const BUCKET_MS = 20 * 60_000;
export const STRIP_SLOTS = 72 / PER_SLOT;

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

/** 받은 버킷을 perSlot개씩 묶는다. 시각은 보지 않는다(체크가 있는 칸만 쓰는 개요 스파크라인용). 띠는 stripSlots를 쓴다. */
export function mergeBuckets(buckets: ServiceHistoryPoint[], perSlot = PER_SLOT): Slot[] {
  const slots: Slot[] = [];
  for (let i = 0; i < buckets.length; i += perSlot) slots.push(mergeSlot(buckets.slice(i, i + perSlot)));
  return slots;
}

function mergeSlot(part: ServiceHistoryPoint[]): Slot {
  const total = part.reduce((sum, b) => sum + b.total, 0);
  const pct = total > 0 ? part.reduce((sum, b) => sum + b.uptimePct * b.total, 0) / total : 0;
  const maintenance = part.reduce((sum, b) => sum + (b.maintenance ?? 0), 0);
  return maintenance ? { total, pct, maintenance } : { total, pct };
}

/**
 * 업타임 띠의 칸. 24시간 창을 칸 36개로 먼저 나누고 버킷을 시각으로 끼워 넣는다. 버킷이 없는 시간은 체크 없음이다
 * (받은 버킷 수만큼 칸을 만들면 버킷 하나가 띠 전체를 초록으로 채운다). 창은 지금이 든 20분 버킷이 끝나는 시각까지이고,
 * 그보다 24시간 넘게 지난 버킷은 버린다.
 */
export function stripSlots(buckets: ServiceHistoryPoint[], now = Date.now()): Slot[] {
  const slotMs = PER_SLOT * BUCKET_MS;
  const start = (Math.floor(now / BUCKET_MS) + 1) * BUCKET_MS - STRIP_SLOTS * slotMs;
  const parts: ServiceHistoryPoint[][] = Array.from({ length: STRIP_SLOTS }, () => []);
  for (const b of buckets) parts[Math.floor((Date.parse(b.time) - start) / slotMs)]?.push(b);
  return parts.map(mergeSlot);
}

/** 띠의 접근 이름. 체크한 칸이 하나도 없으면 "모두 성공"이 아니라 "체크 없음"이다. 0인 구간 수는 읽지 않는다. */
export function stripLabel(kinds: SlotKind[]): string {
  const count = (kind: SlotKind) => kinds.filter((k) => k === kind).length;
  const [ok, failed, partial, maintenance, none] = (['ok', 'fail', 'partial', 'maintenance', 'none'] as const).map(count);
  const checked = ok + failed + partial > 0;
  const failures = [failed && `실패 구간 ${failed}개`, partial && `일부 실패 구간 ${partial}개`].filter(Boolean).join(', ');
  const head = failures ? `24시간 중 ${failures}` : checked ? '24시간 체크 모두 성공' : '24시간 체크 없음';
  return [head, maintenance && `점검 구간 ${maintenance}개`, checked && none && `체크 없는 구간 ${none}개`].filter(Boolean).join(', ');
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
