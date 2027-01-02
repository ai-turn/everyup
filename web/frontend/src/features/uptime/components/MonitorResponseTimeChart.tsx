import { useCallback } from 'react';
import { TimeRangePicker, type GlobalTimeRange } from '../../../components/common';
import { api, type TimelineIncident } from '../../../services/api';
import { useAlertThresholds } from '../../alerts/useAlertThresholds';
import { BucketedResponseTimeChart } from './BucketedResponseTimeChart';
import { lastIncident, useIncidentMoment } from '../../incidents/useIncidentMoment';
import type { ServerRow } from '../../servers/serverStatus';
import type { ResponseFailure } from './ResponseTimeCard';

/**
 * 업타임 모니터 하나의 응답 시간 차트(장애 구간 띠·이름표, 실패 표시, 알림 임계선). 모니터 상세와 알림 링크의 장애 화면이 같이 쓴다.
 * 기간 선택은 차트 제목 줄의 오른쪽이다. 이 차트만 바꾸는 조작이라 머리말에 두면 위의 상태·업타임까지 바꾸는 것처럼 읽혔다(DESIGN.md §4.2).
 */
export function MonitorResponseTimeChart({ monitorId, server, incidents, failures = [], range, refreshKey = 0 }: {
  monitorId: string; /** 이 모니터의 서버. 고정한 시각이 갈 곳을 정한다. */ server?: ServerRow; incidents: TimelineIncident[]; failures?: ResponseFailure[];
  range: GlobalTimeRange; refreshKey?: number;
}) {
  const thresholds = useAlertThresholds({ kind: 'direct', serviceId: monitorId }, 'response_time');
  const target = useIncidentMoment(server, lastIncident(incidents, range));
  const loadBuckets = useCallback((next: GlobalTimeRange) => api.getUptimeMonitorResponseHistory(monitorId, next), [monitorId]);
  return <BucketedResponseTimeChart key={monitorId} load={loadBuckets} range={range}
    incidents={incidents} failures={failures} thresholds={thresholds} refreshKey={refreshKey} headingLevel="h2" target={target}
    controls={<TimeRangePicker value={range} />} />;
}
