import { useContext, useState, type ReactNode } from 'react';
import { ChartTooltip } from './ChartElements';
import { formatTimeTick, type ChartTheme } from './chartTheme';
import { CursorTime, SetTime, nearestRow, type PlotInset } from './timeCursor';

// 동시 커서의 범위와 오버레이. 상태와 계산은 timeCursor.ts에 있다.
/** `inherit`이면 바깥 범위가 있을 때 그것을 쓴다 — 보드 밖에 혼자 놓인 차트도 자기 커서를 갖는다. */
export function SharedTimeCursor({ children, inherit = false }: { children: ReactNode; inherit?: boolean }) {
  const outer = useContext(SetTime);
  const [time, setTime] = useState<number | null>(null);
  if (inherit && outer) return children;
  return <SetTime.Provider value={setTime}><CursorTime.Provider value={time}>{children}</CursorTime.Provider></SetTime.Provider>;
}

/**
 * 커서 세로선과 값 상자. 상자는 선 옆 넓은 쪽에 붙어 카드 밖으로 잘리지 않고, 선 너머의 그래프를 가리지 않는다.
 * 화면 낭독은 키보드 줄(ChartKeyboardReadout)이 맡으므로 이 오버레이는 aria-hidden이다.
 */
export function TimeReadout({ from, to, rows, series, theme, unit, format, inset, tolerance }: {
  from: number; to: number; rows: ({ t: number } & Record<string, number>)[];
  series: { key: string; label: string; color: string; dash?: string }[]; theme: ChartTheme; unit: string; format: (n: number) => string;
  inset: PlotInset; tolerance: number;
}) {
  const time = useContext(CursorTime);
  if (time === null || time < from || time > to) return null;
  const at = (100 * (time - from)) / (to - from);
  const row = nearestRow(rows, time, tolerance);
  const payload = row ? series.filter(s => Number.isFinite(row[s.key])).map(s => ({ name: s.label, value: row[s.key], color: s.color, dataKey: s.key, dash: s.dash })) : [];
  return <div aria-hidden="true" className="pointer-events-none absolute z-raised" style={inset}>
    <div data-time-cursor={time} className="absolute inset-y-0 border-l border-text-muted" style={{ left: `${at}%` }} />
    {/* 상자는 선 옆 넓은 쪽의 폭(최대 20rem)까지 내용만큼 넓어진다. 넘치는 시리즈 이름은 ChartTooltip이 말줄임한다. */}
    <div className="absolute top-1 w-max"
      style={{ maxWidth: `min(20rem, calc(${Math.max(at, 100 - at)}% - 0.5rem))`, ...(at > 50 ? { right: `calc(${100 - at}% + 0.5rem)` } : { left: `calc(${at}% + 0.5rem)` }) }}>
      {payload.length ? <ChartTooltip active label={row?.t} payload={payload} unit={unit} theme={theme} valueFormatter={format} labelFormatter={t => formatTimeTick(Number(t))} compact />
        : <span className="block rounded-md border border-border bg-surface px-2 py-1 type-caption tabular-nums text-text-muted shadow-lg">{formatTimeTick(time)} · 수집 기록 없음</span>}
    </div>
  </div>;
}
