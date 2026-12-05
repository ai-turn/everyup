import type { ServiceHistoryPoint } from '../../../services/api';
import { slotKind, stripLabel, stripSlots, type SlotKind } from '../uptimeBuckets';

// 색만으로 말하지 않도록 칸의 높이가 결과를 한 번 더 말한다(아래 정렬, 띠 높이 14px): 실패 14 > 일부 실패 11 > 정상·점검 8 > 체크 없음 2(3px씩 단계).
// 체크 없음은 바닥선이다. uptime-no-data는 라이트 바탕과 거의 같아서 바닥선이 보이지 않아 대기·모름 채움(wait, 바탕 위 3:1)을 쓴다.
const SLOT_CLASS: Record<SlotKind, string> = {
  none: 'h-0.5 bg-wait', ok: 'h-2 bg-uptime-ok', partial: 'h-2.75 bg-attn', fail: 'h-full bg-uptime-fail', maintenance: 'h-2 bg-maintenance',
};

/**
 * 업타임 체크 띠(G안, Hyperping 체크 막대). 24시간을 40분 칸 36개로 나누고, 칸마다 그 구간의 체크가 모두 성공이면 초록 막대,
 * 모두 실패면 가장 높은 빨강, 일부 실패면 그보다 낮은 노랑, 체크가 없으면 회색 바닥선이다. 점검이 걸린 칸은 점검 중 체크를 빼고 정하고,
 * 남은 체크에 실패가 없으면 정상 높이의 회색 빗금이다.
 * 접근성 이름은 실패·일부 실패·점검·체크 없는 구간의 수다.
 */
export function UptimeStrip({ buckets, className = 'w-45' }: { buckets: ServiceHistoryPoint[]; className?: string }) {
  const kinds = stripSlots(buckets).map(slotKind);
  return (
    <div role="img" aria-label={stripLabel(kinds)} className={`flex h-3.5 shrink-0 items-end gap-px ${className}`}>
      {kinds.map((kind, i) => <span key={i} className={`min-w-0 flex-1 rounded-xs ${SLOT_CLASS[kind]}`} />)}
    </div>
  );
}
