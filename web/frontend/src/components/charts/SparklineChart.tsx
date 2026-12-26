// 이 파일 자체가 Sparkline이 lazy()로 부르는 본체다.
import { useId } from 'react';
// react-doctor-disable-next-line prefer-dynamic-import
import { ComposedChart, Line, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { ChartAnnotations } from './ChartAnnotations';
import { thresholdStroke } from './chartMarks';
import { CHART_INITIAL_DIMENSION, lineDot, tierLine, tierStyle, useChartTheme } from './chartTheme';
import { plotInset } from './timeCursor';
import type { SparklineProps, SparkTrend } from './Sparkline';

// recharts를 품은 본체. Sparkline이 lazy로 불러온다 — 목록 페이지가 스파크라인 하나 때문에 recharts를 먼저 받지 않게.
export default function SparklineChart({ values, trend }: SparklineProps) {
  return trend ? <TrendLines {...trend} /> : <ValueLine values={values} />;
}

function ValueLine({ values }: { values: (number | null)[] }) {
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

// 위 6px은 0~100% 축의 70% 선 위에 이름표(20px)가 들어가는 여백이다.
const TREND_MARGIN = { top: 6, right: 2, left: 0, bottom: 4 } as const;
const TREND_INSET = plotInset(TREND_MARGIN, 0, 0);

function TrendLines({ points, window, yMax, base }: SparkTrend) {
  const theme = useChartTheme();
  const id = useId().replace(/[^\w-]/g, '');
  const values = points.map((point) => point.v);
  const color = tierStyle(1).color;
  const stroke = thresholdStroke(id, values.filter((value) => value != null), base ? [{ id: 'base', operator: 'gte', threshold: base.value, severity: 'warning' }] : [], color);
  return (
    <div className="relative h-16 w-full" aria-hidden="true" data-plot>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
        <ComposedChart data={points} margin={TREND_MARGIN} accessibilityLayer={false}>
          <XAxis hide type="number" dataKey="t" domain={window} allowDataOverflow />
          <YAxis hide domain={[0, yMax]} />
          {/* 값의 선도 넘은 부분이 attn이라, 기준선은 점선으로 갈라 보인다. */}
          {base && <ReferenceLine y={base.value} stroke={theme.warnColor} strokeDasharray="2 3" />}
          {stroke.gradient}
          <Line {...tierLine(2, theme, '6 3')} dataKey="v2" activeDot={false} />
          <Line {...tierLine(1, theme)} stroke={stroke.color} dataKey="v" activeDot={false} dot={lineDot(color, values, { stub: true })} />
        </ComposedChart>
      </ResponsiveContainer>
      {base && <ChartAnnotations inset={TREND_INSET} x={window} y={[0, yMax]} curves={[points.map(({ t, v }) => [t, v])]}
        lines={[{ id: 'base', y: base.value, text: base.label, tone: 'attn' }]} />}
    </div>
  );
}
