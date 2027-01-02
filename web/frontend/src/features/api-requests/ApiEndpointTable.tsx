import { Fragment, useCallback, useRef, type ReactNode } from 'react';
import { Button, ExpandToggle, HEAD_CELL, HEAD_CELL_END, LoadErrorBanner, NoValue, useVisibleColumnCount } from '../../components/common';
import { Sparkline } from '../../components/charts';
import { api, type ApiEndpointStat, type TrafficSource } from '../../services/api';
import { staleClass, useHeldQuery } from '../../hooks/useHeldQuery';
import { withUnit } from '../../utils/incidentFormat';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import type { TraceTarget } from '../traces/components/TracePanel';
import { OwnerName } from '../servers/components/OwnerName';
import { ownerOf, type ServerTarget } from '../servers/serverTargets';
import { GroupRequests } from './GroupRequests';
import { ATTENTION_ERROR_RATE, errorRateText, expandLabel, fillSlots, ownerKey, requestStep, type RequestGroup } from './requestInsights';
import { useOpenRows } from './useOpenRows';
import type { RequestWindow } from './useRequestQuery';
import { Skeleton } from '../../components/skeleton';

const LIMIT = 10;

const endpointName = (row: ApiEndpointStat) => `${row.method} ${row.path}`;
const endpointKey = (row: ApiEndpointStat) => `${ownerKey(row)} ${endpointName(row)}`;
const rate = (row: ApiEndpointStat) => row.count > 0 ? row.errorCount / row.count * 100 : 0;
const p95 = (row: ApiEndpointStat) => row.timed > 0 ? withUnit(row.p95.toLocaleString(), 'ms') : null;

/**
 * "어느 API가 문제인가"에 답하는 표. 서버가 오류 수 → p95 순으로 앞의 200개까지 준다. p95 추이는 조회 기간 전체의 구간별 값이고,
 * 요청·오류율·p95는 `window`(차트에서 고른 구간이 있으면 그 구간)의 값이다. 언제 어떤 오류가 났는지는 위 오류 유형이 말한다.
 * 행을 누르면 그 자리에서 그 method + template의 최근 요청이 펼쳐진다(GroupRequests).
 */
