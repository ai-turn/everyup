import type { ChartIncident } from '../../components/charts/incidentSpans';
import { readRange } from '../../components/common/timeRange';
import { incidentRange, rangeIncluding } from '../../features/incidents/incidentRange';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { CircleAlert, Hourglass, LoaderCircle } from 'lucide-react';
import { ButtonLink, DetailMeta, EmptyState, LoadErrorBanner, PageHeader, Section, StatusLight, TimeRangePicker, withRange, type GlobalTimeRange } from '../../components/common';
import { STATUS_TEXT } from '../../components/common/statusTone';
import { serverPath } from '../../features/servers/serverPaths';
import { IncidentCompareRow } from '../../features/incidents/IncidentCompareRow';
import type { ServerRow } from '../../features/servers/serverStatus';
import { hostMoment, useDatabaseMoment } from '../../features/targets/momentTarget';
import { partialFailureMessage, useServers } from '../../features/servers/useServers';
import { AckControl } from '../../features/incidents/AckControl';
import { IncidentTimeline } from '../../features/incidents/IncidentTimeline';
import { AgentServiceRequestTrends, DirectServiceRequestTrends } from '../../features/api-requests/ServiceRequestTrends';
import { ApiErrorGroupTable } from '../../features/api-requests/ApiErrorGroupTable';
import { ALL_REQUESTS_HASH, useRequestWindow } from '../../features/api-requests/useRequestQuery';
import { DatabaseTrendCards, TrendCardsSkeleton } from '../../features/databases/DatabaseTrendCards';
import { loadHistory } from '../../features/databases/databaseTrends';
import { InfraTrends } from '../../features/infrastructure/components/InfraTrends';
import { MonitorResponseTimeChart } from '../../features/uptime/components/MonitorResponseTimeChart';
import { staleClass, useHeldQuery } from '../../hooks/useHeldQuery';
import { useInfraMetrics } from '../../hooks/useInfra';
import { useBreadcrumb } from '../../contexts/BreadcrumbContext';
import { useLiveSearchParams } from '../../hooks/useLiveSearchParams';
import { api, type IncidentView } from '../../services/api';
import { TracePanel, type TraceTarget } from '../../features/traces/components/TracePanel';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { ackLabel, breachLabel, incidentFacts, incidentTone } from '../../features/incidents/ackText';

type State =
  | { kind: 'loading' }
  | { kind: 'done'; incident: IncidentView }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

/**
 * 알림 메시지의 `확인 처리` 링크(`/incidents/:id?ack=1`). 로그인이 필요하고, 로그인돼 있지 않으면 로그인 뒤 이리로 돌아온다.
 * 링크에는 ID만 있다(토큰·서명 없음): 메시지가 밖으로 전달돼도 계정 없이는 확인되지 않는다.
 * 업타임 장애는 확인하고 그 모니터로 간다(머리말에 "누가 언제 확인"이 보인다). 자원·API 요청 규칙 위반은 이 화면에 결과를 둔다.
 * 다른 상세처럼 머리말(대상 이름 + 상태 줄)이다. 빈 상태 틀을 빌리면 진행 중인 장애가 회색 아이콘과 16px 제목으로만 보였다(2026-12-18 점검).
 */
export function IncidentAckPage() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const ack = search.get('ack') === '1';
  return <IncidentAckView key={`${id}:${ack}`} id={id} ack={ack} />;
}

async function fetchIncident(id: string, acknowledge: boolean) {
  const incident = await api.getIncident(id);
  if (!acknowledge || incident.ack || incident.resolvedAt) return { incident, acknowledged: false };
  const next = await api.ackIncident(id, 'link');
  return { incident: next, acknowledged: Boolean(next.ack) };
}

