import { useContext, useMemo, useState, type ReactNode } from 'react';
import { CardBoundBox } from './CardBoundBox';
import { ChartTooltip } from './ChartElements';
import { formatTimeIn, type ChartTheme } from './chartTheme';
import { CursorTime, PinnedMoment, SetTime, nearestRow, type Moment, type PlotInset } from './timeCursor';

// 동시 커서의 범위와 오버레이. 상태와 계산은 timeCursor.ts에 있다.
/** `inherit`이면 바깥 범위가 있을 때 그것을 쓴다 — 보드 밖에 혼자 놓인 차트도 자기 커서를 갖는다. */
export function SharedTimeCursor({ children, inherit = false }: { children: ReactNode; inherit?: boolean }) {
  const outer = useContext(SetTime);
  const [time, setTime] = useState<number | null>(null);
  const [moment, pin] = useState<Moment | null>(null);
  const pinned = useMemo(() => ({ moment, pin }), [moment]);
  if (inherit && outer) return children;
  return <SetTime.Provider value={setTime}><PinnedMoment.Provider value={pinned}><CursorTime.Provider value={moment?.t ?? time}>{children}</CursorTime.Provider></PinnedMoment.Provider></SetTime.Provider>;
}

/**
 * 커서 세로선과 값 상자. 상자는 선 옆 넓은 쪽에 붙어 카드 밖으로 잘리지 않고, 선 너머의 그래프를 가리지 않는다.
 * 화면 낭독은 키보드 줄(ChartKeyboardReadout)이 맡으므로 이 오버레이는 aria-hidden이다.
 */
export function TimeReadout({ from, to, rows, series, theme, unit, format, inset, tolerance, showBox = true, pinned, press }: {
  from: number; to: number; rows: ({ t: number } & Record<string, number>)[];
  series: { key: string; label: string; color: string; dash?: string }[]; theme: ChartTheme; unit: string; format: (n: number) => string;
  inset: PlotInset; tolerance: number;
  /** 값 상자를 그린다. 한 커서를 나눠 가진 차트 묶음에서는 마우스(또는 방향키)가 있는 차트만 상자를 그리고 나머지는 선만 그린다. */
  showBox?: boolean;
  /** 다른 그래프에서 시각을 고정했을 때: `own`이면 이 그래프가 고정했고, `value`면 그 시각의 값 상자를 계속 보인다. */
  pinned?: 'own' | 'value';
  /** 누르면 시각을 고정하는 그래프다(값 상자의 안내). `logs`면 그 시각의 로그로 가는 링크가 있다. */
  press?: 'logs' | 'pin';
}) {
  const time = useContext(CursorTime);
  const { moment } = useContext(PinnedMoment);
  if (time === null || time < from || time > to) return null;
  const at = (100 * (time - from)) / (to - from);
  const row = nearestRow(rows, time, tolerance);
  const payload = row ? series.filter(s => Number.isFinite(row[s.key])).map(s => ({ name: s.label, value: row[s.key], color: s.color, dataKey: s.key, dash: s.dash })) : [];
  return <div aria-hidden="true" className="pointer-events-none absolute z-raised" style={inset}>
    <div data-time-cursor={time} className={`absolute inset-y-0 ${moment && pinned === 'own' ? 'border-l-2 border-accent' : 'border-l border-text-muted'}`} style={{ left: `${at}%` }} />
    {/* 상자 자리는 CardBoundBox가 정한다: 선 오른쪽, 카드를 넘으면 왼쪽이고 폭은 내용만큼(최대 20rem). */}
    {(showBox || (moment && pinned === 'value')) && <div className="absolute top-1 w-0" style={{ left: `${at}%` }}>
      <CardBoundBox x={0}>
        {payload.length ? <ChartTooltip active label={row?.t} payload={payload} unit={unit} theme={theme} valueFormatter={format} labelFormatter={t => formatTimeIn(Number(t), [from, to])} compact press={press} />
          : <span className="block rounded-lg surface-float px-2 py-1 type-caption tabular-nums text-text-muted">{formatTimeIn(time, [from, to])} · 수집 기록 없음</span>}
      </CardBoundBox>
    </div>}
  </div>;
}
