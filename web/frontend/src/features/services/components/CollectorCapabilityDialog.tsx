import { useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { X } from 'lucide-react';
import { Button, IconButton, LoadErrorBanner } from '../../../components/common';
import { SCRIM_MODAL_DIALOG } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { api, type AgentCollectionCapability, type ConnectedAgent } from '../../../services/api';
import type { CollectorSetupStatus } from '../../../services/api/agents';
import { getErrorMessage } from '../../../utils/errors';
import { enabledCapabilities } from '../setupGuide';
import { useSetupStatus } from '../useSetupStatus';
import { ApplyScope } from '../../connections/ApplyScope';
import { APPLY_SCOPE, DOCKER_CAPABILITY_NAME } from '../../connections/connectCopy';
import { ReceiptPanel } from './TelemetryReceiptStatus';
import { useActiveOtelInfrastructure } from '../../servers/useInfrastructureSources';

const labels: Record<AgentCollectionCapability, string> = DOCKER_CAPABILITY_NAME;

// Docker 환경의 수집 프로필에 기능 하나를 더한다. ID·키·수집 이력은 그대로이고, 적용 명령은 onApply가 연다.
export function CollectorCapabilityDialog({ agent, capability, onClose, onApply }: {
  agent: ConnectedAgent;
  capability: AgentCollectionCapability;
  onClose: () => void;
  onApply: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const { data: status, error: statusError } = useSetupStatus<CollectorSetupStatus>(`/agents/${agent.id}/setup-status`);
  // 서버당 인프라 출처는 하나다(ADR 0012). 이 서버에 OpenTelemetry Collector 인프라가 있으면 인프라를 더하는 것이 출처를 바꾸는 일이다.
  const otelInfrastructure = useActiveOtelInfrastructure(capability === 'infrastructure' ? agent.serverId : undefined) === true;
  // 연 버튼으로 포커스를 돌려주고 Tab을 창 안에 가둔다(버튼이 사라졌으면 본문으로).
  useModalDialog(true, ref);
  const apply = async () => {
    setSaving(true);
    try {
      const current = await api.getCollectorSetupStatus(agent.id);
      if (!current.profile.capabilities.includes(capability)) {
        await api.updateAgentProfile(agent.id, { kind: 'custom', capabilities: [...current.profile.capabilities, capability] }, otelInfrastructure ? 'docker' : undefined);
      }
      onApply();
    } catch (error) { toast.error(getErrorMessage(error)); }
    finally { setSaving(false); }
  };
  // 이미 고른 기능이라도 설정이 다 맞기 전까지는 적용 명령을 받을 수 있다.
  const enabled = status?.profile.capabilities.includes(capability) ?? false;
  const needsApply = !statusError && status && (!enabled || !status.configApplied || !status.connected);
  return <dialog ref={ref} aria-labelledby="collector-capability-title" onCancel={event => { event.preventDefault(); if (!saving) onClose(); }} className={`m-auto w-full max-w-lg rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}>
    <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
      <h2 id="collector-capability-title" className="min-w-0 type-section-title text-text">{labels[capability]} 연결<span className="text-text-muted"> · {agent.name}</span></h2>
      <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={onClose} disabled={saving} />
    </div>
    <div className="modal-body space-y-label p-6">
      <ApplyScope scope={APPLY_SCOPE.dockerCapability} />
      {otelInfrastructure && (
        // 결과가 달라지는 문장이라 접지 않는다(DESIGN.md §9.17). 서버의 인프라 출처는 하나다(ADR 0012).
        <p className="type-label text-text">인프라를 추가하면 OpenTelemetry Collector 연결은 중지됩니다. 수집한 데이터는 그대로 남습니다.</p>
      )}
      <CapabilityStatus status={status} statusError={statusError} capability={capability} />
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
      <Button variant="quiet" onClick={onClose} disabled={saving}>닫기</Button>
      {needsApply && <Button onClick={() => void apply()} loading={saving}>{!enabled && otelInfrastructure ? 'Docker Collector로 바꾸고 적용 명령 받기' : '적용 명령 받기'}</Button>}
    </div>
  </dialog>;
}

/** 수집 설정을 불러온 결과에 따라: 오류, 확인 중, 이미 선택된 기능(수신 기록), 아직 고르지 않은 기능. */
function CapabilityStatus({ status, statusError, capability }: {
  status: CollectorSetupStatus | null | undefined;
  statusError: string | null | undefined;
  capability: AgentCollectionCapability;
}) {
  if (statusError) return <LoadErrorBanner inline title="수집 설정을 불러오지 못했습니다" message={`${statusError} 5초마다 다시 확인합니다.`} />;
  if (!status) return <p className="type-body text-text-muted">수집 설정 확인 중…</p>;
  const enabled = status.profile.capabilities.includes(capability);
  return <>
    <p className="type-body text-text-muted">{status.connected ? 'Docker Collector 연결됨' : 'Docker Collector 수신 끊김'} · 수집 범위: {enabledCapabilities(status).map(item => labels[item]).join(', ')}</p>
    {enabled ? <>
      <p className="type-body text-text">이미 수집 범위에 포함된 기능입니다. 아래에서 수신 여부를 확인하세요.</p>
      <ReceiptPanel signals={status.signals} expected={[capability === 'api' ? 'traces' : capability]} />
    </> : (capability === 'api' ? <p className="type-body text-text-muted">API 요청을 수집하면 호스트 권한을 쓰는 eBPF Observer도 함께 실행됩니다. 사용 가능한 메모리가 400MB 이상 필요합니다.</p> : null)}
  </>;
}
