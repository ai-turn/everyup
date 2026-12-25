import { useEffect, useState, type ReactNode } from 'react';
import { Button, HEAD_CELL, HEAD_CELL_END, LoadErrorBanner, NoValue, Tooltip } from '../../components/common';
import { LEVEL_MARK, Sparkline, TrendCells } from '../../components/charts';
import { api, type ApiEndpointStat, type ApiEndpointStats } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatFullDateTime, formatIncidentTime, withUnit } from '../../utils/incidentFormat';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import type { TraceTarget } from '../traces/components/TracePanel';
import { ERROR_TREND_COLUMN, ATTENTION_ERROR_RATE, errorRateText, fillSlots } from './requestInsights';
import type { RequestWindow } from './useRequestQuery';
import { Skeleton } from '../../components/skeleton';

const LIMIT = 10;

export interface EndpointKey { method: string; path: string }

const rate = (row: ApiEndpointStat) => row.count > 0 ? row.errorCount / row.count * 100 : 0;
const p95 = (row: ApiEndpointStat) => row.timed > 0 ? withUnit(row.p95.toLocaleString(), 'ms') : null;

/**
 * "어느 API가 문제인가"에 답하는 표. 서버가 오류 수 → p95 순으로 준다. 오류·p95 추이는 조회 기간 전체의 구간별 값이고,
 * 요청·오류율·p95는 `window`(차트에서 고른 구간이 있으면 그 구간)의 값이다.
 * Endpoint 버튼으로 고르면 아래 요청 목록이 그 method + template로 걸러진다(경로 검색 q는 부분 일치라 /orders가 /orders/:id/cancel까지 잡는다).
 */
