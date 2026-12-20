import { useCallback } from 'react';
import { TimeRangePicker, type GlobalTimeRange } from '../../../components/common';
import { api, type TimelineIncident } from '../../../services/api';
import { useAlertThresholds } from '../../alerts/useAlertThresholds';
import { BucketedResponseTimeChart } from './BucketedResponseTimeChart';
import type { ResponseFailure } from './ResponseTimeCard';

const RESPONSE_WINDOW = { '1h': 3_600_000, '6h': 21_600_000, '24h': 86_400_000 } as const;
const RESPONSE_BUCKET = { '1h': 120_000, '6h': 300_000, '24h': 1_200_000 } as const;

/**
 * 업타임 모니터 하나의 응답 시간 차트(장애 구간 띠·이름표, 실패 표시, 알림 임계선). 모니터 상세와 알림 링크의 장애 화면이 같이 쓴다.
 * 기간 선택은 차트 제목 줄의 오른쪽이다. 이 차트만 바꾸는 조작이라 머리말에 두면 위의 상태·업타임까지 바꾸는 것처럼 읽혔다(DESIGN.md §4.2).
 */
export function MonitorResponseTimeChart({ monitorId, incidents, failures = [], range, onRangeChange, refreshKey = 0 }: {
  monitorId: string; incidents: TimelineIncident[]; failures?: ResponseFailure[];
  range: GlobalTimeRange; onRangeChange: (range: GlobalTimeRange) => void; refreshKey?: number;
}) {
  const thresholds = useAlertThresholds({ kind: 'direct', serviceId: monitorId }, 'response_time');
  const loadBuckets = useCallback(() => api.getUptimeMonitorResponseHistory(monitorId, range), [monitorId, range]);
  return <BucketedResponseTimeChart key={range} load={loadBuckets} windowMs={RESPONSE_WINDOW[range]} bucketMs={RESPONSE_BUCKET[range]}
    caption={`${RESPONSE_BUCKET[range] / 60_000}분 평균`} incidents={incidents} failures={failures} thresholds={thresholds} refreshKey={refreshKey} headingLevel="h2"
    controls={<TimeRangePicker value={range} onChange={onRangeChange} />} />;
}
