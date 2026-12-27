import { Button } from '../../../components/common/Button';
import type { CollectorSetupStatus } from '../../../services/api/agents';
import { useSetupStatus } from '../useSetupStatus';
import { useIsAdmin } from '../../../contexts/AuthContext';
import { useState } from 'react';
import { ReceiptPanel } from './TelemetryReceiptStatus';
import { DATA_ORDER, DOCKER_CAPABILITY_NAME } from '../../connections/connectCopy';
import { environmentState } from '../environmentState';
import { receivesTelemetry, setupGuide, type SetupState } from '../setupGuide';
import type {
  AgentCollectionCapability,
  AgentCapabilityStatus,
  AgentServiceSnapshot,
  ConnectedAgent,
} from '../../../services/api';
import { formatDateTime } from '../../../utils/incidentFormat';
import { Check, ChevronDown, ChevronUp, Plus } from 'lucide-react';

const PROFILE_CAPABILITIES = DATA_ORDER.map((capability) => ({ capability, label: DOCKER_CAPABILITY_NAME[capability] }));

// 수집 범위 선택(SegmentedControl)과 같은 이름이다.
const profileLabels = {
  'all-in-one': '전체',
  basic: '기본',
  custom: '사용자 지정',
} as const;

// 원인 뒤에 할 일을 붙인다. 고칠 수 없는 이유는 무엇이 계속 되는지 말한다(capabilities.go의 판정 순서).
const capabilityReasons: Record<string, string> = {
  disabled: '수집 범위에 포함되지 않은 기능입니다',
  docker_unreachable: 'Docker 소켓에 연결하지 못했습니다. Docker가 실행 중인지, Docker Collector에 Docker 소켓이 마운트되어 있는지 확인하세요.',
  hostfs_unavailable: '호스트 파일시스템을 읽지 못했습니다. Docker Collector의 호스트 마운트를 확인하세요.',
  unsupported_arch: '지원하지 않는 CPU 아키텍처입니다(amd64·arm64만 지원). 나머지 수집은 계속됩니다.',
  kernel_unknown: '호스트 커널 버전을 읽지 못했습니다. Docker Collector의 호스트 마운트를 확인하세요.',
  unsupported_kernel: 'Linux 커널 5.8 이상이 필요합니다(RHEL 계열은 RHEL 8 이상). 대신 컨테이너의 상세 수집을 설정하거나 앱에 OpenTelemetry를 연결하세요. 나머지 수집은 계속됩니다.',
  btf_missing: '커널에 BTF 정보가 없어 사용할 수 없습니다. 대신 컨테이너의 상세 수집을 설정하거나 앱에 OpenTelemetry를 연결하세요. 나머지 수집은 계속됩니다.',
  docker_required: '컨테이너 상태 수집을 함께 켜야 합니다',
  observer_not_installed: "eBPF Observer가 설치되지 않았습니다. 사용 가능한 메모리를 600MB 이상 확보한 뒤 '다시 설치'에서 받은 명령을 실행하세요. 나머지 수집은 계속됩니다.",
  observer_not_running: 'eBPF Observer가 실행 중이 아닙니다. 서버에서 docker logs everyup-ebpf로 원인을 확인하세요.',
  automatic_tracing_unavailable: '먼저 API 요청 자동 수집이 동작해야 합니다',
  not_enabled: '선택 기능이 꺼져 있습니다. API 요청 수집은 계속됩니다.',
  kernel_too_old: 'Linux 5.17 이상이 필요합니다. API 요청 수집은 계속됩니다.',
  kernel_lockdown: '커널 Lockdown 정책이 eBPF 쓰기를 막습니다. API 요청 수집은 계속됩니다.',
  lockdown_unknown: '커널 Lockdown 상태를 읽지 못했습니다. API 요청 수집은 계속됩니다.',
};