export function ApiEndpointTable({ source, window, series, bucketMins, refreshKey, selected, onSelect }: {
  source: TraceTarget; window: RequestWindow; series: RequestWindow; bucketMins: number; refreshKey: number;
  selected?: EndpointKey; onSelect: (endpoint: EndpointKey | null) => void;
}) {
  const [result, setResult] = useState<{ data: ApiEndpointStats | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [retryKey, setRetryKey] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : '';
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';
  const scoped = window.from !== series.from || window.to !== series.to;

  useEffect(() => {
    let active = true;
    const load = async () => {
      setResult(previous => ({ ...previous, loading: true, error: null }));
      try {
        const params = { ...series, bucketMins };
        const data = await (observedServiceId
          ? api.getObservedServiceRequestEndpoints(observedServiceId, params)
          : api.getAgentServiceRequestEndpoints(agentId, serviceKey, params));
        if (active) setResult({ data, error: null, loading: false });
      } catch (error) {
        if (active) setResult({ data: null, error: getErrorMessage(error), loading: false });
      }
    };
    void load();
    return () => { active = false; };
  }, [agentId, serviceKey, observedServiceId, series, bucketMins, refreshKey, retryKey]);

  // 고른 구간의 요청·오류율·p95는 추이에서 그 구간만 센다. 그 구간에 요청이 없던 Endpoint는 뺀다.
  const rows = (result.data?.endpoints ?? []).map(row => scoped ? narrow(row, window) : row).filter((row): row is ApiEndpointStat => row !== null)
    .sort((a, b) => b.errorCount - a.errorCount || b.p95 - a.p95 || b.count - a.count);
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
    return frame(null, <LoadErrorBanner inline title="Endpoint 요약을 불러오지 못했습니다" message={result.error} retryLabel="Endpoint 다시 시도" onRetry={() => setRetryKey(key => key + 1)} />);
  }
  if (result.data?.truncated) {
    return frame(null, <p className="type-body text-text-muted">조회 범위의 요청이 많아 Endpoint 요약을 표시하지 못했습니다. 기간을 줄이세요.</p>);
  }
  if (rows.length === 0) return scoped ? frame(null, <p className="type-body text-text-muted">이 구간에 요청 없음</p>) : null; // 아래 요청 목록의 빈 상태가 설명한다

  const isSelected = (row: ApiEndpointStat) => row.method === selected?.method && row.path === selected?.path;
  const selectedIndex = rows.findIndex(isSelected);
  const shown = expanded || selectedIndex >= LIMIT ? rows : rows.slice(0, LIMIT);
  const pick = (row: ApiEndpointStat) => onSelect(isSelected(row) ? null : { method: row.method, path: row.path });

  // 칸은 위쪽 맞춤이고 숫자는 첫 칸의 버튼(32px, 휴대폰 44px)과 같은 높이의 줄 가운데에 선다: 접힌 p95 줄이 붙은 행에서도 첫 줄이 한 높이다.
  const numberCell = 'whitespace-nowrap px-4 py-1.5 text-right tabular-nums';
  const firstLine = (value: ReactNode) => <span className="flex min-h-8 items-center justify-end max-sm:min-h-11">{value}</span>;
  return frame(`${rows.length}개, 오류 많은 순`, <div className="@container table-bleed">
      <table aria-label="Endpoint 목록" className="w-full table-fixed border-b border-border type-caption">
        <thead><tr>
          {/* 섹션 제목이 이미 `Endpoint`라 첫 열 머리는 내용 이름(경로)이다. */}
          <th scope="col" className={HEAD_CELL}>경로</th>
          <th scope="col" className={`w-20 sm:w-24 ${HEAD_CELL_END}`}>요청</th>
          <th scope="col" className={`w-24 ${HEAD_CELL_END}`}>오류율</th>
          <th scope="col" className={`hidden w-24 @xl:table-cell ${HEAD_CELL_END}`}>p95</th>
          <th scope="col" className={`hidden w-32 @3xl:table-cell ${HEAD_CELL_END}`}>p95 추이</th>
          <th scope="col" className={`hidden w-28 @4xl:table-cell ${HEAD_CELL_END}`}>마지막 오류</th>
          <th scope="col" className={`${ERROR_TREND_COLUMN} ${HEAD_CELL_END}`}>오류 추이</th>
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
            {/* 오류율은 높음 기준(최근 판정과 같은 20%) 이상일 때만 빨강이다. 오류가 있었다는 사실은 추이 칸이 말한다: 4.8%와 22.6%가 같은 빨강이면 급한 행을 고르지 못했다. */}
            <td className={`${numberCell} ${rate(row) >= ATTENTION_ERROR_RATE ? 'text-crit-text' : 'text-text'}`}>{firstLine(errorRateText(row.errorCount, row.count))}</td>
            <td className={`hidden ${numberCell} text-text @xl:table-cell`}>{firstLine(latency)}</td>
            <td className="hidden px-4 py-1.5 @3xl:table-cell">{firstLine(row.timed > 0 ? <Sparkline values={fillSlots(row.series, series, bucketMins, point => point.p95 > 0 ? point.p95 : null, null)} /> : <NoValue reason="측정하지 않음" />)}</td>
            <td className={`hidden whitespace-nowrap ${numberCell} text-text-muted @4xl:table-cell`}>
              {firstLine(row.lastErrorAt
                ? <Tooltip content={formatFullDateTime(row.lastErrorAt)}><span>{formatIncidentTime(row.lastErrorAt)}</span></Tooltip>
                : <NoValue reason="이 기간에 오류 없음" />)}
            </td>
            <td className="hidden px-4 py-1.5 @xl:table-cell">{firstLine(<TrendCells values={fillSlots(row.series, series, bucketMins, point => point.errorCount, 0)} mark={LEVEL_MARK.error} />)}</td>
          </tr>;
        })}</tbody>
      </table>
      {rows.length > LIMIT && selectedIndex < LIMIT && <div className="py-2">
        <Button variant="ghost" size="sm" aria-expanded={expanded} className="px-4" onClick={() => setExpanded(value => !value)}>{expanded ? '상위 10개만 보기' : `모두 보기 (${rows.length}개)`}</Button>
      </div>}
    </div>);
}

/** 고른 구간 안의 요청·오류·p95만 남긴다. 그 구간에 요청이 없던 Endpoint는 뺀다. */
function narrow(row: ApiEndpointStat, window: RequestWindow): ApiEndpointStat | null {
  const from = Date.parse(window.from), to = Date.parse(window.to);
  const inside = (row.series ?? []).filter(point => { const t = Date.parse(point.time); return t >= from && t <= to; });
  const count = inside.reduce((sum, point) => sum + point.count, 0);
  if (count === 0) return null;
  const timed = inside.filter(point => point.p95 > 0);
  return {
    ...row, count, errorCount: inside.reduce((sum, point) => sum + point.errorCount, 0),
    p95: timed.length ? Math.max(...timed.map(point => point.p95)) : 0, timed: timed.length,
    lastErrorAt: inside.some(point => point.errorCount > 0) ? row.lastErrorAt : undefined,
  };
}
