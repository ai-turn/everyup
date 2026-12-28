import { useEffect, useState, type ReactNode } from 'react';
import { Button, HEAD_CELL, HEAD_CELL_END, LoadErrorBanner, NoValue, Tooltip } from '../../components/common';
import { Sparkline } from '../../components/charts';
import { api, type ApiEndpointStat, type ApiEndpointStats } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { withUnit } from '../../utils/incidentFormat';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import type { TraceTarget } from '../traces/components/TracePanel';
import { ATTENTION_ERROR_RATE, errorRateText, expandLabel, fillSlots } from './requestInsights';
import type { RequestWindow } from './useRequestQuery';
import { Skeleton } from '../../components/skeleton';

const LIMIT = 10;

export interface EndpointKey { method: string; path: string }

const rate = (row: ApiEndpointStat) => row.count > 0 ? row.errorCount / row.count * 100 : 0;
const p95 = (row: ApiEndpointStat) => row.timed > 0 ? withUnit(row.p95.toLocaleString(), 'ms') : null;

/**
 * "어느 API가 문제인가"에 답하는 표. 서버가 오류 수 → p95 순으로 앞의 200개까지 준다. p95 추이는 조회 기간 전체의 구간별 값이고,
 * 요청·오류율·p95는 `window`(차트에서 고른 구간이 있으면 그 구간)의 값이다. 언제 어떤 오류가 났는지는 위 오류 유형이 말한다.
 * Endpoint 버튼으로 고르면 아래 요청 목록이 그 method + template로 걸러진다(경로 검색 q는 부분 일치라 /orders가 /orders/:id/cancel까지 잡는다).
 */
