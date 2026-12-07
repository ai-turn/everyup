import { useEffect, useState, type ReactNode } from 'react';
import { Button, LoadErrorBanner, NoValue, Tooltip } from '../../components/common';
import { api, type ApiEndpointStat, type ApiEndpointStats } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatFullDateTime, formatIncidentTime } from '../../utils/incidentFormat';
import type { TraceTarget } from '../traces/components/TracePanel';
import type { RequestWindow } from './useRequestQuery';

const LIMIT = 10;

export interface EndpointKey { method: string; path: string }

const rate = (row: ApiEndpointStat) => row.count > 0 ? row.errorCount / row.count * 100 : 0;
const p95 = (row: ApiEndpointStat) => row.timed > 0 ? `${row.p95.toLocaleString()}ms` : null;

/**
 * "어느 API가 문제인가"에 답하는 표. 서버가 오류 수 → p95 순으로 준다.
 * Endpoint 버튼으로 고르면 아래 요청 목록이 그 method + template로 걸러진다(경로 검색 q는 부분 일치라 /orders가 /orders/:id/cancel까지 잡는다).
 */
export function ApiEndpointTable({ source, window, refreshKey, selected, onSelect }: {
  source: TraceTarget; window: RequestWindow; refreshKey: number;
  selected?: EndpointKey; onSelect: (endpoint: EndpointKey | null) => void;
}) {
  const [result, setResult] = useState<{ data: ApiEndpointStats | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [retryKey, setRetryKey] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : '';
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';

  useEffect(() => {
    let active = true;
    const load = async () => {
      setResult(previous => ({ ...previous, loading: true, error: null }));
      try {
        const data = await (observedServiceId
          ? api.getObservedServiceRequestEndpoints(observedServiceId, window)
          : api.getAgentServiceRequestEndpoints(agentId, serviceKey, window));
        if (active) setResult({ data, error: null, loading: false });
      } catch (error) {
        if (active) setResult({ data: null, error: getErrorMessage(error), loading: false });
      }
    };
    void load();
    return () => { active = false; };
  }, [agentId, serviceKey, observedServiceId, window, refreshKey, retryKey]);

  const rows = result.data?.endpoints ?? [];
  // 제목(h2)은 불러오는 중·실패에도 남긴다. 제목이 상태마다 생겼다 사라지면 제목 탐색과 화면 자리가 흔들렸다.
  const frame = (meta: ReactNode, body: ReactNode) => <section aria-label="Endpoint" className="space-y-heading">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="type-card-title text-text">Endpoint</h2>
      <p role="status" className="type-caption tabular-nums text-text-muted">{meta}</p>
    </div>
    {body}
  </section>;

  if (result.loading && !result.data) {
    return frame(<span className="sr-only">Endpoint 요약을 불러오는 중…</span>, <div aria-hidden="true" className="h-32 rounded-xl bg-surface-hover" />);
  }
  if (result.error) {
    return frame(null, <LoadErrorBanner inline title="Endpoint 요약을 불러오지 못했습니다" message={result.error} retryLabel="Endpoint 다시 시도" onRetry={() => setRetryKey(key => key + 1)} />);
  }
  if (result.data?.truncated) {
    return frame(null, <p className="type-body text-text-muted">조회 범위의 요청이 많아 Endpoint 요약을 표시하지 못했습니다. 기간을 줄이세요.</p>);
  }
  if (rows.length === 0) return null; // 아래 요청 목록의 빈 상태가 설명한다

  const isSelected = (row: ApiEndpointStat) => row.method === selected?.method && row.path === selected?.path;
  const selectedIndex = rows.findIndex(isSelected);
  const shown = expanded || selectedIndex >= LIMIT ? rows : rows.slice(0, LIMIT);
  const pick = (row: ApiEndpointStat) => onSelect(isSelected(row) ? null : { method: row.method, path: row.path });

  // 칸은 위쪽 맞춤이고 숫자는 첫 칸의 버튼(32px, 휴대폰 44px)과 같은 높이의 줄 가운데에 선다: 접힌 p95 줄이 붙은 행에서도 첫 줄이 한 높이다.
  const numberCell = 'px-4 cell text-right tabular-nums';
  const firstLine = (value: ReactNode) => <span className="flex min-h-8 items-center justify-end max-sm:min-h-11">{value}</span>;
  return frame(`${rows.length}개, 오류 많은 순`, <div className="@container table-bleed">
      <table aria-label="Endpoint 목록" className="w-full table-fixed type-caption">
        <thead className="border-b border-border"><tr>
          <th scope="col" className="px-4 pt-2.5 pb-2 text-left type-label-sm text-text-faint">Endpoint</th>
          <th scope="col" className="w-16 px-4 pt-2.5 pb-2 text-right sm:w-20 type-label-sm text-text-faint">요청</th>
          <th scope="col" className="w-20 px-4 pt-2.5 pb-2 text-right type-label-sm text-text-faint">오류율</th>
          <th scope="col" className="hidden w-24 px-4 pt-2.5 pb-2 text-right @xl:table-cell type-label-sm text-text-faint">p95</th>
          <th scope="col" className="hidden w-32 px-4 pt-2.5 pb-2 text-right @2xl:table-cell type-label-sm text-text-faint">마지막 오류</th>
        </tr></thead>
        <tbody>{shown.map(row => {
          const active = isSelected(row);
          const latency = p95(row) ?? <NoValue reason="측정하지 않음" />;
          return <tr key={`${row.method} ${row.path}`} className={`align-top transition-colors ${active ? 'bg-surface-hover' : 'hover:bg-surface-hover'}`}>
            <td className="min-w-0 px-4 cell">
              {/* 고른 행은 채움만이 아니라 경로의 밑줄과 굵기로도 말한다: 채움은 hover와 같고 강제 색상 모드에서 지워진다. */}
              <Tooltip content={`${row.method} ${row.path}`} overflow>
                <Button type="button" variant="text" size="sm" aria-pressed={active}
                  aria-label={`${row.method} ${row.path} 요청만 보기`}
                  onClick={() => pick(row)}
                  className="group -ml-3 min-w-0 max-w-full max-sm:h-11">
                  <span className="shrink-0 font-mono text-text-muted">{row.method}</span>
                  <span data-overflow className={`truncate font-mono underline-offset-2 group-hover:underline group-focus-visible:underline ${active ? 'underline decoration-2' : ''}`}>{row.path}</span>
                </Button>
              </Tooltip>
              <p className="tabular-nums text-text-muted @xl:hidden">p95 {latency}</p>
            </td>
            <td className={`${numberCell} text-text`}>{firstLine(row.count.toLocaleString())}</td>
            <td className={`${numberCell} ${row.errorCount ? 'text-crit-text' : 'text-text'}`}>{firstLine(`${rate(row).toFixed(1)}%`)}</td>
            <td className={`hidden ${numberCell} text-text @xl:table-cell`}>{firstLine(latency)}</td>
            <td className={`hidden whitespace-nowrap ${numberCell} text-text-muted @2xl:table-cell`}>
              {firstLine(row.lastErrorAt
                ? <Tooltip content={formatFullDateTime(row.lastErrorAt)}><span>{formatIncidentTime(row.lastErrorAt)}</span></Tooltip>
                : <NoValue reason="이 기간에 오류 없음" />)}
            </td>
          </tr>;
        })}</tbody>
      </table>
      {rows.length > LIMIT && selectedIndex < LIMIT && <div className="px-4 py-2">
        <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? '상위 10개만 보기' : `모두 보기 (${rows.length}개)`}</Button>
      </div>}
    </div>);
}
