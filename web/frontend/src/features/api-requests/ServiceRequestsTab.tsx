import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigationType, useParams } from 'react-router-dom';
import { Button, FOLD_SUMMARY, FoldChevron, SearchInput, type GlobalTimeRange } from '../../components/common';
import { api } from '../../services/api';
import { useHeldQuery } from '../../hooks/useHeldQuery';
import { goToSection } from '../../utils/goToSection';
import { TracePanel, type TraceTarget } from '../traces/components/TracePanel';
import { AgentServiceRequestTrends, DirectServiceRequestTrends } from './ServiceRequestTrends';
import { ApiRequestResults } from './ApiRequestResults';
import { ALL_REQUESTS_HASH, statusRange, useRequestQuery, useRequestWindow, type RequestWindow } from './useRequestQuery';
import { ApiEndpointTable } from './ApiEndpointTable';
import { ApiErrorGroupTable } from './ApiErrorGroupTable';
import { RANGE_BUCKETS, bucketWindow, type RequestGroup, type RequestIncident } from './requestInsights';
import { runtimeLabel } from '../services/runtimeLabels';
import { serverPath } from '../servers/serverPaths';
import { Check, CircleAlert } from 'lucide-react';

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
  /** 트레이스를 한 번도 받지 않은 앱의 안내(수신 확인). 요청이 없고 조건도 없을 때 빈 목록 자리에 보인다. */
  emptyState?: ReactNode;
}
type RequestSource = { kind: 'agent'; agentId: string; serviceKey: string; runtime?: string } | { kind: 'direct'; observedServiceId: string };

/**
 * API 요청 탭의 본문(DESIGN.md §4.2 요청 화면). 위에서 아래로 상태 줄 → 요청 추이(요청 수·p95, 장애 띠) → 오류 유형 → Endpoint → 전체 요청이다.
 * 차트에서 고른 구간(`?at=`)은 그 아래 세 블록을 모두 그 구간으로 좁힌다: 언제 → 어떤 API → 무슨 오류 → 원본 요청이 한 동작으로 이어진다.
 */
