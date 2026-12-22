import { useEffect, useState } from 'react';
import { Button, EmptyState, HEAD_CELL, HEAD_CELL_END, LoadErrorBanner, SegmentedControl, Tooltip, type GlobalTimeRange } from '../../../components/common';
import { api, type TraceSummary } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { tableRowLinkHandlers } from '../../../utils/tableRowLink';
import { TracePanel } from './TracePanel';
import { SPAN_KIND_TEXT } from '../spanKind';
import { useRequestQuery, useRequestWindow, type RequestWindow } from '../../api-requests/useRequestQuery';
import { formatDateTime, withUnit } from '../../../utils/incidentFormat';
import { ChartGantt, Check, CircleAlert } from 'lucide-react';
import { Skeleton } from '../../../components/skeleton';

interface SharedProps {
  refreshKey: number;
  range: GlobalTimeRange;
  window?: RequestWindow;
}

interface AgentProps extends SharedProps {
  agentId: string;
  serviceKey: string;
}

interface DirectProps extends SharedProps {
  observedServiceId: string;
}

type TraceSource =
  | { kind: 'agent'; agentId: string; serviceKey: string }
  | { kind: 'direct'; observedServiceId: string };

const LIMIT = 50;
const FIRST_LINE = '-my-1.5 flex min-h-8 items-center justify-end';

const SORTS = [
  { value: 'recent' as const, label: '최신순' },
  { value: 'slowest' as const, label: '느린순' },
];

function formatDuration(ms: number): string {
  if (ms < 1) return `<${withUnit('1', 'ms')}`;
  if (ms < 1000) return withUnit(String(ms), 'ms');
  return withUnit((ms / 1000).toFixed(2), 's');
}

