import { Tooltip } from './Tooltip';

/**
 * 연결했지만 값이 없는 칸의 `-`(DESIGN.md §2.8). 보이는 사람에게는 툴팁으로, 화면 낭독기에는 `sr-only` 글로 까닭을 말한다.
 * 빈 칸은 Tab 지점이 되어 키보드·터치로도 까닭을 연다(§4.5). 링크·카드 안이면 `focusable={false}`: 대화형 요소가 겹치지 않게 한다.
 */
export function NoValue({ reason, focusable = true, className = '' }: { reason: string; focusable?: boolean; className?: string }) {
  return (
    <Tooltip content={reason} focusable={focusable}>
      <span className={className}><span aria-hidden="true">-</span><span className="sr-only">{reason}</span></span>
    </Tooltip>
  );
}
