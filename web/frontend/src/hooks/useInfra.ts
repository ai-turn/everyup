import { useEffect, useState } from 'react';
import { api, type SystemInfo } from '../services/api';
import { systemInfoToGauges, historyToCharts } from '../utils/systemTransform';
import { ApiError, getErrorMessage } from '../utils/errors';
import type { ChartData, GaugeData } from '../types/infra';

export interface InfraMetrics {
  gauges: GaugeData[];
  charts: ChartData[];
  /** 호스트 정보(코어 수, 전체 용량, 네트워크, OS). 한 번도 수신하지 않았으면 null. */
  info: SystemInfo | null;
  /** 이 데이터를 조회한 기간. 기간을 바꾼 직후에는 아직 이전 기간의 데이터다. */
  range: string;
}

// 아직 한 번도 수신하지 않은 호스트는 info가 NO_DATA(503)로 온다 — 실패가 아니라 빈 상태다.
const isNoData = (error: unknown) => error instanceof ApiError && error.code === 'NO_DATA';

/**
 * 호스트 메트릭. `loading`은 첫 조회, 기간 변경, 다시 시도 동안이다. 새로고침(refreshKey)은 이전 차트를 그대로 두고 loading을 켜지 않는다.
 * 기간을 바꾸는 동안 `data`는 이전 기간의 것이고(`data.range`), 차트는 그 기간의 창으로 그린다(새 기간의 축에 옛 데이터를 늘어놓지 않는다).
 * 대상(hostId)이 바뀌면 이전 대상의 데이터는 버린다.
 */
// 데모도 mockRouter를 거친다 — 고정 mock을 바로 돌려주면 모든 호스트가 같은 값을 보여 준다.
/** disk는 디스크 차트를 그 마운트 하나로 바꾼다(그 디스크로 알린 장애 화면). 없으면 가장 많이 찬 디스크다. */
export function useInfraMetrics(hostId: string, range = '6h', refreshKey = 0, disk?: string) {
  const [data, setData] = useState<(InfraMetrics & { hostId: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // 마지막으로 끝난 조회의 대상·기간·시도. 지금 값과 다르면 그 조회가 진행 중이다.
  const [settled, setSettled] = useState<string | null>(null);
  const viewKey = `${hostId}|${range}|${attempt}`;

  useEffect(() => {
    if (!hostId) return;
    let alive = true;
    Promise.all([
      api.getSystemInfo(hostId).catch(requestError => { if (isNoData(requestError)) return null; throw requestError; }),
      api.getSystemMetricsHistory(hostId, range, disk),
    ])
      .then(([info, history]) => {
        if (!alive) return;
        setError(null);
        setData({ hostId, range, gauges: info ? systemInfoToGauges(info, history) : [], charts: historyToCharts(history, info, range), info });
      })
      .catch(requestError => { if (alive) setError(getErrorMessage(requestError)); })
      .finally(() => { if (alive) setSettled(`${hostId}|${range}|${attempt}`); });
    return () => { alive = false; };
  }, [hostId, range, refreshKey, attempt, disk]);

  return {
    data: data?.hostId === hostId ? data : null,
    // hostId가 비면(인프라를 연결하지 않은 서버) 부르지 않는다.
    loading: Boolean(hostId) && settled !== viewKey,
    error,
    retry: () => setAttempt((value) => value + 1),
  };
}