function IncidentAckView({ id, ack }: { id: string; ack: boolean }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const request = useRef<{ attempt: number; result: ReturnType<typeof fetchIncident> }>(null);
  const [actionHost, setActionHost] = useState<HTMLSpanElement | null>(null);
  const [openedAt] = useState(Date.now);
  // 고른 기간은 주소에 둔다. 없으면 장애가 시작한 때부터 지금까지 들어가는 가장 짧은 기간이다.
  const [params] = useLiveSearchParams();
  const range = readRange(params);
  // 알림 섹션의 화면이다(navSections의 aliases): 경로는 `알림 / 장애`, 사이드바는 알림을 고른다.
  useBreadcrumb([{ label: '장애' }]);

  useEffect(() => {
    // 개발 모드에서 effect를 다시 연결해도 한 시도에 한 번만 요청한다.
    if (request.current?.attempt !== attempt) request.current = { attempt, result: fetchIncident(id, ack) };
    let active = true;
    request.current.result.then(({ incident, acknowledged }) => {
      if (!active) return;
      setState({ kind: 'done', incident });
      if (acknowledged) toast.success('장애를 확인 처리했습니다. 반복 알림을 중지합니다.');
    }, (error: unknown) => {
      if (!active) return;
      setState(error instanceof ApiError && error.status === 404
        ? { kind: 'missing' } : { kind: 'error', message: getErrorMessage(error) });
    });
    return () => { active = false; };
  }, [ack, id, attempt]);

  if (state.kind === 'loading') {
    return <div role="status" className="flex h-64 items-center justify-center gap-3 text-text-muted"><LoaderCircle size={20} className="animate-spin motion-reduce:animate-none" />{ack ? '확인 처리하는 중…' : '불러오는 중…'}</div>;
  }
  if (state.kind === 'missing') {
    return <EmptyState icon={CircleAlert} title="장애를 찾을 수 없습니다" headingLevel="h1">
      <div className="flex flex-wrap gap-2">
        <ButtonLink variant="secondary" to="/alerts?tab=history">발송 이력 보기</ButtonLink>
        <ButtonLink variant="quiet" to="/">개요로 가기</ButtonLink>
      </div>
    </EmptyState>;
  }
  if (state.kind === 'error') {
    return <div className="space-y-heading">
      <LoadErrorBanner title={ack ? '장애를 확인 처리하지 못했습니다' : '장애를 불러오지 못했습니다'} message={state.message}
        onRetry={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }} />
      <ButtonLink variant="quiet" to="/alerts?tab=history">발송 이력 보기</ButtonLink>
    </div>;
  }
  const { incident } = state;
  // 진행 중인 업타임 장애는 모니터 화면이 확인 상태를 보인다. 거기로 보낸다. 끝난 장애(복구 알림의 링크)는 이 화면에 그 기록이 있다.
  if (incident.kind === 'outage' && incident.ack && !incident.resolvedAt) return <Navigate to={incident.targetPath} replace />;

  const open = !incident.resolvedAt;
  // 디스크가 차는 속도는 6시간의 추이로 계산하고 10분마다 남긴다. 1시간으로는 근거가 보이지 않는다.
  const chartRange = range ?? (incident.disk === undefined ? incidentRange(incident.startedAt, openedAt, incident.resolvedAt ?? null) : rangeIncluding(incident.startedAt, '6h', openedAt));
  const status = incidentTone(incident);
  const startTone = incidentTone({ severity: incident.severity }).tone;
  const facts = incidentFacts(incident);
  const source = requestSource(incident.targetPath);
  // EveryUp을 설치한 서버 자신(`local`)은 서버 목록에 없어 갈 화면이 없다. 추세는 이 화면에 있다.
  const target = incident.targetPath === '/infrastructure/local' ? null
    : incident.targetPath.startsWith('/alerts') ? { to: incident.targetPath, label: '발송 이력 보기' }
      : { to: withRange(incident.targetPath, chartRange), label: targetLabel(incident) };
  // 대상이 곧 서버(호스트의 자원 규칙)면 서버 행을 두지 않는다. 같은 이름이 제목과 속성에 두 번 나온다.
  const server = incident.serverId && incident.serverName && incident.serverName !== incident.targetName
    ? { label: '서버', value: <Link to={serverPath(incident.serverId)} className="link-underline">{incident.serverName}</Link> } : null;
  const Body = incident.serverId && !source ? ServerIncidentBody : IncidentBody;
  return (
    <div className="page-stack">
      <PageHeader
        title={incident.targetName}
        // 상태 줄: 상태 → 경과(`6분째`, 모니터 상세와 같은 말과 색) → 시작 → 담당자 → 규칙. 무엇이 얼마나 됐는지가 한 덩어리로 먼저 읽힌다.
        // 상태는 규칙의 심각도에서 고른다: 경고 규칙의 위반은 `확인 필요`다(incidentTone, DESIGN.md §4.13).
        meta={<DetailMeta
          status={<>
            <StatusLight tone={status.tone} label={status.label} pulse={status.pulse} />
            <span className={`tabular-nums ${open ? STATUS_TEXT[status.tone] : ''}`}>{facts.elapsed}</span>
            <span className="tabular-nums">{facts.start}</span>
            {open ? <AckControl incidentId={id} ack={incident.ack} actionHost={actionHost} actionSize="sm"
              onChange={(next) => setState({ kind: 'done', incident: { ...incident, ack: next } })} />
              : incident.ack && <span className="text-text">{ackLabel(incident.ack)}</span>}
            {facts.rule && <span>{facts.rule}</span>}
          </>}
          fields={[...(server ? [server] : []), ...(incident.message ? [{ label: '원인', value: incident.message }] : [])]}
        />}
        actions={<>
          {open && !incident.ack && <span ref={setActionHost} className="contents" />}
          {/* 대상은 이 화면의 기간으로 연다: 장애에 맞춘 1시간이 대상의 기본 6시간으로 바뀌었다(2026-12-20). */}
          {target && <ButtonLink variant="secondary" to={target.to}>{target.label}</ButtonLink>}
        </>}
      />
      {/* 알림 링크로 온 사람이 이 화면에서 언제부터 어떻게 나빠졌는지 본다: 모니터 상세와 같은 순서(이번 장애의 기록 → 추세)와 같은 컴포넌트다.
          업타임 장애는 응답 시간(장애 구간 띠)이고 끝났으면 그 앞에 장애 전후 비교가 있다. 자원 규칙 위반은 그 호스트의 인프라 추세, API 요청 규칙은 그 앱의 요청 추이와 오류 유형, DB 규칙은 그 DB의 그래프 셋이다.
          Docker Collector 전체가 대상인 API 요청 규칙은 앱이 하나가 아니라 기록만 둔다. */}
      <Body incident={incident}>{(row) => <>
        {incident.kind === 'outage'
          ? <MonitorResponseTimeChart monitorId={incident.targetId} server={row} range={chartRange} incidents={[{
              id: Number(incident.id),
              source: 'uptime', targetName: incident.targetName, targetPath: incident.targetPath, startedAt: incident.startedAt, endedAt: incident.resolvedAt, active: open,
              // 진행 중 구간의 띠는 지금까지 그린다. 차트는 지속 시간을 읽지 않는다.
              durationSec: 0, message: incident.message,
            }]} />
          : incident.targetPath.startsWith('/infrastructure/') && <HostTrends hostId={incident.targetId} disk={incident.disk} row={row} range={chartRange} incident={{
            id: incident.id, name: incident.targetName, startedAt: incident.startedAt, endedAt: incident.resolvedAt,
            label: breachLabel(incident.metric), tone: startTone === 'warn' ? 'attn' : 'crit',
          }} />}
        {isDatabase(incident.targetPath) && <DatabaseTrends id={incident.targetId} row={row} range={chartRange} incident={{
          id: incident.id, name: incident.targetName, startedAt: incident.startedAt, endedAt: incident.resolvedAt,
          label: breachLabel(incident.metric), tone: startTone === 'warn' ? 'attn' : 'crit',
        }} />}
        {source && <RequestEvidence source={source} path={incident.targetPath} range={chartRange} incident={{
          id: incident.id, name: incident.targetName, startedAt: incident.startedAt, endedAt: incident.resolvedAt,
          label: breachLabel(incident.metric), tone: startTone === 'warn' ? 'attn' : 'crit',
        }} />}
        <IncidentTimeline incidentId={incident.id} reloadKey={incident.ack?.at ?? ''} startTone={startTone} hideRule={incident.kind === 'breach'} />
      </>}</Body>
    </div>
  );
}

