import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, FOLD_SUMMARY, FoldChevron, SearchInput, type GlobalTimeRange } from '../../components/common';
import { api, type ApiRequest } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatDateTimeRange } from '../../utils/incidentFormat';
import { TracePanel, type TraceTarget } from '../traces/components/TracePanel';
import { AgentServiceRequestTrends, DirectServiceRequestTrends } from './ServiceRequestTrends';
import { ApiRequestResults } from './ApiRequestResults';
import { statusRange, useRequestQuery, useRequestWindow, type RequestWindow } from './useRequestQuery';
import { ApiEndpointTable } from './ApiEndpointTable';
import { ApiErrorGroupTable } from './ApiErrorGroupTable';
import { RANGE_BUCKETS, bucketWindow, type ErrorGroupKey, type RequestIncident } from './requestInsights';
import { TelemetrySetupGuidance } from '../telemetry/components/TelemetrySetupGuidance';
import { TelemetryReceiptStatus } from '../services/components/TelemetryReceiptStatus';
import { runtimeLabel } from '../services/runtimeLabels';
import { serverPath } from '../servers/serverPaths';
import { Check, CircleAlert, X } from 'lucide-react';

interface SharedProps {
  refreshKey: number;
  range: GlobalTimeRange;
  traceId?: string;
  window?: RequestWindow;
  /** 같은 서버의 업타임 장애. 요청 추이 차트에 띠로 보인다. */
  incidents?: RequestIncident[];
}
interface AgentProps extends SharedProps { agentId: string; serviceKey: string; runtime?: string }
interface DirectProps extends SharedProps {
  observedServiceId: string;
  /** traces를 한 번도 받지 않았다 — 빈 목록 아래 수집 설정 안내를 펼쳐 둔다. */
  awaitingData?: boolean;
}
type RequestSource = { kind: 'agent'; agentId: string; serviceKey: string; runtime?: string } | { kind: 'direct'; observedServiceId: string };

/**
 * API 요청 탭의 본문(DESIGN.md §4.2 요청 화면). 위에서 아래로 상태 줄 → 요청 추이(요청 수·p95, 장애 띠) → 오류 묶음 → Endpoint → 전체 요청이다.
 * 차트에서 고른 구간(`?at=`)은 그 아래 세 블록을 모두 그 구간으로 좁힌다: 언제 → 어떤 API → 무슨 오류 → 원본 요청이 한 동작으로 이어진다.
 */
