import { useState } from 'react';
import { tooltipCursor, type ChartTheme } from './chartTheme';

/**
 * recharts `<Tooltip>`에 펼칠 공용 속성: 상자를 recharts가 아니라 `CardTooltip`(CardBoundBox)이 카드 안에 둔다. syncId로 묶인 차트는
 * `useHoverOwner`로 마우스가 올라간 차트만 상자를 그리고, 나머지는 세로 기준선(cursor)만 그린다.
 */
export function cardTooltipProps(theme: ChartTheme) {
  return {
    isAnimationActive: false,
    cursor: tooltipCursor(theme),
    position: { x: 0, y: 0 },
    allowEscapeViewBox: { x: true, y: true },
    // 차트 위 이름표 층(ChartAnnotations)보다 위. 이름표가 값 상자의 글자를 덮었다.
    wrapperStyle: { zIndex: 1 },
  } as const;
}

/** 묶인 차트 가운데 마우스가 올라간 것. `bind(key)`를 차트 감싸개에 펼치고 `shows(key)`로 상자를 그릴지 정한다. */
export function useHoverOwner<K>() {
  const [owner, setOwner] = useState<K | null>(null);
  return {
    shows: (key: K) => owner === key,
    bind: (key: K) => ({ onMouseEnter: () => setOwner(key), onMouseLeave: () => setOwner((current) => current === key ? null : current) }),
  };
}