interface BodyProps { incident: IncidentView; /** 그 장애의 서버. 아직 모르거나 목록에 없으면 없다. */ children: (row?: ServerRow) => ReactNode }
const IncidentBody = ({ children }: BodyProps) => <div className="space-y-section">{children()}</div>;

/**
 * 서버를 아는 본문: 그래프에서 고정한 시각이 그 서버나 앱으로 이어진다.
 * 끝난 업타임 장애는 모니터 화면의 장애 카드와 같은 장애 전후 비교가 추세보다 먼저다. 서버가 무엇을 연결했는지 알아야 칸이 정해지므로
 * 모니터 화면처럼 서버를 불러온 뒤에 본문을 그린다. 먼저 그리면 연결한 데이터가 없는 서버에서 카드가 사라지며 아래가 밀렸다.
 */
function ServerIncidentBody({ incident, children }: BodyProps) {
  const { rows, loaded, loading, error, failed, reload } = useServers({ logSummary: false, includeDocker: true });
  const ended = incident.kind === 'outage' && Boolean(incident.resolvedAt);
  if (ended && !loaded && !error) return <div role="status" className="flex h-64 items-center justify-center gap-3 text-text-muted"><LoaderCircle size={20} className="animate-spin motion-reduce:animate-none" />불러오는 중…</div>;
  const row = rows.find(({ server }) => server.id === incident.serverId);
  return <div className="space-y-section">
    {ended && (error || failed.length > 0) && <LoadErrorBanner title={error ? '장애 전후 비교를 불러오지 못했습니다' : '일부 정보를 불러오지 못했습니다'} message={error ?? partialFailureMessage(failed)}
      onRetry={() => void reload()} retrying={loading} />}
    {ended && row && <section aria-label="장애 전후 비교" data-layout-card className="@container surface-card p-4 empty:hidden sm:p-5"><IncidentCompareRow row={row} incidentId={incident.id} startedAt={incident.startedAt} ended /></section>}
    {children(row)}
  </div>;
}

