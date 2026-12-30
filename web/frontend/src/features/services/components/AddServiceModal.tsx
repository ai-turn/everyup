import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../../components/common/Button';
import { IconButton } from '../../../components/common/IconButton';
import { CopyButton } from '../../../components/common/CopyButton';
import { SegmentedControl } from '../../../components/common/SegmentedControl';
import { Toggle } from '../../../components/common/Toggle';
import { SCRIM_MODAL_DIALOG } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import {
  api,
  type AgentCollectionCapability,
  type AgentProfile,
  type AgentProfileKind,
  type MergeInfrastructure,
} from '../../../services/api';
import { InfraSourceChoice } from '../../servers/components/InfraSourceChoice';
import { useActiveOtelInfrastructure } from '../../servers/useInfrastructureSources';
import { COPY_ACTION_PRIMARY, LoadErrorBanner, OptionText, SELECTED_CELL } from '../../../components/common';
import { StatusShape } from '../../../components/common/StatusShape';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { copyOrWarn } from '../../../hooks/useClipboardCopy';
import { getErrorMessage } from '../../../utils/errors';
import { toast } from 'react-hot-toast';
import { MonitoringSetupPanel } from './MonitoringSetupPanel';
import type { useConnectionAddress } from '../useConnectionAddress';
import { useDockerInstall, type DockerInstall } from '../useDockerInstall';
import { ConnectionAddressField } from './ConnectionAddressField';
import { env } from '../../../config/env';
import { QUICKSTART_URL } from '../../../components/layout/DemoHelpLinks';
import { formatClock } from '../../../utils/incidentFormat';
import { ApplyScope } from '../../connections/ApplyScope';
import { focusFirstCapability, noCapabilitySelected } from '../setupGuide';
import { APPLY_SCOPE, DATA_ORDER, DOCKER_CAPABILITY_NAME, DOCKER_INSTALL } from '../../connections/connectCopy';
import { Check, ChevronDown, CircleCheck, RefreshCw, Terminal, Timer, X } from 'lucide-react';

interface Props {
  onClose: () => void;
  onCreated: () => void;
  existingAgent?: { id: string; name: string };
  /**
   * 이 서버에 Docker Collector를 설치한다(서버 추가에서 Docker를 고른 뒤, 기존 서버의 `Docker Collector 설치`). 이름은 서버의 것이고
   * 새 서버를 만들지 않는다(ADR 0012). 이미 있는 Docker Collector의 다시 설치·적용 명령은 existingAgent다.
   */
  server?: { id: string; name: string };
  /** 설치한 Docker Collector에 바뀐 수집 설정을 적용하는 명령이다(기능 연결 뒤). 다시 설치하는 것이 아니다. */
  purpose?: 'install' | 'apply';
  onConfigureInstrumentation?: (agentId: string) => void;
}

type Step = 'form' | 'install';

/**
 * 설치 진행 표시(수집 범위 → 설치 → 기능 확인 → 상세 수집). 서버 추가 패널은 수집 범위를 서버와 함께 고르므로 설치에서 시작한다.
 * 놓인 폭이 좁으면(휴대폰의 시트, 28rem 미만) 지금 단계의 이름만 보이고 나머지는 원과 선이다. 네 칸에 이름을 모두 넣으면
 * 320px에서 칸이 41px라 `Docker Collect/or`처럼 단어 중간에서 끊겼다. 상태는 색 밖에서도 말한다(완료는 체크와 낭독, 지금은 강제 색상의 테두리).
 */
