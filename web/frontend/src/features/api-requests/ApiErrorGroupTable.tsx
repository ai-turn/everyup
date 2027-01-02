import { Fragment, useCallback, useRef, type ReactNode } from 'react';
import { Button, ExpandToggle, HEAD_CELL, HEAD_CELL_END, LoadErrorBanner, Tooltip, useVisibleColumnCount } from '../../components/common';
import { LEVEL_MARK, TrendCells } from '../../components/charts';
import { api, type TrafficSource } from '../../services/api';
import { staleClass, useHeldQuery } from '../../hooks/useHeldQuery';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import { formatFullDateTime, formatIncidentTime } from '../../utils/incidentFormat';
import type { TraceTarget } from '../traces/components/TracePanel';
import { OwnerName } from '../servers/components/OwnerName';
import { ownerOf, type ServerTarget } from '../servers/serverTargets';
import { GroupRequests } from './GroupRequests';
import { expandLabel, fillSlots, groupKey, requestStep, type RequestGroup } from './requestInsights';
import { useOpenRows } from './useOpenRows';
import { statusClass, type RequestWindow } from './useRequestQuery';
import { Skeleton } from '../../components/skeleton';

/** 처음에 보이는 묶음 수. 휴대폰에서 일곱 묶음이 아래 요청 목록을 화면 세 개만큼 밀어냈다. 나머지는 그 자리에서 펼친다. */
const LIMIT = 3;

/**
 * "오류가 있었다면 언제, 어떤 API에서 났는가"에 답하는 표(DESIGN.md §4.2 요청 화면). 같은 Endpoint가 같은 상태 코드·메시지로
 * 실패한 요청을 하나로 센다. 5xx가 먼저, 많은 순이고 서버가 앞의 200개까지 준다. 제목 줄의 건수는 자르지 않은 전체의 합계다. 행을 누르면 그 자리에서 최근 요청이 펼쳐진다(GroupRequests).
 * 추이는 조회 기간 전체의 구간별 건수이고, 건수·처음·마지막은 `window`(고른 구간이 있으면 그 구간)의 값이다.
 */
