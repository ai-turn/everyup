import { useCallback, useEffect, useMemo, useState, type PointerEvent } from 'react';
import { MIN_RANGE, pastRange, withRange, type GlobalTimeRange } from '../common/timeRange';
import { medianStep } from './chartTheme';
import { nearestRow, pointerTime, useTimeCursor, type PlotInset } from './timeCursor';

// 그래프의 한 시점을 누르면 그 시각이 고정되고, 그 시각의 데이터로 갈 수 있다(DESIGN.md §4.2). 그리는 쪽은 MomentPlot이다.

/** 누르기와 커서를 recharts의 그림이 아니라 감싼 상자가 받는다. 다시 그리며 선의 요소가 바뀌면 click이 생기지 않는다. */
export const QUIET_PLOT = '[&_.recharts-responsive-container]:pointer-events-none';

/** 누른 시각에서 갈 수 있는 화면의 주소. 대상이 보내지 않는 데이터는 넣지 않는다. */
export interface MomentPaths { containers?: string; logs?: string; requests?: string }
export interface MomentTarget {
  paths: MomentPaths;
  /** 그래프에 마우스나 포커스가 처음 들어올 때. 주소를 정하는 데 필요한 것을 그때 읽는다. */
  reach?: () => void;
}

/** 누른 시각의 앞뒤 5분. 점 하나가 나타내는 시간(`step`)이 더 길면 그만큼이고, 지금을 넘지 않는다. */
export function momentRange(t: number, step: number, now = Date.now()): GlobalTimeRange {
  const half = Math.max(MIN_RANGE, step);
  return pastRange(t - half, Math.min(t + half, Math.floor(now / 60_000) * 60_000));
}

export function momentLinks({ containers, logs, requests }: MomentPaths, range: GlobalTimeRange) {
  return ([['이 시각의 컨테이너 보기', containers], ['이 시각의 로그 보기', logs], ['이 시각의 API 요청 보기', requests]] as const)
    .flatMap(([label, path]) => path ? [{ label, to: withRange(path, range) }] : []);
}

export type ReadRow = { t: number } & Record<string, number>;

/**
 * 커서가 읽을 행과, 이 거리 안에 값이 없으면 수집 공백으로 보는 거리. `keys` 가운데 값이 하나라도 있는 행만 읽는다.
 * `every`면 값이 없는 행도 읽는다(모두 실패한 체크). `minStep`은 서버가 값을 줄인 구간의 길이다.
 */
export function useReadable(rows: readonly { t: number }[], keys: readonly string[], [from, to]: readonly [number, number], { every = false, minStep = 0 } = {}) {
  const names = keys.join();
  return useMemo(() => {
    const wanted = names.split(',');
    // 사용량의 마지막 점은 묶은 구간의 끝이라 지금보다 뒤일 수 있다. 창 밖의 시각은 선도 고정도 그리지 않으므로 창의 끝으로 맞춘다.
    const readable = (rows as readonly ReadRow[]).filter(row => every || wanted.some(key => Number.isFinite(row[key])))
      .map(row => row.t >= from && row.t <= to ? row : { ...row, t: Math.min(to, Math.max(from, row.t)) } as ReadRow);
    const step = Math.max(minStep, medianStep(readable.map(row => row.t)));
    return { rows: readable, step, tolerance: Math.max(2 * (step || (to - from) / 60), (to - from) / 50) };
  }, [rows, names, from, to, every, minStep]);
}

/** 포인터가 가리킨 시각을 커서를 나눠 가진 그래프 전체에 알린다. `over`는 포인터가 이 그래프에 있는가다(값 상자는 거기에만 그린다). */
export function usePointerCursor(rows: ReadRow[], tolerance: number, window: [number, number], inset: PlotInset) {
  const setTime = useTimeCursor();
  const [over, setOver] = useState(false);
  // 누른 칸은 pointerleave 없이 사라진다. 커서를 남기지 않는다.
  useEffect(() => over ? () => setTime(null) : undefined, [over, setTime]);
  const leave = useCallback(() => setOver(false), []);
  return { over, setTime, handlers: {
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      setOver(true);
      const time = pointerTime(event, inset, window);
      setTime(time === null ? null : nearestRow(rows, time, tolerance)?.t ?? time);
    },
    onPointerLeave: leave,
  } };
}
