// 이 파일 자체가 Sparkline이 lazy()로 부르는 본체다.
import { useId } from 'react';
// react-doctor-disable-next-line prefer-dynamic-import
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { incidentBands } from './incidentSpans';
import { ChartAnnotations } from './ChartAnnotations';
import { areaGradient, lineOf, thresholdStroke } from './chartMarks';
import { areaProps, CHART_INITIAL_DIMENSION, lineDot, tierLine, tierStyle, useChartTheme } from './chartTheme';
import { plotInset } from './timeCursor';
import type { SparkTrend } from './Sparkline';

// 위 6px은 0~100% 축의 70% 선 위에 이름표(20px)가 들어가는 여백이다.
const TREND_MARGIN = { top: 6, right: 2, left: 0, bottom: 4 } as const;
/** 칸을 꽉 채운 그림(flush). 선이 칸의 위아래 선에 잘리지 않을 만큼만 비운다. */
const FLUSH_MARGIN = { top: 1, right: 2, left: 0, bottom: 0 } as const;
const TREND_INSET = plotInset(TREND_MARGIN, 0, 0);

// recharts를 품은 본체. Sparkline이 lazy로 불러온다 — 목록 페이지가 스파크라인 하나 때문에 recharts를 먼저 받지 않게.
export default function SparklineChart({ points, window, yMax, base, limit, marks = [], outages = [], flush = false }: SparkTrend) {
  const theme = useChartTheme();
  const id = useId().replace(/[^\w-]/g, '');
  const values = points.map((point) => point.v);
  const color = tierStyle('lead').color;
  const stroke = thresholdStroke(id, values.filter((value) => value != null), base ? [{ id: 'base', operator: 'gte', threshold: base.value, severity: 'warning' }] : [], color);
  return (
    <div className={`relative w-full ${flush ? 'h-full' : 'h-16'}`} aria-hidden="true" data-plot={flush ? undefined : ''}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={CHART_INITIAL_DIMENSION}>
        <ComposedChart data={points} margin={flush ? FLUSH_MARGIN : TREND_MARGIN} accessibilityLayer={false}>
          <XAxis hide type="number" dataKey="t" domain={window} allowDataOverflow />
          <YAxis hide domain={[0, yMax]} />
          {/* 값의 선도 넘은 부분이 attn이라, 기준선은 점선으로 갈라 보인다. */}
          {base && <ReferenceLine y={base.value} stroke={theme.warnColor} strokeDasharray="2 3" />}
          {incidentBands(outages)}
          {marks.map((t) => <ReferenceLine key={t} x={t} stroke="var(--control-border)" strokeDasharray="2 3" />)}
          {limit && <ReferenceLine y={limit.value} stroke={limit.attention ? theme.warnColor : 'var(--control-border)'} strokeDasharray="2 3" />}
          {stroke.gradient}
          {areaGradient(`${id}-fill`)}
          <Area {...areaProps(`${id}-fill`)} dataKey="v" />
          {points.some((point) => point.v2 != null) && <Line {...tierLine(1, theme)} data={lineOf(points, 'v2')} dataKey="v2" activeDot={false} />}
          {points.some((point) => point.v3 != null) && <Line {...tierLine(2, theme)} data={lineOf(points, 'v3')} dataKey="v3" activeDot={false} />}
          <Line {...tierLine('lead', theme)} stroke={stroke.color} dataKey="v" activeDot={false} dot={lineDot(color, values, { stub: true })} />
        </ComposedChart>
      </ResponsiveContainer>
      {base && <ChartAnnotations inset={TREND_INSET} x={window} y={[0, yMax]} curves={[points.map(({ t, v }) => [t, v])]}
        lines={[{ id: 'base', y: base.value, text: base.label, tone: 'attn' }]} />}
    </div>
  );
}