function ServiceRequestsPanel({ source, refreshKey, range, traceId: traceFilter, window: controlledWindow, emptyState, incidents }: SharedProps & { source: RequestSource; emptyState?: ReactNode }) {
  const { search, errorsOnly, page, traceId: queryTraceId, status, method, pathTemplate, errorMessage, at, update } = useRequestQuery();
  const traceId = traceFilter ?? queryTraceId;
  const { serverId } = useParams<{ serverId?: string }>();
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);
  const fallbackWindow = useRequestWindow(range, refreshKey);
  const window = controlledWindow ?? fallbackWindow;
  const bucketMins = RANGE_BUCKETS[range];
  // 고른 구간은 조회 기간 안에 있어야 한다. 기간을 바꿔 벗어난 선택(옛 주소)은 없는 것으로 본다.
  // 짧은 기간에서 고른 구간은 긴 기간의 막대에 맞춰 내린다. 맞추지 않으면 차트에 없는 구간이 선택된다.
  const slot = at === undefined ? NaN : Math.floor(at / (bucketMins * 60_000)) * bucketMins * 60_000;
  const selectedAt = slot >= Date.parse(window.from) && slot < Date.parse(window.to) ? slot : undefined;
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
  const resultsRef = useRef<HTMLHeadingElement>(null);
  // 거른 목록을 여는 링크(규칙 위반 화면의 `모두 보기`, 트레이스 패널의 `API 요청 목록에서 보기`)는 목록에서 시작한다. 같은 링크를 다시 눌러도 내려가도록 key를 본다.
  // 뒤로 가기는 MainLayout이 보던 위치를 되살린다. 위의 차트와 표가 늦게 와도 브라우저의 스크롤 앵커가 제목을 그 자리에 둔다.
  const location = useLocation();
  const navigationType = useNavigationType();
  const linked = location.hash === ALL_REQUESTS_HASH;
  const arrived = linked && navigationType !== 'POP';
  useEffect(() => { if (arrived) goToSection(resultsRef.current, true); }, [arrived, location.key]);

  const filtered = Boolean(search || errorsOnly || traceId || status || method || pathTemplate || errorMessage !== undefined || selectedAt !== undefined);
  const pageSize = filtered ? 25 : 10;

  const filters = JSON.stringify({ errorsOnly, search: search || undefined, traceId, method, pathTemplate, errorMessage, ...statusRange(status) });
  const load = useCallback(async () => {
    const params = { ...JSON.parse(filters), ...scope, limit: pageSize, offset: (page - 1) * pageSize };
    const { data: rows, total } = await (sourceKind === 'direct'
      ? api.getObservedServiceRequests(observedServiceId, params)
      : api.getAgentServiceRequests(agentId, serviceKey, params));
    return { rows, total, page, pageSize };
  }, [sourceKind, agentId, serviceKey, observedServiceId, filters, page, pageSize, scope]);
  const result = useHeldQuery(load, JSON.stringify([sourceKind, agentId, serviceKey, observedServiceId]), JSON.stringify([filters, range, selectedAt, page]), refreshKey);
  // 기간이 좁아지거나 요청이 지워져 마지막 쪽을 넘었으면 첫 쪽으로 간다.
  const pastEnd = !result.stale && page > 1 && result.data?.rows.length === 0;
  useEffect(() => { if (pastEnd) update({ page: null }); }, [pastEnd, update]);

  // 필터 해제를 누르면 그 버튼이 사라진다. 포커스를 검색창으로 옮겨 다음 검색을 바로 이어 간다.
  const clear = () => {
    update({ q: null, errorsOnly: null, traceId: null, status: null, method: null, pathTemplate: null, errorMessage: null, at: null, page: null });
    searchRef.current?.focus();
  };
  const target: TraceTarget = source.kind === 'direct' ? { kind: 'direct', observedServiceId: source.observedServiceId } : { kind: 'agent', agentId: source.agentId, serviceKey: source.serviceKey };
  // 펼친 행의 `모두 보기`. 버튼이 말한 건수가 그대로 나오도록 걸려 있던 다른 조건은 푼다(고른 구간은 건수에 이미 들어 있다).
  const showAll = ({ method, path, statusCode, message }: RequestGroup) => {
    update({ method, pathTemplate: path, status: statusCode === undefined ? null : String(statusCode), errorMessage: message ?? null, errorsOnly: null, q: null, traceId: null, page: null });
    goToSection(resultsRef.current);
  };
  const trends = source.kind === 'direct'
    ? <DirectServiceRequestTrends observedServiceId={source.observedServiceId} refreshKey={refreshKey} range={range} window={window} incidents={incidents}
        selectedAt={selectedAt} onSelectBucket={(next) => update({ at: next === undefined ? null : String(next), page: null })} />
    : <AgentServiceRequestTrends agentId={source.agentId} serviceKey={source.serviceKey} refreshKey={refreshKey} range={range} window={window} incidents={incidents}
        selectedAt={selectedAt} onSelectBucket={(next) => update({ at: next === undefined ? null : String(next), page: null })} />;
  return <div className="space-y-section">
    {trends}

    <ApiErrorGroupTable source={target} window={scope} series={window} bucketMins={bucketMins} refreshKey={refreshKey} onOpenTrace={setActiveTraceId} onShowAll={showAll} />

    <ApiEndpointTable source={target} window={scope} series={window} bucketMins={bucketMins} refreshKey={refreshKey} onOpenTrace={setActiveTraceId} onShowAll={showAll} />

    {/* 검색·필터는 그것이 거르는 "전체 요청" 제목 아래에 둔다 — 제목 위에 있으면 위의 Endpoint 표를 거르는 것처럼 읽혔다. */}
    <ApiRequestResults headingRef={resultsRef} fillScreen={linked} toolbar={<>
    <div className="flex flex-wrap items-center gap-3">
      {/* 눌림은 채움·안쪽 선과 아이콘(✓)으로 말한다. 빨간 글자만으로는 켜졌는지 갈리지 않았다(색만으로 전달). */}
      <Button variant="secondary" aria-pressed={errorsOnly}
        title="5xx로 응답했거나 OpenTelemetry에서 오류로 기록한 요청" onClick={() => update({ errorsOnly: errorsOnly ? null : 'true', page: null })}>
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
      {selectedAt !== undefined && <span>선택한 구간의 요청만</span>}
      {pathTemplate && <span className="break-all font-mono">Endpoint: {method} {pathTemplate}</span>}
      {search && <span className="wrap-anywhere">경로: {search}</span>}
      {status && <span>상태 코드: {status}</span>}
      {errorMessage !== undefined && <span className="wrap-anywhere">메시지: {errorMessage || '없음'}</span>}
      {errorsOnly && <span>오류 요청만</span>}
      {traceId && <span className="break-all">트레이스 ID: <span className="font-mono">{traceId}</span></span>}
      <Button variant="ghost" size="sm" onClick={clear}>필터 해제</Button>
    </div>}
    </>} result={result} page={page} filtered={filtered} emptyState={emptyState} period={`최근 ${range.slice(0, -1)}시간`} onClear={clear}
      onPageChange={value => update({ page: value === 1 ? null : String(value) })} onSelect={setActiveTraceId} />
    {result.data?.rows.length === 0 && !result.stale && !result.error && !filtered && !emptyState && <details className="group">
      <summary className={FOLD_SUMMARY}>수집 설정 안내<FoldChevron /></summary>
      <div className="mt-4 max-w-2xl space-y-heading">
        <p className="type-body text-text-muted">API 요청 목록에는 method와 HTTP 상태 코드가 있는 SERVER span만 표시합니다. 다른 span만 받으면 목록이 비어 있습니다.</p>
        {source.kind === 'agent' && <p className="type-body text-text-muted">{source.runtime ? `${runtimeLabel(source.runtime)} 컨테이너의 ` : ''}API 요청 수집 설정은 {serverId ? <Link to={serverPath(serverId)} className="link-underline text-text">서버 개요의 Docker Collector 설정 가이드</Link> : '서버 개요의 Docker Collector 설정 가이드'}에서 확인하세요. 앱에 OpenTelemetry를 연결하거나 eBPF Observer를 사용할 수 있습니다.</p>}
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
