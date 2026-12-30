import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, IconButton } from '../../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { api, type InfrastructureResource, type InfrastructureResourceSetup, type MergeInfrastructure } from '../../../services/api';
import { InfraSourceChoice } from '../../servers/components/InfraSourceChoice';
import { collectsHostMetrics, useServerDockerCollector } from '../../servers/useInfrastructureSources';
import { getErrorMessage } from '../../../utils/errors';
import { ApplyScope } from '../../connections/ApplyScope';
import { DockerHostNote } from '../../connections/DockerHostNote';
import { APPLY_SCOPE, KEY_SHOWN_ONCE, connectAction, connectReady } from '../../connections/connectCopy';
import { InfrastructureCollectorSetupResult } from './InfrastructureCollectorSetupResult';
import { useUncopiedKeyGuard } from '../../../hooks/useUncopiedKeyGuard';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { X } from 'lucide-react';

export function InfrastructureCollectorSetupDialog({
  onClose,
  onCreated,
  onIssued,
  serverId,
  serverName,
}: {
  onClose: () => void;
  onCreated: (resource: InfrastructureResource) => void;
  /** 리소스를 만들고 키를 발급한 직후. 안내를 보고 닫기(X)로 닫아도 만든 것이 있다고 알 수 있다. */
  onIssued?: () => void;
  /** 리소스를 만들 서버. */
  serverId: string;
  /** 리소스는 서버마다 하나라 이름을 묻지 않고 서버 이름을 쓴다. */
  serverName: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [setup, setSetup] = useState<InfrastructureResourceSetup | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // 서버당 인프라 출처는 하나다(ADR 0012). 이 서버의 Docker Collector가 이미 모으면 하나를 고른다.
  const docker = useServerDockerCollector(serverId);
  const conflict = Boolean(docker && collectsHostMetrics(docker));
  const [source, setSource] = useState<MergeInfrastructure | null>(null);
  // 출처를 고르지 않고 연결을 누르면 이유를 적고 선택지로 보낸다(꺼진 버튼은 왜 꺼졌는지 말하지 않는다).
  const [sourceError, setSourceError] = useState<string | null>(null);
  const keepDocker = conflict && source === 'docker';

  // 연 버튼으로 포커스를 돌려주고 Tab을 창 안에 가둔다(버튼이 사라졌으면 본문으로).
  useModalDialog(true, ref);
  // 연결을 누른 버튼은 결과로 바뀌며 사라진다. 다음에 할 일(복사)로 포커스를 옮긴다.
  useEffect(() => { if (setup) ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(); }, [setup]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (conflict && !source) {
      setSourceError('인프라를 수집할 Collector를 선택하세요.');
      ref.current?.querySelector<HTMLInputElement>('input[name="infrastructure-source"]')?.focus();
      return;
    }
    if (keepDocker) { onClose(); return; }
    setSubmitting(true);
    try {
      setSetup(await api.createInfrastructureResource({ name: serverName, serverId, ...(conflict ? { infrastructure: 'otel' as const } : {}) }));
      onIssued?.();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };
  const done = () => {
    if (setup) onCreated(setup);
    onClose();
  };
  // 키를 받은 뒤에는 닫기·완료 모두, 키를 복사하기 전이면 먼저 묻는다.
  const key = useUncopiedKeyGuard(Boolean(setup));
  const leave = useLeaveGuard(!setup && !submitting && source !== null);
  const close = setup ? key.guard(onClose) : () => leave.dismiss(onClose);

  return (
    // Backdrop click is supplemental; Escape and the labelled close/cancel buttons are keyboard equivalents.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby="infrastructure-collector-dialog-title"
      onCancel={event => { event.preventDefault(); if (!submitting) close(); }}
      // ×·Escape·바깥 클릭은 같은 길이다(close): 키를 복사하기 전이면 먼저 묻는다(DESIGN.md §6). 창 안에서 끌다 밖에서 놓아도 닫지 않는다.
      {...backdropDismiss(() => { if (!submitting) close(); })}
      className={`m-auto w-full max-w-2xl rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
        <h2 id="infrastructure-collector-dialog-title" className="type-section-title text-text">{connectAction('infrastructure')}</h2>
        <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={close} disabled={submitting} />
      </div>
      {setup ? (
        <InfrastructureCollectorSetupResult setup={setup} title={connectReady('infrastructure')} onDone={key.guard(done)} onKeyCopied={key.markCopied} />
      ) : (
        <form onSubmit={submit}>
          <div className="modal-body space-y-item p-6">
          <ApplyScope scope={APPLY_SCOPE.infrastructure} />
          {conflict ? (
            <InfraSourceChoice current="docker" value={source} onChange={(value) => { setSource(value); setSourceError(null); }} error={sourceError ?? undefined} descriptions={{
                docker: 'OpenTelemetry Collector는 연결하지 않습니다.',
                otel: 'Docker Collector의 수집 범위에서 인프라를 제외합니다. 연결한 뒤 설정 가이드의 \'다시 설치\'에서 받은 명령을 서버에서 한 번 실행하세요.',
              }} />
          ) : <DockerHostNote serverId={serverId} serverName={serverName} infrastructure />}
          {/* 결과가 달라지는 한 문장만 접지 않고 제출 버튼 앞에 둔다(DESIGN.md §9.17). Docker Collector를 남기면 키를 받지 않는다. */}
          {!keepDocker && <p className="type-label text-text">{KEY_SHOWN_ONCE}</p>}
          </div>
          <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>취소</Button>
            <Button type="submit" loading={submitting}>{keepDocker ? 'Docker Collector 유지' : '연결'}</Button>
          </div>
        </form>
      )}
      {key.confirm}
      {leave.dialog}
    </dialog>
  );
}