export function ApiErrorGroupTable({ source, window, series, targets, refreshKey, onOpenTrace, onShowAll }: {
  source: TrafficSource;
  /** 건수를 세는 창. 차트에서 구간을 골랐으면 그 구간이다. */
  window: RequestWindow;
  /** 추이 칸의 창(조회 기간 전체). */
  series: RequestWindow;
  refreshKey: number;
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
    const data = scope ? await api.getRequestErrors(source, { ...window, series }) : (await api.getRequestOverview(source, window)).errors;
    return { data, window, series, scope };
  }, [subject, window, series, scope]);
  const { data: held, stale, error, retry, retrying } = useHeldQuery(load, subject, `${requestStep(series)} ${scope}`, refreshKey);

  const rows = held?.data.groups ?? [];
  const rowsView = useOpenRows(rows, groupKey, LIMIT, 'errors');
  const tableRef = useRef<HTMLTableElement>(null);
  const span = useVisibleColumnCount(tableRef, targets ? 8 : 7, rows.length > 0);
  const { total = 0, count5xx = 0, count4xx = 0, countOtel = 0 } = held?.data ?? {};
  // 제목(h2)은 불러오는 중·실패에도 남긴다. 제목이 상태마다 생겼다 사라지면 제목 탐색과 화면 자리가 흔들렸다.
  const frame = (meta: ReactNode, body: ReactNode) => <section aria-label="오류 유형" className="space-y-heading">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="type-section-title text-text">오류 유형</h2>
      <p role="status" className="type-caption tabular-nums text-text-muted">{meta}</p>
    </div>
    {body}
  </section>;

  const failure = error !== null && <LoadErrorBanner inline title={held ? '최신 오류 유형을 불러오지 못했습니다' : '오류 유형을 불러오지 못했습니다'} message={held ? '이전에 불러온 정보입니다.' : error} retryLabel="오류 유형 다시 불러오기" onRetry={retry} retrying={retrying} />;
  if (!held) return failure ? frame(null, failure) : frame(<span className="sr-only">오류 유형을 불러오는 중…</span>, <Skeleton className="h-24 rounded-xl" />);
  if (rows.length === 0) return frame(null, <>{failure}<p className="type-body text-text-muted">{stale ? '오류 유형을 불러오는 중…' : held.scope ? '이 구간에 오류 없음' : '이 기간에 오류 없음'}</p></>);

  const summary = [`${total.toLocaleString()}개`, count5xx > 0 ? `5xx ${count5xx.toLocaleString()}건` : '', count4xx > 0 ? `4xx ${count4xx.toLocaleString()}건` : '', countOtel > 0 ? `OpenTelemetry 오류 ${countOtel.toLocaleString()}건` : ''].filter(Boolean).join(', ');

  // 칸은 위쪽 맞춤이고 값은 끝 칸의 펼침 버튼(32px, 휴대폰 44px)과 같은 높이의 줄 가운데에 선다. 위아래 6px이라 한 줄 행이 44px이다(§4.5).
  const firstLine = (value: ReactNode, end = true) => <span className={`flex min-h-8 items-center ${end ? 'justify-end' : ''} max-sm:min-h-11`}>{value}</span>;
  return frame(!stale ? summary : <span className="sr-only">오류 유형을 불러오는 중…</span>, <>{failure}<div aria-busy={stale} className={`@container table-bleed ${staleClass(stale)}`}>
      <table ref={tableRef} aria-label="오류 유형 목록" className="w-full table-fixed border-b border-border type-caption">
        <thead><tr>
          <th scope="col" className={`w-18 max-sm:pr-0 sm:w-20 ${HEAD_CELL}`}>상태 코드</th>
          {targets && <th scope="col" className={`hidden w-36 @4xl:table-cell @5xl:w-44 ${HEAD_CELL}`}>대상</th>}
          <th scope="col" className={`hidden w-44 @2xl:table-cell ${targets ? '@5xl:w-52' : '@4xl:w-72'} ${HEAD_CELL}`}>Endpoint</th>
          <th scope="col" className={HEAD_CELL}>메시지</th>
          <th scope="col" className={`w-14 max-sm:pl-0 sm:w-20 ${HEAD_CELL_END}`}>건수</th>
          <th scope="col" className={`hidden w-32 @3xl:table-cell @5xl:w-40 ${HEAD_CELL_END}`}>처음 · 마지막</th>
          <th scope="col" className={`hidden w-32 @xl:table-cell ${HEAD_CELL_END}`}>오류 추이</th>
          <th scope="col" className="w-12 sm:w-16"><span className="sr-only">펼치기</span></th>
        </tr></thead>
        <tbody>{rowsView.shown.map(row => {
          const open = rowsView.isOpen(row);
          const owner = targets && ownerOf(targets, row)?.source;
          const group = { serviceId: row.serviceId, agentId: row.agentId, serviceName: row.serviceName, method: row.method, path: row.path, statusCode: row.statusCode, message: row.message };
          const first = formatIncidentTime(row.firstAt), last = formatIncidentTime(row.lastAt);
          return <Fragment key={groupKey(row)}><tr {...tableRowLinkHandlers} className="table-row-link border-t border-border align-top transition-colors hover:bg-surface-hover">
            <td className={`px-4 py-1.5 font-mono tabular-nums ${statusClass(row.statusCode)}`}>{firstLine(row.statusCode, false)}</td>
            {targets && <td className="hidden min-w-0 px-4 py-1.5 @4xl:table-cell">{firstLine(<OwnerName targets={targets} row={row} />, false)}</td>}
            <td className="hidden min-w-0 px-4 py-1.5 @2xl:table-cell">
              {firstLine(<span className="flex min-w-0 items-baseline gap-2 font-mono"><span className="shrink-0 text-text-muted">{row.method}</span><span className="min-w-0 break-all text-text">{row.path}</span></span>, false)}
            </td>
            <td className="min-w-0 px-4 py-1.5">
              {firstLine(<span className="min-w-0 wrap-anywhere font-mono text-text">{row.message || <span className="text-text-faint">메시지 없음</span>}</span>, false)}
              {/* 좁은 표에서는 Endpoint와 시각이 메시지 아래 줄이다(Endpoint 표가 p95를 접는 것과 같다). */}
              {targets && <p className="text-text-muted @4xl:hidden"><OwnerName targets={targets} row={row} /></p>}
              <p className="break-all font-mono text-text-muted @2xl:hidden"><span className="text-text-faint">{row.method}</span> {row.path}</p>
              <p className="pb-1.5 tabular-nums text-text-muted @3xl:hidden">{first === last ? first : `${first} · ${last}`}</p>
            </td>
            {/* 건수는 중립이다. 상태색은 코드와 추이가 싣는다: 코드·건수·추이가 모두 빨강이면 빨강이 "0이 아님"을 뜻했다(DESIGN §5.3). */}
            <td className="whitespace-nowrap px-4 py-1.5 text-right tabular-nums text-text max-sm:pl-0">{firstLine(row.count.toLocaleString())}</td>
            <td className="hidden whitespace-nowrap px-4 py-1.5 text-right tabular-nums text-text-muted @3xl:table-cell">
              {firstLine(<Tooltip content={`${formatFullDateTime(row.firstAt)} ~ ${formatFullDateTime(row.lastAt)}`}><span>{first === last ? first : `${first} · ${last}`}</span></Tooltip>)}
            </td>
            <td className="hidden px-4 py-1.5 @xl:table-cell">
              {firstLine(<TrendCells values={fillSlots(row.series, held.series, point => point.count, 0)} mark={row.statusCode >= 500 ? LEVEL_MARK.error : LEVEL_MARK.warn} />)}
            </td>
            <td className="py-1.5 pr-1 text-right sm:pr-4">
              <ExpandToggle data-row-link expanded={open} label={`${row.statusCode} ${row.message || '메시지 없음'}, ${row.method} ${row.path} 최근 요청`} onClick={() => rowsView.toggle(row)} />
            </td>
          </tr>
          {open && <tr><td colSpan={span} className="@2xl:pr-4 @2xl:pl-20">
            <GroupRequests source={owner ?? source} window={held.window} count={row.count} onOpenTrace={(traceId) => onOpenTrace(traceId, owner)} group={group} onShowAll={() => onShowAll(group)} />
          </td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
      {rows.length > LIMIT && <div className="py-2">
        <Button variant="ghost" size="sm" aria-expanded={rowsView.expanded} className="px-4" onClick={rowsView.toggleExpanded}>{rowsView.expanded ? `상위 ${LIMIT}개만 보기` : expandLabel(rows.length, total)}</Button>
      </div>}
    </div></>);
}
