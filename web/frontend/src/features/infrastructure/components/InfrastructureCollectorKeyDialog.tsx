import { useEffect, useRef } from 'react';
import { IconButton } from '../../../components/common';
import { SCRIM_MODAL_DIALOG } from '../../../hooks/useOverlay';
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
  useEffect(() => { ref.current?.showModal(); }, []);
  const key = useUncopiedKeyGuard(true);
  const close = key.guard(onClose);
  // No backdrop close: the new API Key is shown once.
  return (
    <dialog
      ref={ref}
      aria-labelledby="collector-key-dialog-title"
      onCancel={event => { event.preventDefault(); close(); }}
      className={`m-auto w-full max-w-2xl rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}
    >
      <div className="flex items-center justify-between border-b border-border px-6 py-4">
        <h2 id="collector-key-dialog-title" className="type-card-title text-text">API Key 재발급</h2>
        <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={close} />
      </div>
      <InfrastructureCollectorSetupResult setup={setup} title="새 API Key가 발급되었습니다" onDone={close} onKeyCopied={key.markCopied} />
      {key.confirm}
    </dialog>
  );
}
