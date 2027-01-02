import type { IncidentCompare, IncidentCounts, IncidentSourceChange } from '../../services/api';
import { formatDuration } from '../../utils/incidentFormat';
import { errorRateText, MIN_RATE_REQUESTS } from '../api-requests/requestInsights';
import { containerPath } from '../docker/dockerPaths';
import { appPath } from '../servers/serverPaths';
import type { ServerRow } from '../servers/serverStatus';

export type NamedSource = IncidentSourceChange & { name: string; path: (tab: 'requests' | 'logs') => string };

/** 응답의 앱과 컨테이너에 이름과 주소를 붙인다. 그 사이에 지운 것은 뺀다. */
export function namedSources({ server, targets }: ServerRow, changes: IncidentSourceChange[]): NamedSource[] {
  return changes.flatMap((change): NamedSource[] => {
    const app = targets.apps.find(({ id }) => id === change.serviceId);
    if (app) return [{ ...change, name: app.name, path: (tab) => appPath(server.id, app.id, tab) }];
    const container = targets.containers.find(({ agentId, key }) => agentId === change.agentId && key === change.serviceKey);
    return container ? [{ ...change, name: container.name, path: (tab) => `${containerPath(server.id, container.key)}?tab=${tab}` }] : [];
  });
}

type Split = Pick<IncidentSourceChange, 'before' | 'after'>;
/** 라벨과 앞뒤 값. `source`가 없으면 서버 전체의 합이다. */
export interface Compared<T> { label: string; before: string; after: string; source?: T }

const count = (value: number) => `${value.toLocaleString()}건`;
const errorsRise = ({ before, after }: Split) => after.errors - before.errors;
const few = ({ before, after }: Split) => Math.min(before.count, after.count) < MIN_RATE_REQUESTS;
/** 요청이 거의 끊겼다. 이때 오류는 줄어들므로 오류율이나 오류 건수로 견주면 나아진 것처럼 보인다. */
const stopped = ({ before, after }: Split) => before.count >= MIN_RATE_REQUESTS && after.count * 10 <= before.count;
const rateRise = (split: Split) => stopped(split) ? 1 : few(split) ? 0 : split.after.errors / split.after.count - split.before.errors / split.before.count;

function total(sources: Split[]): Split {
  const sum = (side: keyof Split): IncidentCounts => sources.reduce((all, { [side]: one }) => ({ count: all.count + one.count, errors: all.errors + one.errors }), { count: 0, errors: 0 });
  return { before: sum('before'), after: sum('after') };
}

/**
 * 가장 나빠진 앱이나 컨테이너의 요청. 나빠진 것이 없으면 서버 전체다. 양쪽 모두 요청이 `MIN_RATE_REQUESTS`건 이상일 때만
 * 오류율로, 아니면 오류 건수로 견준다. 받은 요청이 없으면 null이다.
 */
export function comparedRequests<T extends Split>(sources: T[]): Compared<T> | null {
  const worst = [...sources].sort((a, b) => rateRise(b) - rateRise(a) || errorsRise(b) - errorsRise(a))[0];
  const source = worst && (rateRise(worst) > 0 || errorsRise(worst) > 0) ? worst : undefined;
  const split = source ?? total(sources), { before, after } = split;
  if (before.count + after.count === 0) return null;
  if (stopped(split)) return { label: 'API 요청', before: count(before.count), after: count(after.count), source };
  return few(split) ? { label: 'API 오류', before: count(before.errors), after: count(after.errors), source }
    : { label: 'API 오류율', before: errorRateText(before.errors, before.count), after: errorRateText(after.errors, after.count), source };
}

/** 오류 로그가 가장 많이 늘어난 앱이나 컨테이너. 늘어난 것이 없으면 서버 전체다. */
export function comparedLogs<T extends Split>(sources: T[]): Compared<T> {
  const worst = [...sources].sort((a, b) => errorsRise(b) - errorsRise(a))[0];
  const source = worst && errorsRise(worst) > 0 ? worst : undefined;
  const { before, after } = source ?? total(sources);
  return { label: '오류 로그', before: count(before.errors), after: count(after.errors), source };
}

/**
 * 무엇과 무엇을 견주는지. 마지막 정상 체크와 첫 실패 체크가 멀면(주기가 긴 모니터, 하트비트) 앞의 값은 장애 `직전`이 아니다.
 * 윗줄의 `장애 지속`은 연속 실패가 기준을 채운 때부터라 여기서는 `장애`가 아니라 `첫 실패`부터라고 쓴다.
 */
export function comparedSpan({ normalUntil, failedFrom, seconds }: IncidentCompare, ended = false): string {
  if (!normalUntil || !failedFrom) return '비교할 정상 구간 없음';
  if (!seconds) return ended ? '2분 안에 끝나 비교하지 않음' : '첫 실패 2분 뒤부터 비교';
  const length = formatDuration(seconds);
  return `${Date.parse(failedFrom) - Date.parse(normalUntil) > 600_000 ? '마지막 정상 전' : '직전'} ${length} → 첫 실패 후 ${length}`;
}
