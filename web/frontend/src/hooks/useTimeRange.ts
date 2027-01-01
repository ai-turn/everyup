import { useCallback, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DEFAULT_RANGE, isPast, readRange, toRecent, writeRange, type GlobalTimeRange } from '../components/common/timeRange';
import { useLiveSearchParams } from './useLiveSearchParams';

// 고른 시간마다 그 앞의 시간. 탭을 옮긴 뒤에는 브라우저의 앞 기록이 다른 탭이라, `되돌리기`가 여기서 찾는다.
const before = new Map<GlobalTimeRange, GlobalTimeRange>();

interface RangeState { rangeStep?: true; metricDepth?: number }

/**
 * 주소에 남긴 시간(DESIGN.md §4.16). 기간을 고르거나 그래프를 끌면 기록이 하나 쌓여 뒤로 가기가 앞의 시간으로 돌아간다.
 * `fallback`은 주소에 시간이 없을 때 보일 시간이다.
 */
export function useTimeRange(fallback: GlobalTimeRange = DEFAULT_RANGE) {
  const [params, setParams] = useLiveSearchParams();
  const navigate = useNavigate();
  const state = useLocation().state as RangeState | null;
  const range = readRange(params) ?? fallback;
  const past = isPast(range);
  // 메트릭 상세 보기를 닫을 때 뒤로 갈 기록 수(useMetricQuery)에 이 기록도 센다.
  const metricDepth = state?.metricDepth;

  const setRange = useCallback((next: GlobalTimeRange) => {
    if (next === range) return;
    before.set(next, range);
    setParams((current) => {
      writeRange(current, next);
      // 쪽 번호와 고른 구간은 앞의 시간의 것이다.
      for (const key of ['page', 'logPage', 'at']) current.delete(key);
      return current;
    }, { state: { rangeStep: true, ...(metricDepth && { metricDepth: metricDepth + 1 }) } satisfies RangeState });
  }, [range, metricDepth, setParams]);

  /** 한 단계 앞의 시간. 시간을 바꾼 바로 다음이면 뒤로 가기와 같고, 앞 단계를 모르면 최근 6시간이다. */
  const undo = () => { if (state?.rangeStep) navigate(-1); else setRange(before.get(range) ?? DEFAULT_RANGE); };

  return { range, past, setRange, undo, goRecent: () => setRange(toRecent(range)) };
}

/**
 * 기간을 따르는 화면의 자동 갱신. 지난 시간을 보는 동안은 꺼져 있고, 켜면 최근으로 돌아온다.
 * `statusRefresh`는 지난 시간에도 지금을 말하는 머리말과 탭의 상태를 갱신할지다.
 * `applies`가 거짓이면(기간이 없는 탭) 주소에 지난 시간이 남아 있어도 지금을 보는 화면이다.
 */
export function useRangeRefresh(applies = true) {
  const { past: inAddress, goRecent } = useTimeRange();
  const past = inAddress && applies;
  const [enabled, setEnabled] = useState(true);
  const setAutoRefresh = (next: boolean) => { if (next && past) goRecent(); setEnabled(next); };
  return { past, autoRefresh: enabled && !past, statusRefresh: enabled, setAutoRefresh };
}
