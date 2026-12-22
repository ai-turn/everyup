import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ServiceHistoryPoint } from '../../services/api';

/**
 * 모니터들의 최근 버킷(24h 20분 · 6h 5분 · 1h 2분)을 묶음 조회 한 번으로 불러온다. 개요·서버 목록의 업타임 띠와 개요의 주인공 차트가 쓴다.
 * 조회가 실패하면 모든 모니터가 failed에 든다(띠 자리에 "기록 확인 불가"를 보인다. 조용히 띠만 사라지면 기록이 없는 모니터와 구분되지 않는다).
 * 2026-12-22 전에는 모니터마다 요청 하나라 30초 자동 갱신마다 모니터 수만큼 요청했다.
 */
export function useMonitorBuckets(ids: string[], range: '1h' | '6h' | '24h' = '24h') {
  const [buckets, setBuckets] = useState<Record<string, ServiceHistoryPoint[]>>({});
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  // 모든 모니터의 기록을 마지막으로 불러온 시각(개요 머리글의 갱신 표시). 실패하면 바뀌지 않는다.
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  // 지금 들고 있는 버킷의 기간. 기간을 바꾼 직후 옛 기간의 버킷을 새 기간으로 그리지 않게 쓰는 쪽이 견준다.
  const [loadedRange, setLoadedRange] = useState<string | null>(null);
  const key = [...ids].sort().join(',');
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const list = key ? key.split(',') : [];
    const id = ++latest.current;
    if (list.length === 0) {
      // 물을 모니터가 없다(목록이 아직 오지 않았거나 하나도 없다). 불러온 것으로 치면 목록이 온 직후 첫 조회가 끝날 때까지 `기록 없음`이라고 말한다.
      setBuckets({});
      setFailed(new Set());
      setUpdatedAt(null);
      setLoadedRange(null);
      return;
    }
    try {
      const result = await api.getUptimeBucketsBatch(list, range);
      if (id !== latest.current) return;
      setBuckets(result ?? {});
      setFailed(new Set());
      setUpdatedAt(new Date());
      setLoadedRange(range);
    } catch {
      if (id !== latest.current) return;
      setFailed(new Set(list));
    }
  }, [key, range]);

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  return { buckets, failed, updatedAt, reload, loadedRange };
}