interface SetupStepProps {
  number: number;
  title: string;
  /** 단계 제목의 수준. 가이드 제목 바로 아래다. */
  heading: 'h3' | 'h4';
  description: string;
  state: SetupState;
  stateLabel: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface Props {
  overviewActions?: React.ReactNode;
  /** 부모가 설정 상태를 이미 조회하면 넘긴다(그러면 이 패널은 조회하지 않는다). 조회 실패 문구는 setupStatusError. */
  setupStatus?: CollectorSetupStatus | null;
  setupStatusError?: string;
  agent: ConnectedAgent;
  services: AgentServiceSnapshot[];
  onInstall?: () => void;
  onInstrument?: () => void;
  /** 미선택 기능을 이 Docker 환경에 더한다. */
  onAddCapability?: (capability: AgentCollectionCapability) => void;
  compact?: boolean;
  /** 모달에서도 설정이 끝났으면 단계를 접는다. 이미 있는 Collector의 다시 설치·적용 명령은 설치 명령이 먼저다. */
  foldWhenSettled?: boolean;
  className?: string;
  /** 서버가 이미 직접 연결(앱, OpenTelemetry Collector)로 수집하는 기능. 더하라는 버튼에서 뺀다. */
  collectedElsewhere?: AgentCollectionCapability[];
}

// 직접 빌드한 이미지는 버전 대신 `dev`를 보고한다(agent/Dockerfile).
const collectorVersion = (version?: string) => `Docker Collector${version === 'dev' ? ' 개발 빌드' : version ? ` v${version}` : ''}`;

function capabilityLabel(status?: AgentCapabilityStatus): string {
  if (!status) return '확인 중';
  if (status.state === 'available') return '완료';
  if (status.state === 'degraded') return '확인 필요';
  return '사용 불가';
}

function capabilityDetail(status?: AgentCapabilityStatus): string | undefined {
  if (!status) return undefined;
  if (!status.reason) return status.detail;
  return capabilityReasons[status.reason] ?? status.detail ?? status.reason;
}

// 단계 표시는 설치 진행 표시(SetupProgress)와 같은 20px 원이다. 상태는 원 모양과 글자로도 말한다(채움만으로 가르지 않는다).
// 대기·선택은 상태가 아니라 아직이라 남은 단계와 같은 중립 채움이다: 강조색은 현재 위치·선택에만 쓴다(DESIGN §1.4).
const APPEARANCE: Record<SetupState, { circle: string; badge: string }> = {
  ready: { circle: 'bg-ok text-bg', badge: 'text-ok-text' },
  waiting: { circle: 'bg-surface-hover text-text-muted', badge: 'text-text-muted' },
  issue: { circle: 'border border-attn text-attn-text', badge: 'text-attn-text' },
  optional: { circle: 'bg-surface-hover text-text-muted', badge: 'text-text-muted' },
};

function SetupStep({
  number,
  title,
  heading: Heading,
  description,
  state,
  stateLabel,
  detail,
  actionLabel,
  onAction,
}: SetupStepProps) {
  const appearance = APPEARANCE[state];
  // 단계는 상자에 담지 않고 열로 둔다(DESIGN §3.1). 상자 안의 틴트 배지·틴트 상세 상자가 대비를 깎고 왼쪽 기준선을 셋으로 갈랐다.
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full type-label-sm ${appearance.circle}`}>
        {state === 'ready' ? <Check /> : state === 'issue' ? '!' : number}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <Heading className="type-label text-text">{title}</Heading>
          <span className={`type-caption ${appearance.badge}`}>{stateLabel}</span>
        </div>
        <p className="mt-intra type-body text-text-muted">{description}</p>
        {(detail || (actionLabel && onAction)) && (
          // 설명 → 상세·조작 8px, 상세 → 조작 8px. 버튼은 글자 폭이다.
          <div className="mt-label flex flex-col items-start gap-label">
            {detail && <p className={`type-body ${state === 'issue' ? 'text-attn-text' : 'text-text-muted'}`}>{detail}</p>}
            {actionLabel && onAction && (
              <Button variant="secondary" size="sm" onClick={onAction}>
                {actionLabel}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function MonitoringSetupPanel({ overviewActions, agent, services, setupStatus, onInstall: install, onInstrument: instrument, onAddCapability: addCapability, compact = false, foldWhenSettled = false, className = '', setupStatusError, collectedElsewhere = [] }: Props) {
  // 설치·상세 수집 설정·기능 추가는 관리자 쓰기다(서버가 거절한다). 읽기 전용 계정에게는 단계와 상태만 보인다(DESIGN §4.11).
  const isAdmin = useIsAdmin();
  const onInstall = isAdmin ? install : undefined;
  const onInstrument = isAdmin ? instrument : undefined;
  const onAddCapability = isAdmin ? addCapability : undefined;
  const statusRequest = useSetupStatus<CollectorSetupStatus>(setupStatus === undefined ? `/agents/${agent.id}/setup-status` : null);
  const status = setupStatus ?? statusRequest.data;
  const statusError = setupStatusError ?? statusRequest.error;
  const report = agent.capabilities;
  const profile = agent.profile;
  const guide = setupGuide(agent, status, Boolean(statusError));
  const { enabled: enabledCapabilities, connected, basicState, tracingState, requiredReady, requiredTotal, requiredComplete, expectedSignals, receiving } = guide;
  const enabledCapabilityLabels = PROFILE_CAPABILITIES
    .filter((item) => guide.collected.includes(item.capability))
    .map((item) => item.label);
  // 서버가 이미 직접 연결로 수집하는 기능은 더하라고 하지 않는다. 같은 화면에서 인프라가 연결됨(탭, 차트)과 미연결(버튼)로 함께 보였다.
  const offered = new Set<AgentCollectionCapability>([...enabledCapabilities, ...collectedElsewhere]);
  const unavailableCapabilities = PROFILE_CAPABILITIES.filter((item) => !offered.has(item.capability));
  const installed = environmentState(agent) !== 'install';
  const injectable = services.filter((service) => service.runtime === 'java' || service.runtime === 'node');
  // 설정이 끝나고 기대한 데이터가 모두 들어오면 단계 카드·수신 목록을 접는다 — 완료된 환경에서도
  // 첫 화면 절반(약 430px)을 차지했다. 문제가 하나라도 있으면 펼친 채로 둔다. 모달(compact)은 설정 과정 자체라 접지 않는다
  // (다시 설치·적용 명령은 예외, foldWhenSettled).
  const settled = (!compact || foldWhenSettled) && guide.settled;
  const [expandedByUser, setExpandedByUser] = useState<boolean | null>(null);
  const expanded = expandedByUser ?? !settled;
  const basicProblem = [
    ...(guide.containerCollection ? [report?.containerMonitoring] : []),
    ...(guide.infrastructure ? [report?.hostMetrics] : []),
  ]
    .find((status) => status && status.state !== 'available');
  const basicIssue = basicState === 'optional'
    ? '이 수집 범위에서는 수집하지 않습니다.'
    : capabilityDetail(basicProblem);
  const traceDetail = capabilityDetail(report?.automaticTracing);
  const propagation = report?.contextPropagation;
  const propagationDetail = propagation
    ? `앱 간 트레이스 연결: ${capabilityLabel(propagation)}${capabilityDetail(propagation) ? ` · ${capabilityDetail(propagation)}` : ''}`
    : undefined;
  const host = report
    ? [report.host.os, report.host.kernelVersion && `kernel ${report.host.kernelVersion}`, report.host.arch]
      .filter(Boolean)
      .join(', ')
    : '';
  const { containerCollection, infrastructure } = guide;
  const basicTitle = containerCollection && infrastructure
    ? '컨테이너·로그·인프라'
    : containerCollection ? '컨테이너·로그'
    : infrastructure ? '인프라'
    : '기본 수집';
  const basicDescription = containerCollection && infrastructure
    ? '컨테이너 상태, stdout 로그와 인프라를 수집합니다.'
    : containerCollection ? '컨테이너 상태와 stdout 로그를 수집합니다.'
    : infrastructure ? '호스트 CPU·메모리·디스크·네트워크를 수집합니다.'
    : '컨테이너 상태, 로그, 인프라를 수집합니다.';
  // 모달·패널(compact)은 그 창의 h2 아래라 h3이다. 서버 개요에서는 섹션(h2)이다.
  const Heading = compact ? 'h3' : 'h2';
  const stepHeading = compact ? 'h4' : 'h3';
  const summarized = settled && !compact;
  const toggle = <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpandedByUser(!expanded)}>
    {expanded ? <ChevronUp /> : <ChevronDown />}{expanded ? '설정 단계 접기' : '설정 단계 보기'}
  </Button>;

  return (
    <section className={`@container space-y-heading ${className}`}>
      <div className={`flex flex-wrap justify-between gap-3 ${summarized && !expanded ? 'items-center' : 'items-start'}`}>
        <div className="min-w-0">
          {/* 진행 수는 제목의 메타다 — 가운데가 아니라 기준선에 맞춘다(DESIGN.md §2.2). 배지 상자 없이 글자로 둔다. */}
          <div className="flex flex-wrap items-baseline gap-x-2">
            <Heading className={`${compact ? 'type-card-title' : 'type-section-title'} text-text`}>{summarized ? 'Docker Collector' : 'Docker Collector 설정 가이드'}</Heading>
            <span className={`whitespace-nowrap type-caption tabular-nums ${requiredComplete ? 'text-ok-text' : 'text-text-muted'}`}>
              필수 항목 {requiredReady}/{requiredTotal}
              {summarized && ` · 데이터 수신 ${receiving}/${expectedSignals.length}`}
              {summarized && report && ` · ${formatDateTime(report.checkedAt)} 확인`}
            </span>
          </div>
          {(!summarized || expanded) && <p className="mt-intra flex flex-wrap gap-x-4 type-body text-text-muted">
            <span>수집 범위: {profileLabels[profile?.kind ?? 'all-in-one']}</span><span>선택: {enabledCapabilityLabels.join(', ') || '없음'}</span>
            {/* 연결 버튼이 있으면 그 줄이 미선택 기능을 말한다. */}
            {!onAddCapability && unavailableCapabilities.length > 0 && <span>미선택: {unavailableCapabilities.map((item) => item.label).join(', ')}</span>}
          </p>}
          {(!summarized || expanded) && onAddCapability && unavailableCapabilities.length > 0 && (
            <div className="mt-label flex flex-wrap gap-2">
              {unavailableCapabilities.map((item) => (
                <Button key={item.capability} variant="secondary" size="sm" onClick={() => onAddCapability(item.capability)}>
                  {/* 출처를 이름에 쓴다. 기능 탭의 `로그 연결`(앱의 OpenTelemetry)과 같은 이름으로 다른 흐름을 열었다. */}
                  <Plus />Docker로 {item.label} 수집
                </Button>
              ))}
            </div>
          )}
        </div>
        {report && (!summarized || expanded) && (
          <div className="space-y-intra type-caption text-text-faint sm:ml-auto sm:text-right">
            <p>{host || '호스트 정보 확인 중'} · {report.host.btf ? 'BTF 있음' : 'BTF 없음'}</p>
            <p>
              {formatDateTime(report.checkedAt)} 확인
            </p>
          </div>
        )}
        {/* 맨 끝에 둔다. 펼치면 생기는 호스트 정보가 뒤에 오면 버튼이 가운데로 밀려 같은 자리에서 다시 접을 수 없었다. */}
        {summarized && toggle}
      </div>

      {settled && !summarized && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="type-body tabular-nums text-text-muted">{`데이터 수신 ${receiving}/${expectedSignals.length}`}</span>
          {toggle}
        </div>
      )}
      {expanded && <div className="space-y-item">
      {/* 열 수는 가이드가 놓인 폭으로 정한다(밀기 패널·모달·서버 개요, DESIGN §3.8). */}
      <div className={`grid grid-cols-1 gap-x-6 gap-y-item @lg:grid-cols-2 ${compact ? '' : '@4xl:grid-cols-4'}`}>
        <SetupStep
          number={1}
          heading={stepHeading}
          title="Docker Collector 설치"
          description="이 서버와 EveryUp을 연결합니다."
          state={connected ? 'ready' : 'waiting'}
          // 설치 전인지는 목록·머리말과 같은 판정이다(environmentState). 설치했는데 수신이 끊겼으면 설치하라고 하지 않는다.
          // 끊긴 상태는 머리말 원인(`Docker Collector 수신 끊김`)과 같은 말이다.
          stateLabel={connected ? '완료' : installed ? '수신 끊김' : '설치 대기'}
          detail={connected
            ? `${collectorVersion(agent.version)} 연결됨`
            : installed ? '최근 2분 동안 Docker Collector가 보낸 데이터가 없습니다. 서버에서 Docker Collector가 실행 중인지 확인하세요.' : '설치 명령을 서버에서 실행하세요.'}
          // 설치 전의 `설치 명령 보기`는 서버 머리말의 주 조작 하나다(같은 버튼이 두 번 있었다). 설치 뒤에는 여기서 다시 설치한다.
          actionLabel={onInstall && (connected || installed) ? '다시 설치' : undefined}
          onAction={onInstall}
        />
        <SetupStep
          number={2}
          heading={stepHeading}
          title={basicTitle}
          description={basicDescription}
          state={basicState}
          // 설치 전에는 아직 확인할 것이 없다(1단계와 같은 `설치 대기`).
          stateLabel={basicState === 'optional' ? '미선택' : basicState === 'ready' ? '완료' : basicState === 'issue' ? '확인 필요' : !installed ? '설치 대기' : guide.basicAwaitingData ? '수신 대기' : '확인 중'}
          detail={basicIssue}
        />
        <SetupStep
          number={3}
          heading={stepHeading}
          title="API 요청 자동 수집"
          description="eBPF Observer로 코드 변경 없이 응답 시간과 트레이스를 수집합니다."
          state={tracingState}
          stateLabel={guide.tracingUnsupported ? '사용 불가' : tracingState === 'optional' ? '미선택' : tracingState === 'waiting' ? (report?.automaticTracing ? '수신 대기' : '확인 중') : report?.automaticTracing ? capabilityLabel(report.automaticTracing) : '완료'}
          detail={guide.tracingUnsupported ? traceDetail : tracingState === 'optional' ? '이 수집 범위에서는 수집하지 않습니다.' : traceDetail || propagationDetail}
        />
        <SetupStep
          number={4}
          heading={stepHeading}
          title="헤더·바디 상세 수집"
          description="OpenTelemetry로 Java·Node.js 앱의 헤더와 바디를 수집합니다(바디는 Node.js만)."
          state="optional"
          stateLabel="선택 기능"
          detail={!receivesTelemetry(agent)
            ? '수집 범위에 API 요청을 추가하면 적용할 수 있습니다.'
            : injectable.length > 0
            ? `컨테이너 ${injectable.length}개에 적용할 수 있습니다.`
            : services.length > 0 ? '자동으로 적용할 수 있는 Java·Node.js 컨테이너가 없습니다.' : '컨테이너를 감지하면 적용할 수 있는 컨테이너 수가 표시됩니다.'}
          actionLabel={injectable.length > 0 && onInstrument && receivesTelemetry(agent) ? '상세 수집 설정' : undefined}
          onAction={onInstrument}
        />
      </div>
        <ReceiptPanel
          heading={stepHeading}
          signals={status?.signals ?? []}
          expected={expectedSignals}
          error={statusError}
          note={!installed ? undefined : !connected ? 'Docker Collector 수신 여부를 확인하는 중입니다.' : status?.configApplied ? '수집 설정이 적용되었습니다.' : "수집 설정이 아직 적용되지 않았습니다. '다시 설치'에서 받은 명령을 서버에서 실행하세요."}
        />
      </div>}
      {summarized && overviewActions}
    </section>
  );
}
