import { useCallback, useMemo } from 'react';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { windowOf, type GlobalTimeRange } from '../../components/common/timeRange';

/** 거른 `전체 요청`을 여는 링크의 `#앵커`. 필터를 바꾸면 주소에서 사라진다(setSearchParams가 앵커를 남기지 않는다). */
export const ALL_REQUESTS_HASH = '#all-requests';

export interface RequestWindow { from: string; to: string }

function createWindow(range: GlobalTimeRange): RequestWindow {
  const [from, to] = windowOf(range).map((time) => new Date(time).toISOString());
  return { from, to };
}

export function useRequestWindow(range: GlobalTimeRange, refreshKey: number = 0) {
  return useMemo(() => {
    void refreshKey;
    return createWindow(range);
  }, [range, refreshKey]);
}

/** 상태 코드 필터: 대역(`5xx`) 또는 오류 유형에서 고른 정확한 코드(`503`). 목록 조회의 minStatus/maxStatus가 된다. */
export type StatusClass = '2xx' | '3xx' | '4xx' | '5xx';
export type StatusFilter = StatusClass | `${number}`;
const STATUS_CLASSES: StatusClass[] = ['2xx', '3xx', '4xx', '5xx'];

export function parseStatusFilter(value: string | null): StatusFilter | undefined {
  if (!value) return undefined;
  if (STATUS_CLASSES.some(cls => cls === value)) return value as StatusClass;
  return /^[1-5]\d\d$/.test(value) ? value as `${number}` : undefined;
}

/** 상태코드 글자색. 요청 목록과 트레이스 패널이 같은 422를 같은 색으로 보이게 한다. */
export function statusClass(code: number) {
  return code >= 500 ? 'text-crit-text' : code >= 400 ? 'text-attn-text' : 'text-text';
}

export function statusRange(value: StatusFilter | undefined) {
  if (!value) return {};
  if (value.endsWith('xx')) {
    const base = Number(value[0]) * 100;
    return { minStatus: base, maxStatus: base + 99 };
  }
  return { minStatus: Number(value), maxStatus: Number(value) };
}

export function useRequestQuery() {
  const [params, setParams] = useLiveSearchParams();
  const update = useCallback((changes: Record<string, string | null>) => setParams(current => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(changes)) {
      if (value !== null) next.set(key, value); else next.delete(key);
    }
    return next;
  }), [setParams]);
  const rawPage = Number(params.get('page'));
  const rawAt = Number(params.get('at'));
  return {
    tab: params.get('tab') === 'traces' ? 'traces' as const : 'requests' as const,
    search: params.get('q') ?? '',
    errorsOnly: params.get('errorsOnly') === 'true',
    page: Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1,
    traceId: params.get('traceId') || undefined,
    traceSort: params.get('traceSort') === 'slowest' ? 'slowest' as const : 'recent' as const,
    traceErrorsOnly: params.get('traceErrorsOnly') === 'true',
    status: parseStatusFilter(params.get('status')),
    // Endpoint 표에서 고른 한 endpoint. q(부분 일치)와 달리 정확히 그 method + template만.
    method: params.get('method') || undefined,
    pathTemplate: params.get('pathTemplate') || undefined,
    // 빈 문자열은 메시지가 없는 오류의 정확한 필터다. 미지정과 구별한다.
    errorMessage: params.get('errorMessage') ?? undefined,
    // 차트에서 고른 구간의 시작(epoch ms). 구간 폭은 기간이 정한다(requestStep).
    at: Number.isSafeInteger(rawAt) && rawAt > 0 ? rawAt : undefined,
    update,
  };
}
