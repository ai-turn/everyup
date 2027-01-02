import { useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { withUnit } from '../../utils/incidentFormat';
import { ChartKeyboardReadout } from './ChartElements';
import { CHART_HEIGHT, formatTimeIn, formatTimeLabel, useChartTheme } from './chartTheme';
import { MomentBox } from './MomentBox';
import { QUIET_PLOT, momentLinks, momentRange, useReadable, usePointerCursor, type MomentTarget, type ReadRow } from './moment';
import { TimeReadout } from './SharedTimeCursor';
import { PinnedMoment, nearestRow, pointerTime, type PlotInset } from './timeCursor';
import { useChartKeyboard } from './useChartKeyboard';
import { markPressed, plotWindow } from './zoomHint';

const NO_TARGET: MomentTarget = { paths: {} };
const NO_RECORD = () => '수집 기록 없음';

/**
 * 시간축 그래프의 틀(DESIGN.md §4.2): 마우스와 방향키로 시각과 값을 읽고, 누르거나 Enter를 누르면 그 시각이 고정되고, 끌면 확대된다.
 * 그림(recharts와 이름표)은 `children`이다. 커서는 `SharedTimeCursor` 안의 그래프가 함께 쓴다.
 */
export function MomentPlot({ title, window, inset, rows, series, format, unit = '', target = NO_TARGET, every, minStep, timeText, empty = NO_RECORD, note, zoom = true, fill = false, below, describedBy, children }: {
  /** 그래프의 이름. 화면 낭독기가 읽는다. */
  title: string;
  window: [number, number]; inset: PlotInset;
  rows: readonly { t: number }[];
  series: { key: string; label: string; color: string; dash?: string }[];
  format: (value: number) => string; unit?: string;
  /** 고정한 시각에서 갈 곳. 없으면 값만 고정한다. */
  target?: MomentTarget;
  /** 값이 없는 행도 읽는다. */
  every?: boolean; minStep?: number;
  /** 행의 시각. 기본은 그 시점 하나다. */
  timeText?: (row: ReadRow) => string;
  /** 값이 없는 시각의 말. */
  empty?: (row?: ReadRow) => string;
  /** 값 아래에 더 쓸 것. */
  note?: (row: ReadRow) => ReactNode;
  /** 화면이 주소의 기간을 따르지 않으면 끈다. */
  zoom?: boolean;
  /** 부모의 높이까지 늘어난다. */
  fill?: boolean;
  /** 좁거나 낮아 상자가 선을 가리는 그래프는 상자를 그림 아래에 둔다. */
  below?: boolean;
  describedBy?: string;
  children: ReactNode;
}) {
  const theme = useChartTheme();
  const [from, to] = window;
  const readable = useReadable(rows, series.map(({ key }) => key), window, { every, minStep });
  const { over, setTime, handlers } = usePointerCursor(readable.rows, readable.tolerance, window, inset);
  const kbd = useChartKeyboard(readable.rows.length);
  const kbdRow = kbd.index === null ? undefined : readable.rows[kbd.index];
  const kbdT = kbdRow?.t;
  useEffect(() => {
    if (kbdT === undefined) return;
    setTime(kbdT);
    return () => setTime(null);
  }, [kbdT, setTime]);

  const plot = useRef<HTMLDivElement>(null);
  const owner = useId();
  const { moment, pin } = useContext(PinnedMoment);
  const [byKey, setByKey] = useState(false);
  const pinned = moment?.owner === owner && moment.t >= from && moment.t <= to ? moment.t : undefined;
  const press = (t: number, keyboard: boolean) => { setByKey(keyboard); pin(() => ({ t, owner })); markPressed(); };
  const release = useCallback((refocus: boolean) => {
    pin(now => now?.owner === owner ? null : now);
    if (refocus) plot.current?.focus({ preventScroll: true });
  }, [pin, owner]);
  // 그래프가 사라지거나 기간을 바꾸면(끌어서 확대, 앞뒤로 이동) 고정도 풀린다. 자동 갱신은 길이가 같아 그대로 둔다.
  const length = Math.round((to - from) / 60_000);
  useEffect(() => { void length; return () => release(false); }, [release, length]);
  const gone = moment?.owner === owner && pinned === undefined;
  useEffect(() => { if (gone) release(false); }, [gone, release]);

  const onClick = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as Element).closest('a, button')) return;
    const time = pointerTime(event, inset, window);
    if (time !== null) press(nearestRow(readable.rows, time, readable.tolerance)?.t ?? time, false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || kbdT === undefined) { kbd.onKeyDown(event); return; }
    event.preventDefault();
    press(kbdT, true);
  };

  const text = (row: ReadRow | undefined, key: string) => row && Number.isFinite(row[key]) ? withUnit(format(row[key]), unit) : undefined;
  const pinnedRow = pinned === undefined ? undefined : nearestRow(readable.rows, pinned, readable.tolerance);
  const spoken = kbdRow && series.flatMap(item => { const value = text(kbdRow, item.key); return value || series.length > 1 ? [`${item.label} ${value ?? '-'}`] : []; });
  return <div className={`relative ${fill ? 'flex-1' : ''}`} style={fill ? { minHeight: CHART_HEIGHT } : undefined}>
    <div ref={plot} tabIndex={0} role="group" aria-label={`${title} 추이. 좌우 방향키로 시점별 값을 읽고 Enter로 고정합니다.`} aria-describedby={describedBy}
      className={`cursor-pointer rounded-lg ${fill ? 'absolute inset-0' : 'relative'} ${QUIET_PLOT}`} {...(zoom ? plotWindow(window) : { 'data-plot': '' })}
      onClick={onClick} onKeyDown={onKeyDown} onBlur={kbd.onBlur} onFocus={target.reach} onPointerEnter={target.reach} {...handlers}>
      {/* 그림의 눈금 숫자는 읽히지 않는다. 값은 아래 낭독 줄이 읽는다. */}
      <div aria-hidden="true" className={fill ? 'absolute inset-0' : undefined}>{children}</div>
      <TimeReadout from={from} to={to} rows={readable.rows} series={series} theme={theme} unit={unit} format={format} inset={inset} tolerance={readable.tolerance}
        showBox={pinned === undefined && (over || kbd.index !== null)} below={below} pinned={pinned === undefined ? 'value' : 'own'} press={target.paths.logs ? 'logs' : 'pin'} zoom={zoom} timeText={timeText} empty={empty} note={note} />
      <ChartKeyboardReadout srOnly>
        {kbdRow && <>{timeText?.(kbdRow) ?? formatTimeLabel(kbdRow.t)} · {spoken?.length ? spoken.join(', ') : empty(kbdRow)} {note?.(kbdRow)}</>}
      </ChartKeyboardReadout>
    </div>
    {pinned !== undefined && <MomentBox key={pinned} below={below} inset={inset} at={(pinned - from) / (to - from)} plot={plot} title={pinnedRow && timeText ? timeText(pinnedRow) : formatTimeIn(pinned, window)} focus={byKey} onRelease={release}
      values={series.map(item => ({ ...item, text: text(pinnedRow, item.key) }))} empty={empty(pinnedRow)} note={pinnedRow && note?.(pinnedRow)} links={momentLinks(target.paths, momentRange(pinned, readable.step))} />}
  </div>;
}