export function ApiEndpointTable({ source, window, series, bucketMins, refreshKey, selected, onSelect }: {
  source: TraceTarget; window: RequestWindow; series: RequestWindow; bucketMins: number; refreshKey: number;
  selected?: EndpointKey; onSelect: (endpoint: EndpointKey | null) => void;
}) {
  const [result, setResult] = useState<{ data: ApiEndpointStats | null; error: string | null; loading: boolean; scope: string }>({ data: null, error: null, loading: true, scope: '' });
  const [retryKey, setRetryKey] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : '';
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';
  // 고른 구간의 시작. 구간을 고르지 않았으면 비어 있다.
  const scope = window.from !== series.from || window.to !== series.to ? window.from : '';

  useEffect(() => {
    let active = true;
    const load = async () => {
      setResult(previous => ({ ...previous, loading: true, error: null }));
      try {
        const params = { ...window, bucketMins, ...(scope ? { series } : {}) };
        const data = await (observedServiceId
          ? api.getObservedServiceRequestEndpoints(observedServiceId, params)
          : api.getAgentServiceRequestEndpoints(agentId, serviceKey, params));
        if (active) setResult({ data, error: null, loading: false, scope });
      } catch (error) {
        if (active) setResult({ data: null, error: getErrorMessage(error), loading: false, scope });
      }
    };
    void load();
    return () => { active = false; };
  }, [agentId, serviceKey, observedServiceId, window, series, scope, bucketMins, refreshKey, retryKey]);

  const rows = result.data?.endpoints ?? [];
  const total = result.data?.total ?? 0;
  // 제목(h2)은 불러오는 중·실패에도 남긴다. 제목이 상태마다 생겼다 사라지면 제목 탐색과 화면 자리가 흔들렸다.
  const frame = (meta: ReactNode, body: ReactNode) => <section aria-label="Endpoint" className="space-y-heading">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="type-section-title text-text">Endpoint</h2>
      <p role="status" className="type-caption tabular-nums text-text-muted">{meta}</p>
    </div>
    {body}
  </section>;

  if (result.loading && !result.data) {
    return frame(<span className="sr-only">Endpoint 요약을 불러오는 중…</span>, <Skeleton className="h-32 rounded-xl" />);
  }
  if (result.error) {
    return frame(null, <LoadErrorBanner inline title="Endpoint 요약을 불러오지 못했습니다" message={result.error} retryLabel="Endpoint 다시 불러오기" onRetry={() => setRetryKey(key => key + 1)} />);
  }
  if (rows.length === 0) return result.scope ? frame(null, <p className="type-body text-text-muted">이 구간에 요청 없음</p>) : null; // 아래 요청 목록의 빈 상태가 설명한다

  const isSelected = (row: ApiEndpointStat) => row.method === selected?.method && row.path === selected?.path;
  const selectedIndex = rows.findIndex(isSelected);
  const shown = expanded || selectedIndex >= LIMIT ? rows : rows.slice(0, LIMIT);
  const pick = (row: ApiEndpointStat) => onSelect(isSelected(row) ? null : { method: row.method, path: row.path });

  // 칸은 위쪽 맞춤이고 숫자는 첫 칸의 버튼(32px, 휴대폰 44px)과 같은 높이의 줄 가운데에 선다: 접힌 p95 줄이 붙은 행에서도 첫 줄이 한 높이다.
  const numberCell = 'whitespace-nowrap px-4 py-1.5 text-right tabular-nums';
  const firstLine = (value: ReactNode) => <span className="flex min-h-8 items-center justify-end max-sm:min-h-11">{value}</span>;
  return frame(result.scope === scope ? `${total.toLocaleString()}개, 오류 많은 순` : <span className="sr-only">Endpoint 요약을 불러오는 중…</span>, <div className="@container table-bleed">
      <table aria-label="Endpoint 목록" className="w-full table-fixed border-b border-border type-caption">
        <thead><tr>
          {/* 섹션 제목이 이미 `Endpoint`라 첫 열 머리는 내용 이름(경로)이다. */}
          <th scope="col" className={HEAD_CELL}>경로</th>
          <th scope="col" className={`w-20 sm:w-24 ${HEAD_CELL_END}`}>요청</th>
          <th scope="col" className={`w-24 ${HEAD_CELL_END}`}>오류율</th>
          <th scope="col" className={`hidden w-24 @xl:table-cell ${HEAD_CELL_END}`}>p95</th>
          <th scope="col" className={`hidden w-32 @3xl:table-cell ${HEAD_CELL_END}`}>p95 추이</th>
        </tr></thead>
        <tbody>{shown.map(row => {
          const active = isSelected(row);
          const latency = p95(row) ?? <NoValue reason="측정하지 않음" />;
          return <tr key={`${row.method} ${row.path}`} {...tableRowLinkHandlers} className={`table-row-link border-t border-border align-top transition-colors ${active ? 'bg-surface-hover' : 'hover:bg-surface-hover'}`}>
            <td className="min-w-0 px-4 py-1.5">
              {/* 고른 행은 채움만이 아니라 경로의 밑줄과 굵기로도 말한다: 채움은 hover와 같고 강제 색상 모드에서 지워진다. */}
              <Tooltip content={`${row.method} ${row.path}`} overflow>
                <Button type="button" variant="text" size="sm" data-row-link aria-pressed={active}
                  aria-label={`${row.method} ${row.path} 요청만 보기`}
                  onClick={() => pick(row)}
                  className="group -ml-3 min-w-0 max-w-full gap-2">
                  <span className="shrink-0 font-mono font-normal text-text-muted">{row.method}</span>
                  <span data-overflow className={`truncate font-mono underline-offset-2 group-hover:underline group-focus-visible:underline ${active ? 'underline decoration-2' : ''}`}>{row.path}</span>
                </Button>
              </Tooltip>
              <p className="pb-1.5 tabular-nums text-text-muted @xl:hidden">p95 {latency}</p>
            </td>
            <td className={`${numberCell} text-text`}>{firstLine(row.count.toLocaleString())}</td>
            {/* 오류율은 확인 필요 기준(최근 판정과 같은 20%) 이상일 때만 빨강이다. 오류가 있기만 하면 칠하던 때는 4.8%와 22.6%가 같은 빨강이라 급한 행을 고르지 못했다. */}
            <td className={`${numberCell} ${rate(row) >= ATTENTION_ERROR_RATE ? 'text-crit-text' : 'text-text'}`}>{firstLine(errorRateText(row.errorCount, row.count))}</td>
            <td className={`hidden ${numberCell} text-text @xl:table-cell`}>{firstLine(latency)}</td>
            <td className="hidden px-4 py-1.5 @3xl:table-cell">{firstLine(row.timed > 0 ? <Sparkline values={fillSlots(row.series, series, bucketMins, point => point.p95 > 0 ? point.p95 : null, null)} /> : <NoValue reason="측정하지 않음" />)}</td>
          </tr>;
        })}</tbody>
      </table>
      {rows.length > LIMIT && selectedIndex < LIMIT && <div className="py-2">
        <Button variant="ghost" size="sm" aria-expanded={expanded} className="px-4" onClick={() => setExpanded(value => !value)}>{expanded ? '상위 10개만 보기' : expandLabel(rows.length, total)}</Button>
      </div>}
    </div>);
}
