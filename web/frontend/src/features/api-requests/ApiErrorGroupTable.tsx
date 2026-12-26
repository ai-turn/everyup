import { useEffect, useState, type ReactNode } from 'react';
import { Button, HEAD_CELL, HEAD_CELL_END, LoadErrorBanner, Tooltip } from '../../components/common';
import { LEVEL_MARK, TrendCells } from '../../components/charts';
import { api, type ApiRequestErrorGroup, type ApiRequestErrorGroups } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { tableRowLinkHandlers } from '../../utils/tableRowLink';
import { formatFullDateTime, formatIncidentTime } from '../../utils/incidentFormat';
import type { TraceTarget } from '../traces/components/TracePanel';
import { fillSlots, groupKey, type ErrorGroupKey } from './requestInsights';
import { statusClass, type RequestWindow } from './useRequestQuery';
import { Skeleton } from '../../components/skeleton';

/** 처음에 보이는 묶음 수. 휴대폰에서 일곱 묶음이 아래 요청 목록을 화면 세 개만큼 밀어냈다. 나머지는 그 자리에서 펼친다. */
const LIMIT = 3;

/**
 * "오류가 있었다면 언제, 어떤 API에서 났는가"에 답하는 표(DESIGN.md §4.2 요청 화면). 같은 Endpoint가 같은 상태 코드·메시지로
 * 실패한 요청을 하나로 센다. 5xx(와 OTel 오류)가 먼저, 많은 순이고 4xx는 그 뒤다. 행을 고르면 아래 요청 목록이 그 묶음으로 걸러진다.
 * 추이는 조회 기간 전체의 구간별 건수이고, 건수·처음·마지막은 `window`(고른 구간이 있으면 그 구간)의 값이다.
 */
