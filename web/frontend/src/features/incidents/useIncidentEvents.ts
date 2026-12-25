import { useEffect, useState } from 'react';
import { api, type IncidentEvent } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';

/**
 * 장애 하나의 기록: 장애 시작, 보낸 알림과 채널, 반복 n회째, 누가·어디서 확인, 복구. 발송 이력(notification_history)과 장애(incidents)에서
 * 서버가 만든다. reloadKey가 바뀌면(새로 고침, 확인·해제) 다시 불러오고, 그동안과 실패한 뒤에는 이전 기록을 둔다.
 */
export function useIncidentEvents(incidentId: number | string, reloadKey: string) {
  const [events, setEvents] = useState<IncidentEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    let alive = true;
    api.getIncidentEvents(String(incidentId))
      .then((rows) => { if (alive) { setEvents(rows); setError(null); } })
      .catch((cause) => { if (alive) setError(getErrorMessage(cause)); })
      .finally(() => { if (alive) setRetrying(false); });
    return () => { alive = false; };
  }, [incidentId, reloadKey, attempt]);
  return { events, error, retrying, retry: () => { setRetrying(true); setAttempt((value) => value + 1); } };
}
