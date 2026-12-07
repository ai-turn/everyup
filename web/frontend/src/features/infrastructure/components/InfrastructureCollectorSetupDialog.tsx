import { useRef, useState } from 'react';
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
import { APPLY_SCOPE, connectAction, connectReady } from '../../connections/connectCopy';
import { InfrastructureCollectorSetupResult } from './InfrastructureCollectorSetupResult';
import { useUncopiedKeyGuard } from '../../../hooks/useUncopiedKeyGuard';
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
  // 서버당 호스트 지표 출처는 하나다(ADR 0012). 이 서버의 Docker Collector가 이미 모으면 하나를 고른다.
  const docker = useServerDockerCollector(serverId);
  const conflict = Boolean(docker && collectsHostMetrics(docker));
  const [source, setSource] = useState<MergeInfrastructure | null>(null);
  // 출처를 고르지 않고 연결을 누르면 이유를 적고 선택지로 보낸다(꺼진 버튼은 왜 꺼졌는지 말하지 않는다).
  const [sourceError, setSourceError] = useState<string | null>(null);
  const choiceRef = useRef<HTMLDivElement>(null);
  const keepDocker = conflict && source === 'docker';

  // 연 버튼으로 포커스를 돌려주고 Tab을 창 안에 가둔다(버튼이 사라졌으면 본문으로).
  useModalDialog(true, ref);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (conflict && !source) {
      setSourceError('호스트 지표 출처를 선택하세요.');
      choiceRef.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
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
  const close = key.guard(onClose);

  return (
    // Backdrop click is supplemental; Escape and the labelled close/cancel buttons are keyboard equivalents.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby="infrastructure-collector-dialog-title"
      onCancel={event => { event.preventDefault(); if (!submitting) close(); }}
      // The API Key is shown once — a stray backdrop click must not throw it away. 창 안에서 끌다 밖에서 놓아도 닫지 않는다.
      {...backdropDismiss(() => { if (!submitting && !setup) onClose(); })}
      className={`m-auto w-full max-w-2xl rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
        <div>
          <h2 id="infrastructure-collector-dialog-title" className="type-card-title text-text">{connectAction('infrastructure')}</h2>
          <p className="mt-intra type-body text-text-muted">서버에서 실행하는 OpenTelemetry Collector의 hostmetrics receiver로 CPU, 메모리, 디스크, 네트워크를 수집합니다.</p>
        </div>
        <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={close} disabled={submitting} />
      </div>
      {setup ? (
        <InfrastructureCollectorSetupResult setup={setup} title={connectReady('infrastructure')} onDone={key.guard(done)} onKeyCopied={key.markCopied} />
      ) : (
        <form onSubmit={submit}>
          <div className="modal-body space-y-item p-6">
          <ApplyScope>{APPLY_SCOPE.infrastructure}</ApplyScope>
          {conflict ? (
            <div ref={choiceRef} className="space-y-label">
              <InfraSourceChoice value={source} onChange={(value) => { setSource(value); setSourceError(null); }} descriptions={{
                docker: '지금처럼 Docker Collector가 호스트 지표를 모읍니다. OpenTelemetry Collector는 연결하지 않습니다.',
                otel: 'Docker Collector의 수집에서 인프라를 뺍니다. 서버 개요의 설정 가이드에서 적용 명령을 받아 서버에서 한 번 실행하세요.',
              }} />
              {sourceError && <p role="alert" className="type-caption-stack text-crit-text">{sourceError}</p>}
            </div>
          ) : <DockerHostNote serverId={serverId} serverName={serverName} infrastructure />}
          <div className="rounded-md bg-surface-hover p-4 type-control text-text-muted">
            연결하면 API Key를 발급하고 OpenTelemetry Collector 설정 파일을 만듭니다. API Key는 한 번만 보입니다.
          </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>취소</Button>
            <Button type="submit" loading={submitting}>{keepDocker ? 'Docker Collector 유지' : '연결'}</Button>
          </div>
        </form>
      )}
      {key.confirm}
    </dialog>
  );
}