function ServiceRequestsPanel({ source, refreshKey, range, traceId: traceFilter, window: controlledWindow, awaitingData = false, incidents }: SharedProps & { source: RequestSource; awaitingData?: boolean }) {
  const { search, errorsOnly, page, traceId: queryTraceId, status, method, pathTemplate, errorMessage, at, update } = useRequestQuery();
  const traceId = traceFilter ?? queryTraceId;
  const { serverId } = useParams<{ serverId?: string }>();
  const [result, setResult] = useState<{ rows: ApiRequest[]; total: number; loading: boolean; error: string | null }>({ rows: [], total: 0, loading: true, error: null });
  const [retryKey, setRetryKey] = useState(0);
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);
  const fallbackWindow = useRequestWindow(range, refreshKey);
  const window = controlledWindow ?? fallbackWindow;
  const bucketMins = RANGE_BUCKETS[range];
  // 고른 구간은 조회 기간 안에 있어야 한다. 기간을 바꿔 벗어난 선택(옛 주소)은 없는 것으로 본다.
  const selectedAt = at !== undefined && at >= Date.parse(window.from) && at < Date.parse(window.to) ? at : undefined;
  const scope = useMemo(() => selectedAt === undefined ? window : bucketWindow(selectedAt, bucketMins), [selectedAt, window, bucketMins]);
  const sourceKind = source.kind;
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : '';
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';
  // 검색창은 입력을 스스로 쥐고, 주소의 검색어가 바뀌면(필터 해제·뒤로 가기) 따라간다. 예전에는 key로 다시 마운트해서 포커스가 body로 떨어졌다.
  const [draft, setDraft] = useState(search);
  const [shownSearch, setShownSearch] = useState(search);
  if (shownSearch !== search) { setShownSearch(search); setDraft(search); }
  const searchRef = useRef<HTMLInputElement>(null);

  const filtered = Boolean(search || errorsOnly || traceId || status || method || pathTemplate || errorMessage !== undefined || selectedAt !== undefined);
  const pageSize = filtered ? 25 : 10;

  useEffect(() => {
    let active = true;
    const load = async () => {
      setResult(previous => ({ ...previous, loading: true, error: null }));
      try {
        const params = { errorsOnly, search: search || undefined, traceId, method, pathTemplate, errorMessage, ...statusRange(status), ...scope, limit: pageSize, offset: (page - 1) * pageSize };
        const response = sourceKind === 'direct'
          ? await api.getObservedServiceRequests(observedServiceId, params)
          : await api.getAgentServiceRequests(agentId, serviceKey, params);
        if (!active) return;
        if (page > 1 && response.data.length === 0) {
          update({ page: null });
          return;
        }
        setResult({ rows: response.data, total: response.total, loading: false, error: null });
      } catch (error) {
        if (active) setResult({ rows: [], total: 0, loading: false, error: getErrorMessage(error) });
      }
    };
    void load();
    return () => { active = false; };
  }, [sourceKind, agentId, serviceKey, observedServiceId, search, errorsOnly, traceId, method, pathTemplate, errorMessage, status, page, pageSize, scope, refreshKey, retryKey, update]);

  // 필터 해제를 누르면 그 버튼이 사라진다. 포커스를 검색창으로 옮겨 다음 검색을 바로 이어 간다.
  const clear = () => {
    update({ q: null, errorsOnly: null, traceId: null, status: null, method: null, pathTemplate: null, errorMessage: null, at: null, page: null });
    searchRef.current?.focus();
  };
  const target: TraceTarget = source.kind === 'direct' ? { kind: 'direct', observedServiceId: source.observedServiceId } : { kind: 'agent', agentId: source.agentId, serviceKey: source.serviceKey };
  // 오류 묶음 하나 = Endpoint + 상태 코드 + 메시지. Endpoint 표는 코드·메시지 없이 고른다.
  const exactCode = status && !status.endsWith('xx') ? Number(status) : undefined;
  const selectedGroup: ErrorGroupKey | undefined = method && pathTemplate && exactCode !== undefined && errorMessage !== undefined ? { method, path: pathTemplate, statusCode: exactCode, message: errorMessage } : undefined;
  const selectedEndpoint = method && pathTemplate && exactCode === undefined ? { method, path: pathTemplate } : undefined;
  const trends = source.kind === 'direct'
    ? <DirectServiceRequestTrends observedServiceId={source.observedServiceId} refreshKey={refreshKey} range={range} window={window} incidents={incidents}
        selectedAt={selectedAt} onSelectBucket={(next) => update({ at: next === undefined ? null : String(next), page: null })} />
    : <AgentServiceRequestTrends agentId={source.agentId} serviceKey={source.serviceKey} refreshKey={refreshKey} range={range} window={window} incidents={incidents}
        selectedAt={selectedAt} onSelectBucket={(next) => update({ at: next === undefined ? null : String(next), page: null })} />;
  return <div className="space-y-section">
    <div className="page-stack">
      {trends}
      {/* 차트에서 고른 구간은 아래 세 블록 모두에 걸린다. 칩이 그 구간을 말하고, 지우면 전체 기간으로 돌아간다. */}
      {selectedAt !== undefined && <div role="group" aria-label="고른 구간" className="flex flex-wrap items-center gap-2 type-caption text-text">
        <span className="inline-flex h-6 items-center gap-1 rounded-full surface-raised pl-2.5 pr-1 type-label-sm tabular-nums">
          {formatDateTimeRange(selectedAt, selectedAt + bucketMins * 60_000)}
          <button type="button" aria-label="구간 선택 해제" onClick={() => update({ at: null, page: null })}
            className="inline-flex size-5 items-center justify-center rounded-full text-text-faint hover:bg-hover-fill hover:text-text"><X className="size-3" /></button>
        </span>
      </div>}
    </div>

    <ApiErrorGroupTable source={target} window={scope} series={window} bucketMins={bucketMins} refreshKey={refreshKey}
      selected={selectedGroup}
      onSelect={group => update({ method: group?.method ?? null, pathTemplate: group?.path ?? null, status: group ? String(group.statusCode) : null, errorMessage: group?.message ?? null, page: null })} />

    <ApiEndpointTable source={target} window={scope} series={window} bucketMins={bucketMins} refreshKey={refreshKey}
      selected={selectedEndpoint}
      onSelect={endpoint => update({ method: endpoint?.method ?? null, pathTemplate: endpoint?.path ?? null, status: null, errorMessage: null, page: null })} />

    {/* 검색·필터는 그것이 거르는 "전체 요청" 제목 아래에 둔다 — 제목 위에 있으면 위의 Endpoint 표를 거르는 것처럼 읽혔다. */}
    <ApiRequestResults pageSize={pageSize} toolbar={<>
    <div className="flex flex-wrap items-center gap-3">
      {/* 눌림은 채움·안쪽 선과 아이콘(✓)으로 말한다. 빨간 글자만으로는 켜졌는지 갈리지 않았다(색만으로 전달). */}
      <Button variant="secondary" aria-pressed={errorsOnly}
        title="5xx 또는 OpenTelemetry에서 오류로 기록한 요청" onClick={() => update({ errorsOnly: errorsOnly ? null : 'true', page: null })}>
        {errorsOnly ? <Check /> : <CircleAlert />}오류만
      </Button>
      <form className="flex min-w-0 flex-1 gap-2 max-sm:basis-full" onSubmit={event => {
        event.preventDefault();
        update({ q: draft.trim() || null, page: null });
      }}>
        <SearchInput ref={searchRef} name="q" aria-label="요청 경로 검색" value={draft} onChange={event => setDraft(event.target.value)} placeholder="예: /v1/orders" wrapperClassName="min-w-0 flex-1" />
        <Button type="submit" variant="secondary">검색</Button>
      </form>
    </div>
    {filtered && <div role="group" aria-label="적용한 요청 필터" className="flex flex-wrap items-center gap-2 type-caption text-text">
      {selectedAt !== undefined && <span className="tabular-nums">구간: {formatDateTimeRange(selectedAt, selectedAt + bucketMins * 60_000)}</span>}
      {pathTemplate && <span className="break-all font-mono">Endpoint: {method} {pathTemplate}</span>}
      {search && <span className="wrap-anywhere">경로: {search}</span>}
      {status && <span>상태 코드: {status}</span>}
      {errorMessage !== undefined && <span className="wrap-anywhere">메시지: {errorMessage || '없음'}</span>}
      {errorsOnly && <span>오류 요청만</span>}
      {traceId && <span className="break-all">트레이스 ID: <span className="font-mono">{traceId}</span></span>}
      <Button variant="ghost" size="sm" onClick={clear}>필터 해제</Button>
    </div>}
    </>} requests={result.rows} total={result.total} page={page} loading={result.loading} error={result.error}
      filtered={filtered} waiting={awaitingData} period={`최근 ${range.slice(0, -1)}시간`} onClear={clear} onRetry={() => setRetryKey(key => key + 1)}
      onPageChange={value => update({ page: value === 1 ? null : String(value) })} onSelect={setActiveTraceId} />
    {/* 상자를 두르지 않는다: 안의 수신 확인이 이미 상자라 카드 속 카드가 되었다. */}
    {!result.loading && !result.error && !filtered && result.rows.length === 0 && <details open={awaitingData} className="group">
      <summary className={FOLD_SUMMARY}>수집 설정 안내<FoldChevron /></summary>
      <div className="mt-4 max-w-2xl space-y-heading">
        <p className="type-body text-text-muted">API 요청은 method와 HTTP 상태 코드가 있는 SERVER span에서 만듭니다. 다른 span을 받아도 이 목록은 비어 있을 수 있습니다.</p>
        {source.kind === 'direct' ? <><TelemetrySetupGuidance signals={['traces']} /><TelemetryReceiptStatus path={`/observed-services/${source.observedServiceId}/setup-status`} expected={['traces']} /></>
          : <p className="type-body text-text-muted">{source.runtime ? `${runtimeLabel(source.runtime)} 컨테이너의 ` : ''}API 수집 설정은 {serverId ? <Link to={serverPath(serverId)} className="link-underline text-text">서버 개요의 Docker Collector 설정 가이드</Link> : '서버 개요의 Docker Collector 설정 가이드'}에서 확인하세요. 앱에 OpenTelemetry를 연결하거나 Docker Collector의 everyup-ebpf 수집을 설정할 수 있습니다.</p>}
      </div>
    </details>}
    {activeTraceId && <TracePanel traceId={activeTraceId} target={target} onClose={() => setActiveTraceId(null)} />}
  </div>;
}

export function AgentServiceRequestsTab({ agentId, serviceKey, runtime, ...props }: AgentProps) {
  return <ServiceRequestsPanel {...props} source={{ kind: 'agent', agentId, serviceKey, runtime }} />;
}

export function DirectServiceRequestsTab({ observedServiceId, ...props }: DirectProps) {
  return <ServiceRequestsPanel {...props} source={{ kind: 'direct', observedServiceId }} />;
}
