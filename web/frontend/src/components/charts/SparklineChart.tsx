// 이 파일 자체가 Sparkline이 lazy()로 부르는 본체다.
// react-doctor-disable-next-line prefer-dynamic-import
import { ComposedChart, Line, ResponsiveContainer, YAxis } from 'recharts';
import { CHART_INITIAL_DIMENSION, lineDot, tierLine, tierStyle, useChartTheme } from './chartTheme';

// recharts를 품은 본체. Sparkline이 lazy로 불러온다 — 목록 페이지가 스파크라인 하나 때문에 recharts를 먼저 받지 않게.
export default function SparklineChart({ values }: { values: (number | null)[] }) {
  const theme = useChartTheme();
  const data = values.map((v, i) => ({ i, v }));
  // 장식이라 aria-hidden — Recharts 기본 accessibilityLayer가 svg에 tabIndex를 달면 숨긴 요소가 포커스를 받는다.
  return (
    <div className="h-8 w-full" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
        <ComposedChart data={data} margin={{ top: 4, right: 3, left: 0, bottom: 4 }} accessibilityLayer={false}>
          <YAxis hide domain={[0, 'dataMax']} />
          {/* 표 칸의 추이는 주인공이 아니다: 중립 1단이고 채움이 없다(§1.6). */}
          {/* 값이 하나면 선이 생기지 않아 2px 점 하나만 남았다. 혼자인 값은 짧은 수평선 + 점, 마지막 값은 점이다. 점이 끝에 걸려 잘리지 않게 여백을 둔다. */}
          <Line {...tierLine(1, theme)} dataKey="v" activeDot={false} dot={lineDot(tierStyle(1).color, values, { stub: true, last: true })} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
