// react-doctor-disable-next-line prefer-dynamic-import
import { Line, usePlotArea } from 'recharts';

/**
 * 주인공 선의 번짐(DESIGN.md §4.2) — 차트 안, 주인공 `<Line>` 바로 앞에 `<HeroGlow id={id} dataKey="p95" />`로 둔다(선 아래에 그려진다).
 * 같은 경로를 4px·45%로 한 번 더 그려 흐린다. 필터 영역을 플롯으로 잡아 플롯 밖으로 번지지 않는다.
 * 밝은 테마·투명도 줄이기·강제 색상에서는 `index.css`의 `chart-hero-glow`가 숨긴다. 파선·스파크라인·표 칸 추이, 상태색으로 바뀐 선에는 쓰지 않는다.
 */
export function HeroGlow({ id: rawId, dataKey, data }: { id: string; dataKey: string; data?: object[] }) {
  const id = rawId.replace(/[^\w-]/g, ''); // useId의 콜론 등은 url(#…) 참조를 깨뜨린다.
  const plot = usePlotArea();
  return <>
    {plot && <defs><filter id={id} filterUnits="userSpaceOnUse" x={plot.x} y={plot.y} width={plot.width} height={plot.height}>
      <feGaussianBlur stdDeviation={7} />
    </filter></defs>}
    <Line className="chart-hero-glow" type="monotoneX" dataKey={dataKey} data={data} stroke="var(--accent)" strokeWidth={4} strokeOpacity={0.45}
      strokeLinecap="round" filter={`url(#${id})`} dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} tooltipType="none" legendType="none" />
  </>;
}
