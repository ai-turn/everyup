import { useRef } from 'react';
import { IconButton } from '../../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import type { InfrastructureResourceSetup } from '../../../services/api';
import { InfrastructureCollectorSetupResult } from './InfrastructureCollectorSetupResult';
import { useUncopiedKeyGuard } from '../../../hooks/useUncopiedKeyGuard';
import { X } from 'lucide-react';

export function InfrastructureCollectorKeyDialog({
  setup,
  onClose,
}: {
  setup: InfrastructureResourceSetup;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // 연 버튼으로 포커스를 돌려주고 Tab을 창 안에 가둔다(버튼이 사라졌으면 본문으로).
  useModalDialog(true, ref);
  const key = useUncopiedKeyGuard(true);
  const close = key.guard(onClose);
  // No backdrop close: the new API Key is shown once.
  return (
    // Backdrop click is supplemental; Escape and the labelled close button are keyboard equivalents.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby="collector-key-dialog-title"
      onCancel={event => { event.preventDefault(); close(); }}
      // 바깥 클릭도 ×·Escape와 같은 길이다: 키를 복사하기 전이면 먼저 묻는다(DESIGN.md §6).
      {...backdropDismiss(close)}
      className={`m-auto w-full max-w-2xl rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}
    >
      <div className="flex items-center justify-between border-b border-border px-6 py-4">
        <h2 id="collector-key-dialog-title" className="type-card-title text-text">API Key 재발급</h2>
        <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={close} />
      </div>
      <InfrastructureCollectorSetupResult setup={setup} title="새 API Key를 발급했습니다" doneLabel="닫기" onDone={close} onKeyCopied={key.markCopied} />
      {key.confirm}
    </dialog>
  );
}
