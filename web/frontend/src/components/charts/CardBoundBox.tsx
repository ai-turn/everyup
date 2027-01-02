import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { Coordinate } from 'recharts';

const GAP = 8;
/** 값 상자의 최대 폭(20rem). 이름은 이 폭을 넘을 때만 말줄임이다(ChartTooltip). */
const MAX_WIDTH = 320;

/**
 * 차트 값 상자의 자리(DESIGN.md §4.2): 기준점(x, y, 위치가 정해진 부모 기준 px) 오른쪽 아래에 두고, 카드(`data-layout-card`, 메트릭 패널, 없으면 보드나 부모)를
 * 넘으면 왼쪽·위로 뒤집고, 그래도 넘치면 카드 안쪽 끝에 붙인다. 폭은 내용만큼, 최대 20rem(카드가 더 좁으면 카드 폭)이다.
 * 이전에는 커서 옆 넓은 쪽 폭(플롯의 50~100%)이 상한이라 좁은 카드에서 넉넉한 이름도 잘렸고, recharts 상자는 낮은 단 아래로 카드 밖까지 넘쳤다.
 */
export function CardBoundBox({ x, y, children }: { x: number; y?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.offsetParent;
    if (!el || !parent) return;
    const card = (el.closest('[data-layout-card], [data-target-panel], [data-metrics-board]') ?? parent).getBoundingClientRect();
    const origin = parent.getBoundingClientRect();
    el.style.maxWidth = `${Math.min(MAX_WIDTH, card.width - 2 * GAP)}px`;
    const { width, height } = el.getBoundingClientRect();
    // 기준점 다음(+GAP)에 두고, 카드 끝을 넘으면 기준점 앞으로 뒤집고, 그래도 카드 시작을 넘으면 시작에 붙인다(부모 기준 px).
    const place = (at: number, size: number, from: number, low: number, high: number) => {
      const pos = from + at + GAP + size > high - GAP ? at - GAP - size : at + GAP;
      return Math.max(pos, low + GAP - from);
    };
    el.style.left = `${place(x, width, origin.left, card.left, card.right)}px`;
    el.style.top = `${y === undefined ? 0 : place(y, height, origin.top, card.top, card.bottom)}px`;
  });
  return <div ref={ref} data-chart-readout className="absolute top-0 left-0 w-max">{children}</div>;
}

/** recharts 툴팁 내용을 카드 안 자리로 감싼다(`cardTooltipProps`와 함께 쓴다). */
export function CardTooltip({ coordinate, children }: { coordinate?: Coordinate; children: ReactNode }) {
  return coordinate ? <CardBoundBox x={coordinate.x} y={coordinate.y}>{children}</CardBoundBox> : null;
}
