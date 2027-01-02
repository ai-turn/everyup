import { api, type IncidentCompare } from '../../services/api';

// 한 화면의 장애 카드와 그래프가 같은 장애 전후 비교를 쓴다. 카드가 읽었으면(읽는 중이어도) 그래프는 다시 묻지 않는다.
const asked = new Map<string, Promise<IncidentCompare>>();

/** 새로 읽는다. */
export function fetchCompare(id: number | string) {
  const key = String(id), next = api.getIncidentCompare(id);
  asked.set(key, next);
  next.catch(() => { if (asked.get(key) === next) asked.delete(key); });
  return next;
}

/** 마지막으로 읽은 것. 없으면 읽는다. */
export const sharedCompare = (id: number | string) => asked.get(String(id)) ?? fetchCompare(id);
