import type { ServiceHistoryPoint } from '../../../services/api';
import { mergeBuckets, slotKind, type SlotKind } from '../uptimeBuckets';

const SLOT_CLASS: Record<SlotKind, string> = { none: 'bg-uptime-no-data', ok: 'bg-uptime-ok', fail: 'bg-uptime-fail', partial: 'bg-attn', maintenance: 'bg-maintenance' };

/**
 * 업타임 체크 띠(G안, Hyperping 체크 막대). 칸마다 그 구간의 체크가 모두 성공이면 초록, 모두 실패면 빨강, 일부 실패면 노랑,
 * 체크가 없으면 회색이다. 점검이 걸린 칸은 점검 중 체크를 빼고 정하고, 남은 체크에 실패가 없으면 회색 빗금이다.
 * 접근성 이름은 실패·일부 실패·점검 구간의 수다.
 */
export function UptimeStrip({ buckets, className = 'w-45' }: { buckets: ServiceHistoryPoint[]; className?: string }) {
  const slots = mergeBuckets(buckets);
  const kinds = slots.map(slotKind);
  const failed = kinds.filter((kind) => kind === 'fail').length;
  const partial = kinds.filter((kind) => kind === 'partial').length;
  const maintenance = kinds.filter((kind) => kind === 'maintenance').length;
  const label = `${failed + partial === 0 ? '24시간 체크 모두 성공' : `24시간 중 실패 구간 ${failed}, 일부 실패 구간 ${partial}`}${maintenance ? `, 점검 구간 ${maintenance}` : ''}`;
  return (
    <div role="img" aria-label={label} className={`flex h-3.5 shrink-0 gap-px ${className}`}>
      {kinds.map((kind, i) => <span key={i} className={`min-w-0 flex-1 rounded-xs ${SLOT_CLASS[kind]}`} />)}
    </div>
  );
}
