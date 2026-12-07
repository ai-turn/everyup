import type { ServiceHistoryPoint } from '../../../services/api';
import { SLOT_CLASS } from '../historyDays';
import { slotKind, stripLabel, stripSlots } from '../uptimeBuckets';

/**
 * 업타임 체크 띠(G안, Hyperping 체크 막대). 24시간을 40분 칸 36개로 나누고, 칸마다 그 구간의 체크가 모두 성공이면 초록 막대,
 * 모두 실패면 가장 높은 빨강, 일부 실패면 그보다 낮은 노랑, 체크가 없으면 회색 바닥선이다. 점검이 걸린 칸은 점검 중 체크를 빼고 정하고,
 * 남은 체크에 실패가 없으면 정상 높이의 회색 빗금이다. 칸 높이 문법은 90일 띠와 같다(historyDays `SLOT_CLASS`).
 * 접근성 이름은 실패·일부 실패·점검·체크 없는 구간의 수다.
 * 기본 폭 179px = 칸 4px × 36 + 틈 1px × 35. 칸 폭이 정수여야 칸마다 폭이 달라 보이지 않는다.
 */
export function UptimeStrip({ buckets, className = 'w-44.75' }: { buckets: ServiceHistoryPoint[]; className?: string }) {
  const kinds = stripSlots(buckets).map(slotKind);
  return (
    <div role="img" aria-label={stripLabel(kinds)} className={`flex h-3.5 shrink-0 items-end gap-px ${className}`}>
      {kinds.map((kind, i) => <span key={i} className={`min-w-0 flex-1 rounded-xs ${SLOT_CLASS[kind]}`} />)}
    </div>
  );
}
