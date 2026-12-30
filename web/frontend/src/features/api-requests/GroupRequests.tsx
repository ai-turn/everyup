import { useEffect, useState } from 'react';
import { Button, HEAD_CELL, HEAD_CELL_END, LoadErrorBanner } from '../../components/common';
import { Skeleton } from '../../components/skeleton';
import { api, type ApiRequest } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/incidentFormat';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import type { TraceTarget } from '../traces/components/TracePanel';
import { RequestDuration, RequestPath } from './ApiRequestResults';
import type { RequestGroup } from './requestInsights';
import { statusClass, type RequestWindow } from './useRequestQuery';

/** 펼친 자리에 보이는 요청 수. 나머지는 `모두 보기`가 전체 요청에서 보인다. */
const LIMIT = 5;

/**
 * 오류 유형·Endpoint의 행을 펼친 자리(DESIGN.md §4.2 요청 화면): 그 행의 최근 요청 5건. 고른 결과가 화면 아래 목록에만 나타나면
 * 눌러도 아무 일이 없는 것처럼 보인다. 오류 유형은 상태 코드가 모두 같으므로 Endpoint에서만 상태 코드 열을 둔다.
 */
export function GroupRequests({ source, window, group, count, onOpenTrace, onShowAll }: {
  source: TraceTarget;
  /** 부모 표의 건수와 같은 창(고른 구간이 있으면 그 구간). */
  window: RequestWindow;
  group: RequestGroup;
  /** 부모 행의 건수. 불러오는 동안 이만큼(최대 5줄) 자리를 잡는다. */
  count: number;
  onOpenTrace: (traceId: string) => void;
  onShowAll: () => void;
}) {
  const [result, setResult] = useState<{ rows: ApiRequest[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : '';
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';
  const { method, path, statusCode, message } = group;

  // 자동 갱신은 창(window)을 바꾼다. 새 값이 올 때까지 이전 줄을 그대로 둔다.
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const params = { method, pathTemplate: path, minStatus: statusCode, maxStatus: statusCode, errorMessage: message, ...window, limit: LIMIT };
        const { data, total } = await (observedServiceId
          ? api.getObservedServiceRequests(observedServiceId, params)
          : api.getAgentServiceRequests(agentId, serviceKey, params));
        if (active) { setResult({ rows: data, total }); setError(null); }
      } catch (cause) {
        if (active) setError(getErrorMessage(cause));
      }
    };
    void load();
    return () => { active = false; };
  }, [agentId, serviceKey, observedServiceId, method, path, statusCode, message, window, retryKey]);

  const failure = error !== null && <div className="border-t border-border p-4"><LoadErrorBanner inline title={result ? '최신 요청을 불러오지 못했습니다' : '최근 요청을 불러오지 못했습니다'} message={result ? '이전에 불러온 정보입니다.' : error} retryLabel="최근 요청 다시 불러오기"
    onRetry={() => { if (!result) setError(null); setRetryKey(key => key + 1); }} /></div>;
  if (failure && !result) return failure;
  // 집계한 뒤에 보존 기간이 지나 지워진 요청은 목록에 없다.
  if (result?.rows.length === 0) return <p className="border-t border-border p-4 type-body text-text-muted">남아 있는 요청이 없습니다. 보존 기간이 지나 삭제되었을 수 있습니다.</p>;

  const withStatus = statusCode === undefined;
  const total = result?.total ?? count;
  const rows: (ApiRequest | null)[] = result?.rows ?? Array.from({ length: Math.min(count, LIMIT) }, () => null);
  const endCell = 'hidden whitespace-nowrap px-4 py-1.5 text-right tabular-nums @xl:table-cell';
  const firstLine = 'flex min-h-8 items-center justify-end';
  return <>{failure}<div className="@container border-t border-border">
    {!result && <span role="status" className="sr-only">최근 요청을 불러오는 중…</span>}
    <table aria-label={`${method} ${path} 최근 요청`} aria-busy={!result} className="w-full table-fixed border-b border-border type-caption">
      <thead><tr>
        <th scope="col" className={HEAD_CELL}>최근 요청</th>
        {withStatus && <th scope="col" className={`hidden w-20 @xl:table-cell ${HEAD_CELL_END}`}>상태 코드</th>}
        <th scope="col" className={`hidden w-28 @xl:table-cell ${HEAD_CELL_END}`}>응답 시간</th>
        <th scope="col" className={`hidden w-36 @xl:table-cell ${HEAD_CELL_END}`}>시작</th>
      </tr></thead>
      <tbody>{rows.map((request, index) => request === null
        ? <tr key={index} aria-hidden="true" className="border-t border-border">
          <td colSpan={withStatus ? 4 : 3} className="px-4 py-1.5">
            <div className="flex min-h-8 items-center max-sm:min-h-11"><Skeleton className="h-3 w-2/5" /></div>
            <div className="pb-1.5 type-caption-stack @xl:hidden">&nbsp;</div>
          </td>
        </tr>
        : <tr key={request.id} {...(request.traceId ? tableRowLinkHandlers : {})} className={`border-t border-border align-top ${request.traceId ? 'table-row-link transition-colors hover:bg-surface-hover' : ''}`}>
          <td className="min-w-0 px-4 py-1.5">
            <RequestPath request={request} onSelect={onOpenTrace} />
            <div className="flex flex-wrap gap-x-3 pb-1.5 type-caption-stack tabular-nums text-text-muted @xl:hidden">
              {withStatus && <span className={statusClass(request.statusCode)}>{request.statusCode}</span>}
              <span><RequestDuration request={request} /></span>
              <span>{formatDateTime(request.createdAt)}</span>
            </div>
          </td>
          {withStatus && <td className={`${endCell} ${statusClass(request.statusCode)}`}><span className={firstLine}>{request.statusCode}</span></td>}
          <td className={`${endCell} text-text`}><span className={firstLine}><RequestDuration request={request} /></span></td>
          <td className={`${endCell} text-text-muted`}><span className={firstLine}>{formatDateTime(request.createdAt)}</span></td>
        </tr>)}</tbody>
    </table>
    {total > LIMIT && <div className="py-2">
      <Button variant="ghost" size="sm" className="px-4" onClick={onShowAll}>요청 {total.toLocaleString()}건 모두 보기</Button>
    </div>}
  </div></>;
}
