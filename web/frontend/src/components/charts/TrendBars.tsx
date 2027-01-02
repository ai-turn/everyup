import { SELECTED_AREA } from './chartTheme';
import { LEVEL_MARK, TINT_ALPHA } from './levelMarks';

/** 구간 하나의 폭이 1일 때 막대 양옆의 틈과 막대의 폭. */
const GAP = 0.08, BAR = 0.84;

/**
 * 구간별 요청 수와 그 위에 쌓은 오류 수의 작은 막대(대상별 요청). 부모의 크기를 채운다. 표지는 왼쪽 요청 추이와 같다: 요청은 옅은 회색, 오류는 채운 빨강.
 * 척도는 그림마다지만 `TrendCells`처럼 바닥이 4건이라 1건이 꽉 찬 막대가 되지 않는다. 오류 한 건도 2px은 보인다.
 * 장식이라 aria-hidden이다: 옆의 수치가 이미 말한다. 막대마다 요소를 두면 대상이 많은 서버에서 수천 개라 모양마다 path 하나로 그린다.
 */
export function TrendBars({ slots, selected }: {
  slots: { count: number; errors: number }[];
  /** 차트에서 고른 구간의 번호. */
  selected?: number;
}) {
  const scale = Math.max(4, ...slots.map(({ count }) => count));
  const x = (index: number) => index + GAP;
  const draw = (part: (slot: { count: number; errors: number }, index: number) => string) => slots.map(part).join('');
  const box = (index: number, top: number, height: number) => height > 0 ? `M${x(index)} ${scale - top}h${BAR}v${height}h${-BAR}z` : '';
  const line = (index: number, y: number) => `M${x(index)} ${scale - y}h${BAR}`;
  const thin = { fill: 'none', vectorEffect: 'non-scaling-stroke' } as const;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${slots.length} ${scale}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible border-b border-border">
      {selected !== undefined && <rect x={selected} width={1} height={scale} vectorEffect="non-scaling-stroke" {...SELECTED_AREA} />}
      <path d={draw(({ count, errors }, i) => box(i, count - errors, count - errors))} fill="var(--fill-neutral)" fillOpacity={TINT_ALPHA} />
      <path d={draw(({ count, errors }, i) => count > errors ? line(i, count - errors) : '')} stroke="var(--fill-neutral)" strokeWidth={1} {...thin} />
      <path d={draw(({ count, errors }, i) => box(i, count, errors))} fill={LEVEL_MARK.error.color} />
      <path d={draw(({ count, errors }, i) => errors > 0 && errors < scale / 10 ? line(i, count - errors / 2) : '')} stroke={LEVEL_MARK.error.color} strokeWidth={2} {...thin} />
    </svg>
  );
}
