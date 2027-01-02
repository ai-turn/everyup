import { useCallback, useState } from 'react';
import type { MomentPaths, MomentTarget } from '../../components/charts';
import { windowOf, type GlobalTimeRange } from '../../components/common/timeRange';
import type { IncidentCompare, TimelineIncident } from '../../services/api';
import type { ServerRow } from '../servers/serverStatus';
import { serverMoment } from '../targets/momentTarget';
import { comparedLogs, comparedRequests, namedSources } from './incidentCompare';
import { sharedCompare } from './sharedCompare';

/** 그 기간의 가장 최근 장애. */
export const lastIncident = (incidents: readonly TimelineIncident[], range: GlobalTimeRange, now = Date.now()): number | undefined => {
  const [from, to] = windowOf(range, now);
  return incidents.filter(({ id, startedAt, endedAt }) => id !== undefined && Date.parse(startedAt) <= to && (!endedAt || Date.parse(endedAt) >= from))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0]?.id;
};

/** 모니터의 그래프에서 갈 곳. 장애 전후 비교가 잇는 앱이나 컨테이너이고, 나빠진 것이 없으면 그 서버다. */
export function incidentMoment(row: ServerRow, compare?: IncidentCompare): MomentPaths {
  const { logs, requests } = serverMoment(row);
  const counted = (part: 'requests' | 'logs') => compare?.seconds && !compare.failed.includes(part) ? namedSources(row, compare[part] ?? []) : [];
  return {
    ...(logs && { logs: comparedLogs(counted('logs')).source?.path('logs') ?? logs }),
    ...(requests && { requests: comparedRequests(counted('requests'))?.source?.path('requests') ?? requests }),
  };
}

/** 비교는 그래프에 마우스나 포커스가 들어올 때 읽는다. 그 전과 실패했을 때는 서버로 간다. */
export function useIncidentMoment(row: ServerRow | undefined, incidentId?: number): MomentTarget {
  const [held, setHeld] = useState<{ id: number; compare?: IncidentCompare }>();
  const reach = useCallback(() => {
    if (incidentId === undefined || held?.id === incidentId) return;
    setHeld({ id: incidentId });
    sharedCompare(incidentId).then((compare) => setHeld({ id: incidentId, compare }), () => {});
  }, [incidentId, held?.id]);
  return { paths: row ? incidentMoment(row, held?.id === incidentId ? held?.compare : undefined) : {}, reach };
}
