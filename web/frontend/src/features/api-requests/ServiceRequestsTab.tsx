import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, SearchInput, type GlobalTimeRange } from '../../components/common';
import { api, type ApiRequest } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { TracePanel, type TraceTarget } from '../traces/components/TracePanel';
import { AgentServiceRequestTrends, DirectServiceRequestTrends } from './ServiceRequestTrends';
import { ApiRequestResults } from './ApiRequestResults';
import { statusRange, useRequestQuery, useRequestWindow, type RequestWindow, type StatusClass } from './useRequestQuery';
import { ApiEndpointTable } from './ApiEndpointTable';
import { TelemetrySetupGuidance } from '../telemetry/components/TelemetrySetupGuidance';
import { TelemetryReceiptStatus } from '../services/components/TelemetryReceiptStatus';
import { runtimeLabel } from '../services/runtimeLabels';
import { serverPath } from '../servers/serverPaths';
import { Check, CircleAlert } from 'lucide-react';

interface SharedProps { refreshKey: number; range: GlobalTimeRange; traceId?: string; window?: RequestWindow }
interface AgentProps extends SharedProps { agentId: string; serviceKey: string; runtime?: string }
interface DirectProps extends SharedProps {
  observedServiceId: string;
  /** traces를 한 번도 받지 않았다 — 빈 목록 아래 수집 설정 안내를 펼쳐 둔다. */
  awaitingData?: boolean;
  /** 추이 차트가 대상을 부르는 이름(서버 화면은 앱) */
  noun?: string;
}
type RequestSource = { kind: 'agent'; agentId: string; serviceKey: string; runtime?: string } | { kind: 'direct'; observedServiceId: string };

function ServiceRequestsPanel({ source, refreshKey, range, traceId: traceFilter, window: controlledWindow, awaitingData = false, noun }: SharedProps & { source: RequestSource; awaitingData?: boolean; noun?: string }) {
  const { search, errorsOnly, page, traceId: queryTraceId, status, method, pathTemplate, update } = useRequestQuery();
  const traceId = traceFilter ?? queryTraceId;
  const { serverId } = useParams<{ serverId?: string }>();
  const [result, setResult] = useState<{ rows: ApiRequest[]; total: number; loading: boolean; error: string | null }>({ rows: [], total: 0, loading: true, error: null });
  const [retryKey, setRetryKey] = useState(0);
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);
  const fallbackWindow = useRequestWindow(range, refreshKey);
  const window = controlledWindow ?? fallbackWindow;
  const sourceKind = source.kind;
  const agentId = source.kind === 'agent' ? source.agentId : '';
  const serviceKey = source.kind === 'agent' ? source.serviceKey : '';
  const observedServiceId = source.kind === 'direct' ? source.observedServiceId : '';
  // 검색창은 입력을 스스로 쥐고, 주소의 검색어가 바뀌면(필터 해제·뒤로 가기) 따라간다. 예전에는 key로 다시 마운트해서 포커스가 body로 떨어졌다.
  const [draft, setDraft] = useState(search);
  const [shownSearch, setShownSearch] = useState(search);
  if (shownSearch !== search) { setShownSearch(search); setDraft(search); }
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setResult(previous => ({ ...previous, loading: true, error: null }));
      try {
        const params = { errorsOnly, search: search || undefined, traceId, method, pathTemplate, ...statusRange(status), ...window, limit: 25, offset: (page - 1) * 25 };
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
  }, [sourceKind, agentId, serviceKey, observedServiceId, search, errorsOnly, traceId, method, pathTemplate, status, page, window, refreshKey, retryKey, update]);

  const filtered = Boolean(search || errorsOnly || traceId || status || pathTemplate);
  // 필터 해제를 누르면 그 버튼이 사라진다. 포커스를 검색창으로 옮겨 다음 검색을 바로 이어 간다.
  const clear = () => {
    update({ q: null, errorsOnly: null, traceId: null, status: null, method: null, pathTemplate: null, page: null });
    searchRef.current?.focus();
  };
  const target: TraceTarget = source.kind === 'direct' ? { kind: 'direct', observedServiceId: source.observedServiceId } : { kind: 'agent', agentId: source.agentId, serviceKey: source.serviceKey };
  const statusFilter = { status, onStatusChange: (value?: StatusClass) => update({ status: value ?? null, page: null }) };
  return <div className="space-y-section">
    {source.kind === 'direct'
      ? <DirectServiceRequestTrends observedServiceId={source.observedServiceId} refreshKey={refreshKey} range={range} window={window} noun={noun} {...statusFilter} />
      : <AgentServiceRequestTrends agentId={source.agentId} serviceKey={source.serviceKey} refreshKey={refreshKey} range={range} window={window} {...statusFilter} />}

    <ApiEndpointTable source={target} window={window} refreshKey={refreshKey}
      selected={method && pathTemplate ? { method, path: pathTemplate } : undefined}
      onSelect={endpoint => update({ method: endpoint?.method ?? null, pathTemplate: endpoint?.path ?? null, page: null })} />

    {/* 검색·필터는 그것이 거르는 "요청 결과" 제목 아래에 둔다 — 제목 위에 있으면 위의 Endpoint 표를 거르는 것처럼 읽혔다. */}
    <ApiRequestResults toolbar={<>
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
      {pathTemplate && <span className="break-all font-mono">Endpoint: {method} {pathTemplate}</span>}
      {search && <span className="wrap-anywhere">경로: {search}</span>}
      {status && <span>상태 코드: {status}</span>}
      {errorsOnly && <span>오류 요청만</span>}
      {traceId && <span className="break-all">트레이스 ID: <span className="font-mono">{traceId}</span></span>}
      <Button variant="ghost" size="sm" onClick={clear}>필터 해제</Button>
    </div>}
    </>} requests={result.rows} total={result.total} page={page} loading={result.loading} error={result.error}
      filtered={filtered} waiting={awaitingData} period={`최근 ${range.slice(0, -1)}시간`} onClear={clear} onRetry={() => setRetryKey(key => key + 1)}
      onPageChange={value => update({ page: value === 1 ? null : String(value) })} onSelect={setActiveTraceId} />
    {/* 상자를 두르지 않는다: 안의 수신 확인이 이미 상자라 카드 속 카드가 되었다. */}
    {!result.loading && !result.error && !filtered && result.rows.length === 0 && <details open={awaitingData}>
      <summary className="cursor-pointer type-label text-text">수집 설정 안내</summary>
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
