import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ServiceHistoryPoint } from '../../services/api';

/**
 * 모니터마다 최근 24시간 버킷(20분)을 불러온다. 개요의 업타임 띠가 쓴다. 실패한 모니터는 값이 없고 failed에 든다
 * (띠 자리에 "불러오지 못함"을 보인다. 조용히 띠만 사라지면 기록이 없는 모니터와 구분되지 않는다).
 * ponytail: 모니터마다 요청 하나다. 모니터가 수백 개가 되면 서버에 묶음 조회를 만든다.
 */
export function useMonitorBuckets(ids: string[]) {
  const [buckets, setBuckets] = useState<Record<string, ServiceHistoryPoint[]>>({});
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  // 모든 모니터의 기록을 마지막으로 불러온 시각(개요 머리글의 갱신 표시). 실패하면 바뀌지 않는다.
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const key = [...ids].sort().join(',');
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const list = key ? key.split(',') : [];
    const id = ++latest.current;
    const results = await Promise.allSettled(list.map((monitor) => api.getUptimeMonitorBuckets(monitor, '24h')));
    if (id !== latest.current) return;
    const next: Record<string, ServiceHistoryPoint[]> = {};
    results.forEach((result, i) => { if (result.status === 'fulfilled' && result.value) next[list[i]] = result.value; });
    setBuckets(next);
    const failures = new Set(list.filter((_, i) => results[i].status === 'rejected'));
    setFailed(failures);
    if (failures.size === 0) setUpdatedAt(new Date());
  }, [key]);

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  return { buckets, failed, updatedAt, reload };
}
