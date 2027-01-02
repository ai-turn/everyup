import { useEffect, useState } from 'react';
import { api, type AlertRule } from '../../services/api';

/** 메트릭 판정에 쓸 알림 규칙. `rules`는 모르는 동안 undefined, 한 번도 받지 못하고 실패했으면 null이다. */
export function useMetricRules(refreshKey?: number) {
  const [rules, setRules] = useState<AlertRule[] | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api.getAlertRules().then(rows => { if (live) { setRules(rows ?? []); setFailed(false); } },
      // 이전 기준이 있으면 남기고, 새로 불러오지 못했다고 말한다.
      () => { if (live) { setRules(old => old ?? null); setFailed(true); } });
    return () => { live = false; };
  }, [refreshKey, attempt]);
  return { rules, failed, retry: () => setAttempt(count => count + 1) };
}