export function ApiEndpointTable({ source, window, series, targets, refreshKey, onOpenTrace, onShowAll }: {
  source: TrafficSource; window: RequestWindow; series: RequestWindow; refreshKey: number;
  onOpenTrace: (traceId: string, target?: TraceTarget) => void;
  /** 서버 전체의 표일 때 그 서버의 대상. 줄마다 대상 이름을 보인다. */
  targets?: ServerTarget[];
  /** 펼친 요청 아래의 `모두 보기`. */
  onShowAll: (group: RequestGroup) => void;
}) {
  const subject = JSON.stringify(source);
  // 고른 구간의 시작. 구간을 고르지 않았으면 비어 있다.
  const scope = window.from !== series.from || window.to !== series.to ? window.from : '';

  const load = useCallback(async () => {
    const source = JSON.parse(subject);
    // 기간 전체면 요청 추이와 같은 답을 나눠 갖고, 고른 구간이면 그 구간의 표만 묻는다.
    const data = scope ? await api.getRequestEndpoints(source, { ...window, series }) : (await api.getRequestOverview(source, window)).endpoints;
    return { data, window, series, scope };
  }, [subject, window, series, scope]);
  const { data: held, stale, error, retry, retrying } = useHeldQuery(load, subject, `${requestStep(series)} ${scope}`, refreshKey);

  const rows = held?.data.endpoints ?? [];
  const rowsView = useOpenRows(rows, endpointKey, LIMIT, 'endpoints');
  const tableRef = useRef<HTMLTableElement>(null);
  const span = useVisibleColumnCount(tableRef, targets ? 7 : 6, rows.length > 0);
  const total = held?.data.total ?? 0;
  // 제목(h2)은 불러오는 중·실패에도 남긴다. 제목이 상태마다 생겼다 사라지면 제목 탐색과 화면 자리가 흔들렸다.
  const frame = (meta: ReactNode, body: ReactNode) => <section aria-label="Endpoint" className="space-y-heading">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="type-section-title text-text">Endpoint</h2>
      <p role="status" className="type-caption tabular-nums text-text-muted">{meta}</p>
    </div>
    {body}
  </section>;

  const failure = error !== null && <LoadErrorBanner inline title={held ? '최신 Endpoint 요약을 불러오지 못했습니다' : 'Endpoint 요약을 불러오지 못했습니다'} message={held ? '이전에 불러온 정보입니다.' : error} retryLabel="Endpoint 다시 불러오기" onRetry={retry} retrying={retrying} />;
  if (!held) return failure ? frame(null, failure) : frame(<span className="sr-only">Endpoint 요약을 불러오는 중…</span>, <Skeleton className="h-32 rounded-xl" />);
  if (rows.length === 0) return held.scope || failure ? frame(null, <>{failure}{held.scope && <p className="type-body text-text-muted">{stale ? 'Endpoint 요약을 불러오는 중…' : '이 구간에 요청 없음'}</p>}</>) : null; // 아래 요청 목록의 빈 상태가 설명한다

  // 칸은 위쪽 맞춤이고 값은 끝 칸의 펼침 버튼(32px, 휴대폰 44px)과 같은 높이의 줄 가운데에 선다: 접힌 p95 줄이 붙은 행에서도 첫 줄이 한 높이다.
  const numberCell = 'whitespace-nowrap px-4 py-1.5 text-right tabular-nums';
  const firstLine = (value: ReactNode) => <span className="flex min-h-8 items-center justify-end max-sm:min-h-11">{value}</span>;
  return frame(!stale ? `${total.toLocaleString()}개, 오류 많은 순` : <span className="sr-only">Endpoint 요약을 불러오는 중…</span>, <>{failure}<div aria-busy={stale} className={`@container table-bleed ${staleClass(stale)}`}>
      <table ref={tableRef} aria-label="Endpoint 목록" className="w-full table-fixed border-b border-border type-caption">
        <thead><tr>
          {/* 섹션 제목이 이미 `Endpoint`라 첫 열 머리는 내용 이름(경로)이다. */}
          <th scope="col" className={HEAD_CELL}>경로</th>
          {targets && <th scope="col" className={`hidden w-44 @3xl:table-cell @5xl:w-56 ${HEAD_CELL}`}>대상</th>}
          <th scope="col" className={`w-18 sm:w-24 ${HEAD_CELL_END}`}>요청</th>
          <th scope="col" className={`w-20 sm:w-24 ${HEAD_CELL_END}`}>오류율</th>
          <th scope="col" className={`hidden w-24 @xl:table-cell ${HEAD_CELL_END}`}>p95</th>
          <th scope="col" className={`hidden w-32 @3xl:table-cell ${HEAD_CELL_END}`}>p95 추이</th>
          <th scope="col" className="w-12 sm:w-16"><span className="sr-only">펼치기</span></th>
        </tr></thead>
        <tbody>{rowsView.shown.map(row => {
          const open = rowsView.isOpen(row);
          const owner = targets && ownerOf(targets, row)?.source;
          const group = { serviceId: row.serviceId, agentId: row.agentId, serviceName: row.serviceName, method: row.method, path: row.path };
          const latency = p95(row) ?? <NoValue reason="측정하지 않음" />;
          return <Fragment key={endpointKey(row)}><tr {...tableRowLinkHandlers} className="table-row-link border-t border-border align-top transition-colors hover:bg-surface-hover">
            <td className="min-w-0 px-4 py-1.5">
              <span className="flex min-h-8 items-center max-sm:min-h-11"><span className="flex min-w-0 items-baseline gap-2 font-mono"><span className="shrink-0 text-text-muted">{row.method}</span><span className="min-w-0 break-all text-text">{row.path}</span></span></span>
              {targets && <p className="pb-1.5 text-text-muted @3xl:hidden"><OwnerName targets={targets} row={row} /></p>}
              <p className="pb-1.5 tabular-nums text-text-muted @xl:hidden">p95 {latency}</p>
            </td>
            {targets && <td className="hidden min-w-0 px-4 py-1.5 @3xl:table-cell"><span className="flex min-h-8 items-center"><OwnerName targets={targets} row={row} /></span></td>}
            <td className={`${numberCell} text-text`}>{firstLine(row.count.toLocaleString())}</td>
            {/* 오류율은 확인 필요 기준(최근 판정과 같은 20%) 이상일 때만 빨강이다. 오류가 있기만 하면 칠하던 때는 4.8%와 22.6%가 같은 빨강이라 급한 행을 고르지 못했다. */}
            <td className={`${numberCell} ${rate(row) >= ATTENTION_ERROR_RATE ? 'text-crit-text' : 'text-text'}`}>{firstLine(errorRateText(row.errorCount, row.count))}</td>
            <td className={`hidden ${numberCell} text-text @xl:table-cell`}>{firstLine(latency)}</td>
            <td className="hidden px-4 py-1.5 @3xl:table-cell">{firstLine(row.timed > 0 ? <Sparkline values={fillSlots(row.series, held.series, point => point.p95 > 0 ? point.p95 : null, null)} /> : <NoValue reason="측정하지 않음" />)}</td>
            <td className="py-1.5 pr-1 text-right sm:pr-4">
              <ExpandToggle data-row-link expanded={open} label={`${endpointName(row)} 최근 요청`} onClick={() => rowsView.toggle(row)} />
            </td>
          </tr>
          {open && <tr><td colSpan={span} className="@2xl:pr-4 @2xl:pl-8">
            <GroupRequests source={owner ?? source} window={held.window} count={row.count} onOpenTrace={(traceId) => onOpenTrace(traceId, owner)} group={group} onShowAll={() => onShowAll(group)} />
          </td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
      {rows.length > LIMIT && <div className="py-2">
        <Button variant="ghost" size="sm" aria-expanded={rowsView.expanded} className="px-4" onClick={rowsView.toggleExpanded}>{rowsView.expanded ? '상위 10개만 보기' : expandLabel(rows.length, total)}</Button>
      </div>}
    </div></>);
}