function ServiceTracesPanel({ source, refreshKey, range, window: controlledWindow }: SharedProps & { source: TraceSource }) {
  // null = 아직 한 번도 받지 않았다. 다시 불러오는 동안에는 이전 목록을 흐리게 남긴다(행 안의 포커스가 body로 떨어지지 않게).
  const [traces, setTraces] = useState<TraceSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  // 실패를 빈 목록으로 그리면 "SDK가 보내면 표시됩니다"가 떠서 수집 설정 문제로 읽힌다.
  const [error, setError] = useState<string | null>(null);
  const { traceSort: sort, traceErrorsOnly: errorsOnly, update } = useRequestQuery();
  const [retryKey, setRetryKey] = useState(0);
  const fallbackWindow = useRequestWindow(range, refreshKey);
  const window = controlledWindow ?? fallbackWindow;
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);

  const sourceKind = source.kind;
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : '';
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const params = { ...window, sort, errorsOnly: errorsOnly || undefined, limit: LIMIT };
        const rows = sourceKind === 'agent'
          ? await api.getAgentServiceTraces(agentId, serviceKey, params)
          : await api.getObservedServiceTraces(observedServiceId, params);
        if (active) setTraces(rows);
      } catch (error) {
        if (active) { setTraces(null); setError(getErrorMessage(error)); }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [sourceKind, agentId, serviceKey, observedServiceId, sort, errorsOnly, window, refreshKey, retryKey]);

  const refreshing = loading && traces !== null && traces.length > 0;
  // 개수·불러오는 중은 늘 있는 한 줄(role=status)이 말한다. 상태마다 줄을 끼우면 화면 낭독기가 읽지 않았다.
  const status = loading ? '' : error || traces === null ? '' : `${errorsOnly ? '오류가 있는 트레이스' : '트레이스'} ${traces.length}개${traces.length >= LIMIT ? `(최대 ${LIMIT}개)` : ''}`;

  let content;
  if (loading && !refreshing) {
    content = <Skeleton className="h-64" />;
  } else if (error) {
    content = <LoadErrorBanner inline title="트레이스를 불러오지 못했습니다" message={error} onRetry={() => setRetryKey(key => key + 1)} />;
  } else if (!traces || traces.length === 0) {
    content = errorsOnly
      ? <EmptyState icon={ChartGantt} title="이 기간에 오류가 있는 트레이스가 없습니다" action={{ label: '필터 해제', onClick: () => update({ traceErrorsOnly: null }) }} />
      : <EmptyState icon={ChartGantt} title="이 기간에 받은 트레이스가 없습니다" description="기간을 바꾸거나 수집 설정을 확인하세요." />;
  } else {
    content = (
      <div aria-busy={refreshing} className={`@container table-bleed transition-opacity ${refreshing ? 'opacity-60' : ''}`}>
        {/* 좁은 화면에서는 이름 열만 두고 소요·Span·시작을 이름 아래로 내린다(요청 표와 같은 방식). 537px 표가 잘렸다. */}
        <table aria-label="트레이스 목록" className="w-full table-fixed border-b border-border type-control">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={HEAD_CELL}>트레이스</th>
              <th scope="col" className={`hidden w-28 @xl:table-cell ${HEAD_CELL}`}>종류</th>
              <th scope="col" className={`hidden w-28 @xl:table-cell ${HEAD_CELL_END}`}>응답 시간</th>
              <th scope="col" className={`hidden w-20 @xl:table-cell ${HEAD_CELL_END}`}>Span</th>
              <th scope="col" className={`hidden w-44 @3xl:table-cell ${HEAD_CELL_END}`}>시작</th>
            </tr>
          </thead>
          <tbody>
            {traces.map(trace => (
              // 행을 여는 것은 첫 칸의 버튼(data-row-link)이다. 행 빈 곳을 눌러도 그 버튼을 누른다(§4.5).
              // 예전의 tr tabIndex는 키보드로 닿아도 버튼으로 읽히지 않아, 상세 패널이 열린다는 것을 알 수 없었다.
              <tr key={trace.traceId} {...tableRowLinkHandlers} className="table-row-link border-t border-border align-top transition-colors hover:bg-surface-hover">
                <td className="min-w-0 px-4 cell [&_button]:-my-1.5 max-sm:[&_button]:-my-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="-ml-3 min-w-0"><Tooltip content={trace.name} overflow>
                      <Button type="button" variant="text" size="sm" data-row-link aria-haspopup="dialog"
                        aria-label={`${trace.name} 트레이스 상세 열기`}
                        onClick={() => setActiveTraceId(trace.traceId)}
                        className="group min-w-0 max-w-full">
                        <span data-overflow className="truncate font-mono font-normal text-text underline-offset-2 group-hover:underline group-focus-visible:underline">{trace.name}</span>
                      </Button>
                    </Tooltip></div>
                    {trace.errorCount > 0 && (
                      <span className="shrink-0 type-caption tabular-nums text-crit-text">오류 {trace.errorCount}</span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 type-caption-stack tabular-nums text-text-muted @3xl:hidden">
                    <span className="@xl:hidden">{trace.kind}</span>
                    <span className="@xl:hidden">{formatDuration(trace.durationMs)}</span>
                    <span className="@xl:hidden">Span {trace.spanCount}</span>
                    <span>{formatDateTime(trace.startTime)}</span>
                  </div>
                </td>
                {/* 칸은 위쪽 맞춤이고, 값은 첫 칸의 버튼(32px)과 같은 높이의 줄 가운데에 선다: 첫 줄이 한 높이다. -my-1.5로 한 줄 행을 44px에 둔다(DESIGN.md §3.1). */}
                <td className="hidden px-4 cell @xl:table-cell">
                  <span className={`-my-1.5 flex min-h-8 items-center ${SPAN_KIND_TEXT}`}>{trace.kind}</span>
                </td>
                <td className="hidden px-4 cell text-right type-caption tabular-nums text-text @xl:table-cell"><span className={FIRST_LINE}>{formatDuration(trace.durationMs)}</span></td>
                <td className="hidden px-4 cell text-right type-caption tabular-nums text-text-muted @xl:table-cell"><span className={FIRST_LINE}>{trace.spanCount}</span></td>
                <td className="hidden whitespace-nowrap px-4 cell text-right type-caption tabular-nums text-text-faint @3xl:table-cell"><span className={FIRST_LINE}>{formatDateTime(trace.startTime)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="space-y-heading">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl options={SORTS} value={sort} onChange={value => update({ traceSort: value })} ariaLabel="트레이스 정렬" />
        {/* 요청 탭의 `오류만`과 같은 토글: 눌림은 채움·안쪽 선과 아이콘(✓)으로 말한다. 색만으로 갈리지 않게. */}
        <Button variant="secondary" aria-pressed={errorsOnly}
          onClick={() => update({ traceErrorsOnly: errorsOnly ? null : 'true' })}>
          {errorsOnly ? <Check /> : <CircleAlert />}오류만
        </Button>
        <p role="status" className="type-caption tabular-nums text-text-muted">
          {status}{loading && <span className="sr-only">트레이스를 불러오는 중…</span>}
        </p>
      </div>

      {content}

      {activeTraceId && <TracePanel traceId={activeTraceId} target={source.kind === 'direct' ? { kind: 'direct', observedServiceId: source.observedServiceId } : { kind: 'agent', agentId: source.agentId, serviceKey: source.serviceKey }} onClose={() => setActiveTraceId(null)} />}
    </div>
  );
}

export function AgentServiceTracesTab({ agentId, serviceKey, ...common }: AgentProps) {
  return <ServiceTracesPanel {...common} source={{ kind: 'agent', agentId, serviceKey }} />;
}

export function DirectServiceTracesTab({ observedServiceId, ...common }: DirectProps) {
  return <ServiceTracesPanel {...common} source={{ kind: 'direct', observedServiceId }} />;
}