export function ApiErrorGroupTable({ source, window, series, bucketMins, refreshKey, selected, onSelect }: {
  source: TraceTarget;
  /** 건수를 세는 창. 차트에서 구간을 골랐으면 그 구간이다. */
  window: RequestWindow;
  /** 추이 칸의 창(조회 기간 전체). */
  series: RequestWindow;
  bucketMins: number;
  refreshKey: number;
  selected?: ErrorGroupKey;
  onSelect: (group: ErrorGroupKey | null) => void;
}) {
  const [result, setResult] = useState<{ data: ApiRequestErrorGroups | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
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
          ? api.getObservedServiceRequestErrors(observedServiceId, params)
          : api.getAgentServiceRequestErrors(agentId, serviceKey, params));
        if (active) setResult({ data, error: null, loading: false });
      } catch (error) {
        if (active) setResult({ data: null, error: getErrorMessage(error), loading: false });
      }
    };
    void load();
    return () => { active = false; };
  }, [agentId, serviceKey, observedServiceId, series, bucketMins, refreshKey, retryKey]);

  // 고른 구간의 건수·처음·마지막은 추이에서 그 구간만 센다(한 번 받은 묶음으로 두 창을 다 보인다).
  const rows = (result.data?.groups ?? []).map(group => scoped ? narrow(group, window) : group).filter((group): group is ApiRequestErrorGroup => group !== null);
  const total5xx = rows.filter(group => group.statusCode >= 500).reduce((sum, group) => sum + group.count, 0);
  const total4xx = rows.filter(group => group.statusCode >= 400 && group.statusCode < 500).reduce((sum, group) => sum + group.count, 0);
  const totalOtel = rows.filter(group => group.statusCode < 400).reduce((sum, group) => sum + group.count, 0);
  // 제목(h2)은 불러오는 중·실패에도 남긴다. 제목이 상태마다 생겼다 사라지면 제목 탐색과 화면 자리가 흔들렸다.
  const frame = (meta: ReactNode, body: ReactNode) => <section aria-label="오류 유형" className="space-y-heading">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="type-section-title text-text">오류 유형</h2>
      <p role="status" className="type-caption tabular-nums text-text-muted">{meta}</p>
    </div>
    {body}
  </section>;

  if (result.loading && !result.data) {
    return frame(<span className="sr-only">오류 유형을 불러오는 중…</span>, <Skeleton className="h-24 rounded-xl" />);
  }
  if (result.error) {
    return frame(null, <LoadErrorBanner inline title="오류 유형을 불러오지 못했습니다" message={result.error} retryLabel="오류 유형 다시 불러오기" onRetry={() => setRetryKey(key => key + 1)} />);
  }
  if (result.data?.truncated) {
    return frame(null, <p className="type-body text-text-muted">조회 기간의 요청이 너무 많아 오류 유형을 표시하지 못했습니다. 기간을 줄이세요.</p>);
  }
  if (rows.length === 0) return frame(null, <p className="type-body text-text-muted">{scoped ? '이 구간에 오류 없음' : '이 기간에 오류 없음'}</p>);

  const isSelected = (row: ApiRequestErrorGroup) => selected !== undefined && groupKey(row) === groupKey(selected);
  const selectedIndex = rows.findIndex(isSelected);
  const shown = expanded || selectedIndex >= LIMIT ? rows : rows.slice(0, LIMIT);
  const pick = (row: ApiRequestErrorGroup) => onSelect(isSelected(row) ? null : { method: row.method, path: row.path, statusCode: row.statusCode, message: row.message });
  const summary = [total5xx > 0 ? `5xx ${total5xx.toLocaleString()}건` : '', total4xx > 0 ? `4xx ${total4xx.toLocaleString()}건` : '', totalOtel > 0 ? `OpenTelemetry 오류 ${totalOtel.toLocaleString()}건` : ''].filter(Boolean).join(', ');

  // 칸은 위쪽 맞춤이고 값은 첫 칸의 버튼(32px, 휴대폰 44px)과 같은 높이의 줄 가운데에 선다. 위아래 6px이라 한 줄 행이 44px이다(§4.5).
  const firstLine = (value: ReactNode, end = true) => <span className={`flex min-h-8 items-center ${end ? 'justify-end' : ''} max-sm:min-h-11`}>{value}</span>;
  return frame(summary, <div className="@container table-bleed">
      <table aria-label="오류 유형 목록" className="w-full table-fixed border-b border-border type-caption">
        <thead><tr>
          <th scope="col" className={`w-20 ${HEAD_CELL}`}>상태 코드</th>
          <th scope="col" className={`hidden w-44 @2xl:table-cell @4xl:w-72 ${HEAD_CELL}`}>Endpoint</th>
          <th scope="col" className={HEAD_CELL}>메시지</th>
          <th scope="col" className={`w-20 sm:w-24 ${HEAD_CELL_END}`}>건수</th>
          <th scope="col" className={`hidden w-32 @3xl:table-cell ${HEAD_CELL_END}`}>처음 · 마지막</th>
          <th scope="col" className={`hidden w-32 @xl:table-cell ${HEAD_CELL_END}`}>오류 추이</th>
        </tr></thead>
        <tbody>{shown.map(row => {
          const active = isSelected(row);
          const first = formatIncidentTime(row.firstAt), last = formatIncidentTime(row.lastAt);
          return <tr key={groupKey(row)} {...tableRowLinkHandlers} className={`table-row-link border-t border-border align-top transition-colors ${active ? 'bg-surface-hover' : 'hover:bg-surface-hover'}`}>
            <td className="px-4 py-1.5">
              {/* 고른 행은 채움만이 아니라 코드의 밑줄과 굵기로도 말한다: 채움은 hover와 같고 강제 색상 모드에서 지워진다. */}
              <Button type="button" variant="text" size="sm" data-row-link aria-pressed={active}
                aria-label={`${row.statusCode} ${row.message || row.method + ' ' + row.path}, ${row.method} ${row.path}, ${row.count}건, 이 유형만 보기`}
                onClick={() => pick(row)}
                className="group -ml-3 font-mono tabular-nums">
                {/* 색은 안쪽 span에: Button의 text-text가 className의 색을 이긴다(Button.tsx). */}
                <span className={`underline-offset-2 group-hover:underline group-focus-visible:underline ${active ? 'underline decoration-2' : ''} ${statusClass(row.statusCode)}`}>{row.statusCode}</span>
              </Button>
            </td>
            <td className="hidden min-w-0 px-4 py-1.5 @2xl:table-cell">
              {firstLine(<span className="flex min-w-0 items-baseline gap-2 font-mono"><span className="shrink-0 text-text-muted">{row.method}</span><span className="min-w-0 break-all text-text">{row.path}</span></span>, false)}
            </td>
            <td className="min-w-0 px-4 py-1.5">
              {firstLine(<span className="min-w-0 wrap-anywhere font-mono text-text">{row.message || <span className="text-text-faint">메시지 없음</span>}</span>, false)}
              {/* 좁은 표에서는 Endpoint와 시각이 메시지 아래 줄이다(Endpoint 표가 p95를 접는 것과 같다). */}
              <p className="break-all font-mono text-text-muted @2xl:hidden"><span className="text-text-faint">{row.method}</span> {row.path}</p>
              <p className="pb-1.5 tabular-nums text-text-muted @3xl:hidden">{first === last ? first : `${first} · ${last}`}</p>
            </td>
            {/* 건수는 중립이다. 상태색은 코드와 추이가 싣는다: 코드·건수·추이가 모두 빨강이면 빨강이 "0이 아님"을 뜻했다(DESIGN §5.3). */}
            <td className="whitespace-nowrap px-4 py-1.5 text-right tabular-nums text-text">{firstLine(row.count.toLocaleString())}</td>
            <td className="hidden whitespace-nowrap px-4 py-1.5 text-right tabular-nums text-text-muted @3xl:table-cell">
              {firstLine(<Tooltip content={`${formatFullDateTime(row.firstAt)} ~ ${formatFullDateTime(row.lastAt)}`}><span>{first === last ? first : `${first} · ${last}`}</span></Tooltip>)}
            </td>
            <td className="hidden px-4 py-1.5 @xl:table-cell">
              {firstLine(<TrendCells values={fillSlots(row.series, series, bucketMins, point => point.count, 0)} mark={row.statusCode >= 500 ? LEVEL_MARK.error : LEVEL_MARK.warn} />)}
            </td>
          </tr>;
        })}</tbody>
      </table>
      {rows.length > LIMIT && selectedIndex < LIMIT && <div className="py-2">
        <Button variant="ghost" size="sm" aria-expanded={expanded} className="px-4" onClick={() => setExpanded(value => !value)}>{expanded ? `상위 ${LIMIT}개만 보기` : `모두 보기 (${rows.length}개)`}</Button>
      </div>}
    </div>);
}

/** 고른 구간 안의 값만 남긴다. 그 구간에 없는 묶음은 뺀다. */
function narrow(group: ApiRequestErrorGroup, window: RequestWindow): ApiRequestErrorGroup | null {
  const from = Date.parse(window.from), to = Date.parse(window.to);
  const inside = group.series.filter(point => { const t = Date.parse(point.time); return t >= from && t <= to; });
  const count = inside.reduce((sum, point) => sum + point.count, 0);
  if (count === 0) return null;
  return { ...group, count, firstAt: new Date(Math.max(from, Date.parse(group.firstAt))).toISOString(), lastAt: new Date(Math.min(to, Date.parse(group.lastAt))).toISOString() };
}