const isDatabase = (path: string) => path.includes('/databases?');

function targetLabel({ kind, targetPath }: IncidentView): string {
  if (kind === 'outage') return '모니터 보기';
  if (targetPath.startsWith('/infrastructure/')) return '인프라 보기';
  if (isDatabase(targetPath)) return 'DB 보기';
  return targetPath.startsWith('/servers/') ? 'API 요청 보기' : '앱 보기'; // Docker Collector 전체가 대상이면 서버의 API 요청 탭이다
}

/** API 요청 규칙 위반의 대상 주소(`/api/:id`, `/services/:agent/:key?tab=requests`)에서 조회할 앱이나 컨테이너. 그 밖의 주소는 없다. */
function requestSource(path: string): TraceTarget | null {
  const { pathname, searchParams } = new URL(path, 'http://x');
  const [, kind, id, key] = pathname.split('/').map(decodeURIComponent);
  if (kind === 'api' && id) return { kind: 'direct', observedServiceId: id };
  return kind === 'services' && id && key && searchParams.get('tab') === 'requests' ? { kind: 'agent', agentId: id, serviceKey: key } : null;
}

/** 요청 추이(위반한 때의 띠)와 오류 유형. 앱의 API 요청 탭과 같은 컴포넌트이고, 오류 유형의 `모두 보기`는 그 오류로 거른 탭의 전체 요청을 연다. */
function RequestEvidence({ source, path, range, incident }: { source: TraceTarget; path: string; range: GlobalTimeRange; incident: ChartIncident }) {
  const navigate = useNavigate();
  const window = useRequestWindow(range, 0);
  const [traceId, setTraceId] = useState<string | null>(null);
  const shared = { range, window, incidents: [incident], controls: <TimeRangePicker value={range} /> };
  return <>
    {source.kind === 'direct'
      ? <DirectServiceRequestTrends observedServiceId={source.observedServiceId} {...shared} />
      : <AgentServiceRequestTrends agentId={source.agentId} serviceKey={source.serviceKey} {...shared} />}
    <ApiErrorGroupTable source={source} window={window} series={window} refreshKey={0} onOpenTrace={setTraceId}
      onShowAll={({ method, path: pathTemplate, statusCode, message = '' }) => navigate(`${withRange(path, range)}&${new URLSearchParams({ method, pathTemplate, status: String(statusCode), errorMessage: message })}${ALL_REQUESTS_HASH}`)} />
    {traceId && <TracePanel traceId={traceId} target={source} range={range} onClose={() => setTraceId(null)} />}
  </>;
}

const NO_DATABASE = {};

/** DB 규칙 위반의 추이: DB 탭과 같은 그래프 셋에 위반한 때의 띠. 그사이 연결을 해제한 DB는 그릴 값이 없어 구역을 두지 않는다. */
function DatabaseTrends({ id, row, range, incident }: { id: string; row?: ServerRow; range: GlobalTimeRange; incident: ChartIncident }) {
  const load = useCallback(async () => {
    const history = loadHistory(id, range);
    history.catch(() => undefined); // 지운 DB면 아래에서 기다리지 않는다
    const db = (await api.getDatabases() ?? []).find((item) => item.id === id);
    return db ? { db, history: await history } : { db };
  }, [id, range]);
  const { data, stale, error, retry, retrying } = useHeldQuery(load, id, range);
  const target = useDatabaseMoment(row, data?.db ?? NO_DATABASE);
  if (data && !data.db) return null;
  return (
    <Section title="DB 추이" actions={<TimeRangePicker value={range} long />}>
      {error ? <LoadErrorBanner inline title="DB 추이를 불러오지 못했습니다" message={error} onRetry={retry} retrying={retrying} />
        : !data?.db ? <div role="status"><span className="sr-only">DB 추이를 불러오는 중…</span><TrendCardsSkeleton /></div>
          : <div aria-busy={stale} className={staleClass(stale)}>
            {data.history.points.length === 0 ? <EmptyState compact icon={Hourglass} title="이 기간에 받은 값이 없습니다" /> : <DatabaseTrendCards db={data.db} history={data.history} incident={incident} target={target} />}
          </div>}
    </Section>
  );
}

function HostTrends({ hostId, disk, row, range, incident }: {
  hostId: string; disk?: string; row?: ServerRow; range: GlobalTimeRange; incident: ChartIncident;
}) {
  const { data, loading, error, retry } = useInfraMetrics(hostId, range, 0, disk);
  return <InfraTrends target={row && { paths: hostMoment(row) }} controls={<TimeRangePicker value={range} long />} incidents={[incident]} hostId={hostId} charts={data?.charts} loading={loading} range={range} error={error} onRetry={retry} />;
}
