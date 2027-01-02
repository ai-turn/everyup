import { useTimeRange } from '../../hooks/useTimeRange';
import { LOG_RANGE } from '../../components/common/timeRange';
import { Button, ButtonLink, STATUS_GROUP, TimeRangePicker, Truncate } from '../../components/common';
import { TargetHeader } from '../targets/TargetHeader';
import { LogIngestLevels } from '../logs/components/LogIngestLevels';
import { RESTART_ATTENTION } from './ContainerRestarts';
import { DockerUptimeStatus } from '../uptime/components/DockerUptimeStatus';
import type { AgentServiceFlat, ConnectedAgent, InfrastructureResource } from '../../services/api';
import { ContainerTabs, type DetailTab } from './ContainerTabs';
import { LogRangeControl } from '../logs/logRangeControl';
import { useBreakpoint } from '../../hooks/useMediaQuery';
import { alertRulesPath } from '../alerts/alertTarget';
import { runtimeLabel } from '../services/runtimeLabels';
import { serverPath } from '../servers/serverPaths';
import { DOCKER_CAPABILITY_NAME } from '../connections/connectCopy';
import { enabledCapabilities } from '../services/setupGuide';
import { formatDateTime, formatDuration } from '../../utils/incidentFormat';
import { containerLatency } from './containerValues';
import { Bell } from 'lucide-react';

export interface ContainerDetailViewProps {
  host?: InfrastructureResource;
  service: AgentServiceFlat;
  /** 이 컨테이너를 발견한 Docker Collector. 데이터는 이 ID로 조회한다. */
  agent: ConnectedAgent;
  /** 컨테이너가 속한 서버(ADR 0012). 크럼과 설정 가이드가 이 서버를 가리킨다. */
  serverId: string;
  serverName: string;
  /** 컨테이너 목록에서 열었으면 그 목록으로 돌아가는 링크. */
  back?: { label: string; to: string };
  serviceKey: string;
  refreshKey: number;
  onRefresh: () => void;
  refreshing?: boolean;
  updatedAt: Date | null;
  /** 가장 최근 조회가 실패했다(이전에 불러온 상태를 보이는 중). */
  refreshFailed?: boolean;
  /** 지난 시간을 보고 있다(useRangeRefresh). */
  past: boolean;
  autoRefresh: boolean;
  onAutoRefreshChange: (enabled: boolean) => void;
  tab: DetailTab;
  traceId?: string;
  onTabChange: (tab: DetailTab, source?: 'keyboard') => void;
}

/** 상태 줄의 체크 방식 한 마디: `HTTP 체크 · Node.js · 실행 시간 3일`. */
function checkLine(service: AgentServiceFlat): string {
  // 시작 시각이 없거나 Docker의 빈 시각(0001년)이면 쓰지 않는다. `업타임`은 가용성 수치의 이름이라 `실행 시간`이다.
  const started = service.image ? Date.parse(service.startedAt ?? '') : NaN;
  return [
    service.checkType === 'docker' ? 'Docker 상태 체크' : `${service.checkType.toUpperCase()} 체크`,
    runtimeLabel(service.runtime),
    started > 0 && `실행 시간 ${formatDuration(Math.max(0, Math.floor((Date.now() - started) / 1000)))}`,
  ].filter(Boolean).join(' · ');
}

// Docker Collector가 모으는 데이터 유형(수집 프로필).
const collected = (agent: ConnectedAgent) => enabledCapabilities(agent).map((capability) => DOCKER_CAPABILITY_NAME[capability]).join('·');