export function SetupProgress({ step, connected, diagnosed }: { step: Step; connected: boolean; diagnosed: boolean }) {
  const steps = [
    { label: '수집 범위', complete: step === 'install', active: step === 'form' },
    // 창 제목이 이미 Docker Collector라 `설치`로 쓴다. `Docker Collector 설치`만 두 줄로 꺾여 단계 이름의 기준선이 어긋났다.
    { label: '설치', complete: connected, active: step === 'install' && !connected },
    { label: '기능 확인', complete: diagnosed, active: connected && !diagnosed },
    { label: '상세 수집', complete: false, active: diagnosed },
  ];
  return (
    <div className="@container">
      <ol aria-label="설치 단계" className="flex gap-1 @md:grid @md:grid-cols-4">
        {steps.map((item, index) => (
          <li key={item.label} aria-current={item.active ? 'step' : undefined}
            className={`flex min-w-0 items-start gap-1.5 ${item.active ? 'flex-[3_1_0%]' : 'flex-1'}`}>
            <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full type-label-sm ${
              item.complete
                ? 'bg-ok text-bg'
                : item.active ? SELECTED_CELL : 'bg-surface-hover text-text-muted'
            }`}>
              {item.complete ? <Check /> : index + 1}
            </span>
            <span className={`min-w-0 pt-0.5 type-label-sm ${item.active || item.complete ? 'text-text' : 'text-text-faint'} ${item.active ? '' : '@max-md:sr-only'}`}>
              {item.label}
              {item.complete && <span className="sr-only"> 완료</span>}
            </span>
            {/* 연결선은 원(20px)의 가운데 높이에 선다. */}
            {index < steps.length - 1 && <span aria-hidden="true" className="flex h-5 min-w-3 flex-1 items-center"><span className="h-px w-full bg-border" /></span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

const PROFILE_OPTIONS: { label: string; value: AgentProfileKind }[] = [
  { label: '전체', value: 'all-in-one' },
  { label: '기본', value: 'basic' },
  { label: '사용자 지정', value: 'custom' },
];

const CAPABILITY_DESCRIPTION: Record<AgentCollectionCapability, string> = {
  uptime: '컨테이너 실행 상태와 응답 체크 결과를 수집합니다.',
  api: 'eBPF Observer(privileged 컨테이너)로 API 요청을 수집합니다.',
  logs: '컨테이너의 stdout·stderr 로그를 수집합니다.',
  metrics: '앱이 OpenTelemetry로 보내는 메트릭을 수집합니다.',
  infrastructure: '호스트 CPU·메모리·디스크·네트워크를 수집합니다.',
};

/** 수집 범위(전체·기본·사용자 지정). 설치 대화 상자와 서버 추가 패널이 같은 선택을 쓴다. */
export function DockerProfileFields({
  profileKind,
  customCapabilities,
  onProfileKindChange,
  onCustomCapabilitiesChange,
  showEmptyError = false,
}: {
  profileKind: AgentProfileKind;
  customCapabilities: AgentCollectionCapability[];
  onProfileKindChange: (profile: AgentProfileKind) => void;
  onCustomCapabilitiesChange: (capabilities: AgentCollectionCapability[]) => void;
  /** 제출했는데 사용자 지정 기능이 하나도 없다. 제출 버튼을 끄지 않고 이 오류로 까닭을 말한다. */
  showEmptyError?: boolean;
}) {
  const errorId = useId();
  const emptyError = showEmptyError && noCapabilitySelected(profileKind, customCapabilities);
  const toggleCapability = (capability: AgentCollectionCapability, enabled: boolean) => {
    const next = new Set(customCapabilities);
    if (enabled) next.add(capability);
    else next.delete(capability);
    if (capability === 'logs' || capability === 'api') next.add('uptime');
    onCustomCapabilitiesChange(DATA_ORDER.filter((option) => next.has(option)));
  };
  const uptimeRequired = customCapabilities.includes('logs') || customCapabilities.includes('api');

  return (
    <div className="space-y-label">
      <span className="block type-label text-text-muted">수집 범위</span>
      <SegmentedControl
        options={PROFILE_OPTIONS}
        value={profileKind}
        onChange={onProfileKindChange}
        size="md"
        ariaLabel="수집 범위"
      />
      {profileKind === 'all-in-one' && (
        <p className="type-body text-text-muted">API 요청을 수집하기 위해 서버의 모든 권한(privileged)으로 실행되는 eBPF Observer 컨테이너도 설치합니다. 앱 메트릭은 앱에서 따로 보내야 합니다.</p>
      )}
      {profileKind === 'basic' && (
        <p className="type-body text-text-muted">컨테이너 상태와 로그만 수집합니다.</p>
      )}
      {emptyError && <p id={errorId} role="alert" className="type-body text-crit-text">수집할 기능을 하나 이상 켜세요</p>}
      {profileKind === 'custom' && (
        <div role="group" data-capability-toggles aria-label="사용자 지정 수집 기능" aria-describedby={emptyError ? errorId : undefined} className="-mx-3 [&_[role=switch]]:scroll-mt-16">
          {DATA_ORDER.map((capability) => {
            const checked = customCapabilities.includes(capability);
            const disabled = capability === 'uptime' && uptimeRequired;
            // 토글(20px)이 제목 줄 높이(20px)와 같아 위로 맞추면 첫 줄에 선다. 제목 → 설명은 OptionText의 4px.
            return (
              <div key={capability} className="flex items-start gap-3 px-3 py-2.5">
                <Toggle
                  checked={checked}
                  onChange={(enabled) => toggleCapability(capability, enabled)}
                  disabled={disabled}
                  ariaLabel={`${DOCKER_CAPABILITY_NAME[capability]} 수집`}
                  title={disabled ? '로그 또는 API 요청 수집에 필요합니다' : undefined}
                />
                <OptionText title={DOCKER_CAPABILITY_NAME[capability]} description={CAPABILITY_DESCRIPTION[capability]} />
              </div>
            );
          })}
        </div>
      )}
      {(profileKind !== 'custom' || customCapabilities.includes('uptime')) && (
        <p className="type-body text-text-muted">Docker Collector는 Docker 소켓에서 정보를 읽기만 하지만, 소켓 접근 권한은 서버 관리자 권한과 같습니다.</p>
      )}
    </div>
  );
}

function AgentForm({
  extra,
  submitting,
  profileKind,
  customCapabilities,
  onProfileKindChange,
  onCustomCapabilitiesChange,
  onClose,
  onSubmit,
  showEmptyError,
}: {
  showEmptyError: boolean;
  /** 수집 범위 아래의 추가 선택(인프라 출처). */
  extra?: ReactNode;
  submitting: boolean;
  profileKind: AgentProfileKind;
  customCapabilities: AgentCollectionCapability[];
  onProfileKindChange: (profile: AgentProfileKind) => void;
  onCustomCapabilitiesChange: (capabilities: AgentCollectionCapability[]) => void;
  onClose: () => void;
  onSubmit: (event: React.FormEvent) => void;
}) {
  return (
    // 본문(p-6)과 바닥 줄(구분선 + px-6 py-4)을 나눈다 — 다른 대화 상자와 같은 골격(DESIGN.md §3.7 패딩, §6).
    <form onSubmit={onSubmit}>
      <div className="modal-body space-y-item p-6">
        <ApplyScope scope={APPLY_SCOPE.docker} />
        <DockerProfileFields profileKind={profileKind} customCapabilities={customCapabilities}
          onProfileKindChange={onProfileKindChange} onCustomCapabilitiesChange={onCustomCapabilitiesChange} showEmptyError={showEmptyError} />
        {extra}
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
        <Button type="button" variant="secondary" onClick={onClose}>
          취소
        </Button>
        <Button type="submit" loading={submitting}>
          설치 명령 받기
        </Button>
      </div>
    </form>
  );
}

function AgentInstallCommand({
  applying,
  connected,
  expanded,
  expiryLabel,
  codeExpired,
  refreshingCode,
  address,
  installCommand,
  codeUnavailable,
  onRefreshCode,
}: {
  /** 이미 있는 Collector에 바뀐 설정을 적용하는 명령이다(설치가 아니다). */
  applying: boolean;
  connected: boolean;
  expanded: boolean;
  expiryLabel: string;
  codeExpired: boolean;
  refreshingCode: boolean;
  address: ReturnType<typeof useConnectionAddress>;
  installCommand: string;
  codeUnavailable: boolean;
  onRefreshCode: () => void;
}) {
  // 만료되는 것은 명령이 아니라 코드다. 만료된 뒤에 "언제까지 쓸 수 있다"를 남기지 않고, 만료 안내는 이 자리 한 곳이다.
  const expiry = codeExpired
    ? `${expiryLabel}에 만료됐습니다. 새 코드 받기를 누르세요.`
    : expiryLabel ? `${expiryLabel}까지 한 번만 쓸 수 있습니다.` : '발급 후 10분 동안 한 번만 쓸 수 있습니다.';
  return (
    <details open={expanded} className="group">
      <summary className="-mx-3 flex cursor-pointer list-none items-center gap-2 rounded-md px-3 py-3 type-label text-text transition-colors hover:bg-hover-fill active:bg-press-fill">
        <Terminal className="text-text" />
        {applying ? '적용 명령' : 'Docker Collector 설치 명령'}
        <span className="ml-auto type-caption text-text-faint">
          {env.isDemoMode ? '실행할 수 없는 예시 명령' : connected ? '다시 설치할 때 사용' : '모니터링할 Linux 서버에서 실행'}
        </span>
        <ChevronDown className="text-text-faint transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-heading pt-2">
        {/* 상자에 담지 않은 한 줄이다: 설치 단계 하나에 채운 상자가 열 개 넘게 쌓였다. */}
        <div className="flex items-start gap-3">
          <Timer className="icon-lead text-text-muted" />
          <div className="min-w-0 flex-1">
            <p className="type-label text-text">일회용 연결 코드</p>
            <p role="status" className={`mt-intra type-body ${codeExpired ? 'text-attn-text' : 'text-text-muted'}`}>{expiry}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onRefreshCode} loading={refreshingCode}><RefreshCw />새 코드 받기</Button>
        </div>

        <ConnectionAddressField address={address} />

        <div className="space-y-label">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="type-label text-text">{applying ? '적용 명령' : '설치 명령'}</p>
              <p className="mt-intra type-body text-text-muted">서버 환경을 검사하고 기존 설정을 백업한 뒤 Docker Collector를 실행합니다.</p>
              {!applying && <p className="mt-intra type-body text-text-muted">Linux, Docker Compose 2.23.1 이상, sudo 권한이 필요합니다. API 요청 자동 수집에는 사용 가능한 메모리도 400MB 이상 필요합니다.</p>}
            </div>
            <CopyButton
              onCopy={() => copyOrWarn(installCommand)}
              title={`${env.isDemoMode ? '예시 ' : ''}${applying ? '적용' : '설치'} 명령 복사`}
              disabledReason={!address.valid ? '연결 주소를 먼저 입력하세요' : codeUnavailable ? '새 코드를 먼저 받으세요' : undefined}
              disabled={!address.valid || codeUnavailable}
              className={COPY_ACTION_PRIMARY}
            >
              <span>복사</span>
            </CopyButton>
          </div>
          {/* 3줄 넘게 접히는 명령이라 행간은 쌓이는 12px 줄(12/18)이다. */}
          {codeUnavailable
            ? <p className="surface-sunken p-4 type-body text-text-muted">{`새 코드를 받으면 ${applying ? '적용' : '설치'} 명령이 여기에 표시됩니다.`}</p>
            : <pre className="whitespace-pre-wrap break-all surface-sunken p-4 font-mono type-caption-stack text-text">{installCommand}</pre>}
        </div>
      </div>
    </details>
  );
}

/**
 * 설치 단계의 본문: 데모 안내, 연결 상태(5초마다 자동 확인), 연결된 뒤의 수집 확인, 설치 명령.
 * 바닥의 버튼은 부르는 쪽이 둔다. 대화 상자는 본문 아래 줄에, 서버 추가 패널은 하단 고정 바에 둔다.
 */
export function DockerInstallBody({ install, purpose = 'install', onInstrument }: {
  install: DockerInstall;
  purpose?: 'install' | 'apply';
  onInstrument?: () => void;
}) {
  const { connected, connectedAgent, detectedServices, setupStatus, setupError, codeExpired } = install;
  const command = (
    <AgentInstallCommand
      applying={purpose === 'apply'}
      connected={connected}
      expanded={!connected || install.existing}
      expiryLabel={install.expiresAt ? formatClock(install.expiresAt) : ''}
      codeExpired={codeExpired && !connected}
      refreshingCode={install.refreshingCode}
      address={install.address}
      installCommand={install.installCommand}
      codeUnavailable={install.codeUnavailable}
      onRefreshCode={() => void install.refreshCode()}
    />
  );
  return (
    <>
      {env.isDemoMode && (
        <div className="space-y-label surface-sunken p-4">
          <p className="type-body text-text">예시 설치 화면입니다. 이 데모에서는 서버를 연결할 수 없습니다.</p>
          <p className="type-body text-text-muted">추가한 예시 서버는 새로고침하면 사라집니다.</p>
          {/* 누르는 자리는 44px로 두되 상자의 위아래 여백은 고르게(-my-3). 문장 밖의 링크도 밑줄로 드러낸다(DESIGN §1.4). */}
          <a href={QUICKSTART_URL} target="_blank" rel="noopener noreferrer" className="-my-3 inline-flex min-h-11 items-center type-body text-text link-underline">
            실제 설치 방법 보기<span className="sr-only"> (새 탭)</span>
          </a>
        </div>
      )}
      {/* 연결 상태는 바뀔 때 화면 낭독기에도 알린다(자동 확인). 상태 확인 실패도 급한 일이 아니라 같은 자리에서 알린다(5초 뒤 다시 확인). */}
      <div role="status" className="space-y-label">
        {setupError && <LoadErrorBanner inline role="status" title="연결 상태를 확인하지 못했습니다" message={setupError} />}
        {/* 상태 상자는 한 문법이다: 제목은 type-label, 설명은 4px 아래 muted, 아이콘·점은 첫 줄에 맞춘다. 대기는 중립 바탕이다. */}
        {connected ? (
          <div className="flex items-start gap-3 surface-sunken p-4">
            <CircleCheck className="icon-lead text-ok-text" />
            <div className="min-w-0">
              <p className="type-label text-text">Docker Collector 연결을 확인했습니다</p>
              <p className="mt-intra type-body text-text-muted">아래에서 기능별 상태를 확인하세요.</p>
            </div>
          </div>
        ) : (
          // 확인은 바닥 줄의 `연결 확인` 하나다. 본문에 같은 동작의 버튼(`지금 확인`)을 또 두지 않는다.
          <div className="flex items-start gap-3 surface-sunken p-4">
            <span className="flex h-5 shrink-0 items-center"><StatusShape tone="idle" /></span>
            <div className="min-w-0">
              {/* 이미 있는 Collector는 지금 연결이 끊긴 것이 아니라 새 명령을 기다린다. 두 상태를 같은 말로 쓰지 않는다. */}
              <p className="type-label text-text">{install.existing ? `${purpose === 'apply' ? '적용' : '설치'} 명령 실행을 기다리는 중` : 'Docker Collector 연결을 기다리는 중'}</p>
              <p className="mt-intra type-body text-text-muted">{install.existing ? '기존 수집은 계속됩니다. ' : ''}5초마다 자동으로 확인합니다.</p>
            </div>
          </div>
        )}
      </div>
      {/* 이미 있는 Collector의 다시 설치·적용 명령은 할 일이 명령 실행이라 명령을 연결 상태 바로 아래에 둔다(완료된 가이드는 접혀 맨 아래다).
          가이드를 다 펼친 아래에 두면 `복사`가 창 밖(y≈1250)이었다. */}
      {install.existing && command}

      {/* 설치 전에는 설치 명령이 먼저다. 가이드는 Collector가 연결된 뒤에 보인다(소유자 결정 4). 이미 있는 Collector의
          다시 설치·적용 명령은 무엇을 적용하는지 가이드가 말하므로 처음부터 보인다. */}
      {connectedAgent && (connected || install.existing) && (
        <MonitoringSetupPanel
          agent={connectedAgent}
          services={detectedServices}
          setupStatus={setupStatus}
          compact
          foldWhenSettled={install.existing}
          onInstrument={onInstrument}
        />
      )}

      {!install.existing && command}
    </>
  );
}

export function AddServiceModal({
  onClose,
  onCreated,
  existingAgent,
  server,
  purpose = 'install',
  onConfigureInstrumentation,
}: Props) {
  const title = purpose === 'apply' ? '적용 명령' : DOCKER_INSTALL;
  const [step, setStep] = useState<Step>(existingAgent ? 'install' : 'form');
  const name = existingAgent?.name ?? server?.name ?? '';
  const [profileKind, setProfileKind] = useState<AgentProfileKind>('all-in-one');
  const [customCapabilities, setCustomCapabilities] = useState<AgentCollectionCapability[]>(['uptime']);
  // 서버당 인프라 출처는 하나다(ADR 0012). 이 서버에 OpenTelemetry Collector 인프라가 있고 고른 수집 범위가 호스트 메트릭을
  // 모으면 하나를 고른다.
  const otelInfrastructure = useActiveOtelInfrastructure(server?.id) === true;
  const collectsInfrastructure = profileKind === 'all-in-one' || (profileKind === 'custom' && customCapabilities.includes('infrastructure'));
  const needsInfraSource = otelInfrastructure && collectsInfrastructure;
  const [infraSource, setInfraSource] = useState<MergeInfrastructure | null>(null);
  // 출처를 고르지 않고 추가를 눌렀다. 버튼을 미리 끄지 않고 제출할 때 이유를 말한다(합치기·인프라 연결과 같다).
  const [infraSourceMissing, setInfraSourceMissing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const install = useDockerInstall({ existingAgent: existingAgent?.id, onConnected: onCreated });
  const [showEmptyError, setShowEmptyError] = useState(false);
  const leave = useLeaveGuard(step === 'form' && !submitting && (infraSource !== null || profileKind !== 'all-in-one'));
  const dialogRef = useRef<HTMLDialogElement>(null);
  // 닫으면 연 버튼(더보기 → 다시 설치 등)으로 포커스를 돌려준다. 예전에는 언마운트 뒤 close()라 body로 떨어졌다.
  useModalDialog(true, dialogRef);
  // 단계가 바뀌면 제출 버튼이 사라진다. 포커스를 새 단계의 본문으로 옮겨 Escape·Tab이 창 안에서 이어진다.
  const installBodyRef = useRef<HTMLDivElement>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !server) return;
    if (noCapabilitySelected(profileKind, customCapabilities)) { setShowEmptyError(true); focusFirstCapability(e.currentTarget as HTMLFormElement); return; }
    if (needsInfraSource && !infraSource) {
      setInfraSourceMissing(true);
      (e.currentTarget as HTMLFormElement).querySelector<HTMLInputElement>('input[name="infrastructure-source"]')?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const profile: AgentProfile = {
        kind: profileKind,
        capabilities: profileKind === 'custom' ? customCapabilities : [],
      };
      const res = await api.createAgent(trimmed, profile, { serverId: server.id, ...(needsInfraSource && infraSource ? { infrastructure: infraSource } : {}) });
      install.start(res.id, res);
      setStep('install');
      requestAnimationFrame(() => installBodyRef.current?.focus());
      onCreated();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const { connected } = install;
  const injectableCount = install.detectedServices.filter(
    (service) => service.runtime === 'java' || service.runtime === 'node',
  ).length;
  const instrument = injectableCount > 0 && onConfigureInstrumentation ? () => onConfigureInstrumentation(install.agentId) : undefined;

  return (
    <dialog
      ref={dialogRef}
      className={`m-auto w-full ${step === 'install' ? 'max-w-2xl' : 'max-w-lg'} rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); leave.dismiss(onClose); }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border">
        {/* 설치할 서버는 제목 옆 메타다. 본문에 `서버 …에 설치합니다` 문장을 또 두지 않는다. */}
        <h2 className="type-section-title text-text">
          {title}{name && <span className="text-text-muted"> · {name}</span>}
        </h2>
        <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={() => leave.dismiss(onClose)} />
      </div>

      <div className="border-b border-border px-6 py-3">
        <SetupProgress step={step} connected={connected} diagnosed={install.diagnosed} />
      </div>

      {step === 'form' ? (
        <AgentForm
          extra={needsInfraSource && (
            <InfraSourceChoice current="otel" value={infraSource} onChange={(source) => { setInfraSource(source); setInfraSourceMissing(false); }}
              error={infraSourceMissing && !infraSource ? '인프라를 수집할 Collector를 선택하세요.' : undefined} descriptions={{
              docker: 'OpenTelemetry Collector 연결을 중지합니다. 수집한 데이터는 그대로 남습니다.',
              otel: 'Docker Collector의 수집 범위에서 인프라를 제외합니다.',
            }} />
          )}
          submitting={submitting}
          profileKind={profileKind}
          customCapabilities={customCapabilities}
          onProfileKindChange={setProfileKind}
          onCustomCapabilitiesChange={setCustomCapabilities}
          onClose={onClose}
          onSubmit={handleCreate}
          showEmptyError={showEmptyError}
        />
      ) : (
        <>
          <div ref={installBodyRef} tabIndex={-1} className="modal-body p-6 space-y-item outline-none">
            <DockerInstallBody install={install} purpose={purpose} onInstrument={instrument} />
          </div>

          <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
            {connected ? (
              <>
                {instrument && (
                  <Button variant="secondary" onClick={instrument}>
                    상세 수집 설정
                  </Button>
                )}
                <Button onClick={onClose}>완료</Button>
              </>
            ) : (
              <>
                <Button variant="secondary" onClick={onClose}>
                  나중에 확인
                </Button>
                {/* 5초마다 자동으로 확인하므로 보조 버튼이다. 이 단계의 주 동작은 설치 명령 복사다(채운 버튼 하나). */}
                <Button
                  variant="secondary"
                  onClick={() => void install.check(true)}
                  loading={install.checking}
                >
                  연결 확인
                </Button>
              </>
            )}
          </div>
        </>
      )}
      {leave.dialog}
    </dialog>
  );
}
