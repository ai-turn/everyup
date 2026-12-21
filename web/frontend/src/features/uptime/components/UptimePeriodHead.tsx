import { STRIP_PERIOD } from '../monitorKind';

/**
 * 체크 띠(144px)와 숫자(56px)가 한 칸에 나란한 자리의 열 머리(DESIGN.md §4.8): 띠 위에 `24시간`, 숫자 위에 그 숫자의 기간.
 * 머리 하나(`업타임 · 90일`)가 둘 위에 걸리면 24시간 띠도 90일로 읽혔다. 개요의 살펴볼 서버 표와 업타임 모니터 목록이 같이 쓴다.
 */
export function UptimePeriodHead({ label }: { label: string }) {
  return (
    <span className="flex justify-end gap-lead whitespace-nowrap">
      <span className="w-36 shrink-0">{STRIP_PERIOD}</span>
      <span className="min-w-14 text-right">{label}</span>
    </span>
  );
}