export function ContainerDetailView(props: ContainerDetailViewProps) {
  // 넓은 화면의 기간은 탭 줄의 오른쪽 끝이다. 태블릿의 로그 탭만 필터 줄에 둔다.
  const wide = useBreakpoint('sm');
  const desktop = useBreakpoint('lg');
  const logsRangeInFilters = wide && !desktop && props.tab === 'logs';
  const { service, agent, serverId, serviceKey } = props;
  // 응답 시간 차트가 없는 개요는 지금의 값뿐이라 기간을 고르지 않는다. 지난 시간으로 열었으면 카드와 로그가 그 시간을 따른다.
  const rangeUnused = props.tab === 'uptime' && service.checkType === 'docker' && !props.past;
  const agentId = agent.id;
  // 모든 탭이 같은 기간을 쓴다. 기간은 주소(`?range=`)에 있다: 앱 상세·서버 탭과 같고, 메트릭 상세 대화 상자의 기간 선택이 주소를 바꾸면 차트도 따라간다.
  const { range } = useTimeRange(props.tab === 'logs' ? LOG_RANGE : undefined);
  // 마지막 체크 하나의 응답이라 `체크 응답`이다(요청 지연 `p95`와 가른다). 시각은 다른 화면과 같은 표기다(`05:21:53`, 어제 이전은 `11월 17일 05:21:53`). 첫 체크 전에는 상태(`확인 대기`)가 말하므로 적지 않는다.
  const latency = containerLatency(service);
  // 장애 중에는 개요의 장애 카드가 재시작 횟수를 말한다.
  const down = service.seen && !service.healthy;
  const restarts = service.restartCount ?? 0;
  // 탭(health/logs/metrics/…)은 위치가 아니라 하위 뷰이므로 크럼에 넣지 않는다. 담김 관계는 서버 › 컨테이너다(앱 페이지와 같다).
  const server = serverPath(serverId);
  const refresh = { updatedAt: props.updatedAt, past: props.past, failed: props.refreshFailed, onRefresh: props.onRefresh, refreshing: props.refreshing, autoRefresh: props.autoRefresh, onAutoRefreshChange: props.onAutoRefreshChange };

  return (
    <>
      <TargetHeader
        title={service.name}
        crumbs={[{ label: props.serverName, to: server }]}
        back={props.back}
        status={<>
          <span className={STATUS_GROUP}><DockerUptimeStatus service={service} header /></span>
          {service.image && <span className={STATUS_GROUP}><Truncate text={service.image} className="block max-w-md font-mono" /></span>}
          <span className={STATUS_GROUP}>{checkLine(service)}</span>
          {(latency || service.observedAt) && <span className={`${STATUS_GROUP} tabular-nums`}>
            {[latency && `체크 응답 ${latency}`, service.observedAt && `마지막 체크 ${formatDateTime(service.observedAt)}`].filter(Boolean).join(' · ')}
          </span>}
          {!down && restarts >= RESTART_ATTENTION && <span className="text-attn-text sm:hidden">재시작 {restarts.toLocaleString()}회</span>}
        </>}
        // 수집 방식은 서버 단위다: 기능을 더하거나 연결을 고치는 곳은 서버 개요의 설정 가이드다. 서버 이름은 크럼에 있으므로
        // 세부는 Docker Collector가 모으는 데이터 유형이다.
        connection={{ kind: 'docker', detail: collected(agent), action: { label: '설정 가이드', to: server } }}
        fieldsLabel="컨테이너 정보"
        fields={[...(service.endpoint ? [{ label: '체크 주소', value: <span className="wrap-anywhere font-mono">{service.endpoint}</span> }] : []), ...(service.image && restarts > 0 && !down
          ? [{ label: '재시작', value: <span className={restarts >= RESTART_ATTENTION ? 'text-attn-text' : ''}>{restarts.toLocaleString()}회</span> }] : []), { label: '로그 수집 레벨', value: <LogIngestLevels agentId={agentId} serviceKey={serviceKey} /> }]}
        // 주 조작은 제목 줄의 알림 규칙이다. 장애일 때만 오류 로그로 가는 조작을 더한다(이전에는 정상일 때 이유 없이 비활성이었다).
        actions={<>
          <ButtonLink collapseLabel variant="secondary" to={alertRulesPath({ kind: 'agent', agentId, serviceKey })}>
            <Bell />알림 규칙
          </ButtonLink>
          {!service.healthy && <Button variant="secondary" onClick={() => props.onTabChange('logs')}>로그 보기</Button>}
        </>}
        range={logsRangeInFilters || rangeUnused ? undefined : range}
        longRange={props.tab === 'infra'}
        refresh={refresh}
      />
      <LogRangeControl.Provider value={logsRangeInFilters}>
        <ContainerTabs
          key={`${agentId}/${serviceKey}`}
          service={service}
          host={props.host}
          serverId={serverId}
          serverName={props.serverName}
          agentId={agentId}
          serviceKey={serviceKey}
          refreshKey={props.refreshKey}
          range={range}
          rangePicker={desktop && !rangeUnused && <TimeRangePicker size="sm" value={range} long={props.tab === 'infra'} />}
          tab={props.tab}
          traceId={props.traceId}
          onTabChange={props.onTabChange}
        />
      </LogRangeControl.Provider>
    </>
  );
}
