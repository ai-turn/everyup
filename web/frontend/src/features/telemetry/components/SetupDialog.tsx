import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { IconButton } from '../../../components/common';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../../hooks/useOverlay';
import { DismissGuardContext, type DismissGuard } from '../../../hooks/useLeaveGuard';
import type { useUncopiedKeyGuard } from '../../../hooks/useUncopiedKeyGuard';

/** 앱 연결, 연결 추가, API Key 재발급이 함께 쓰는 대화 상자 틀. ×·Escape·바깥 클릭은 같은 길이고, 새 키를 복사하기 전이거나 안쪽 폼에 바뀐 입력이 있으면(DismissGuardContext) 먼저 묻는다(DESIGN.md §6). */
export function SetupDialog({ title, keyGuard, busy = false, onClose, children }: {
  title: string; keyGuard: ReturnType<typeof useUncopiedKeyGuard>; busy?: boolean; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useModalDialog(true, ref);
  const guarded = keyGuard.guard(onClose);
  const [formGuard] = useState<RefObject<DismissGuard | null>>(() => ({ current: null }));
  const close = () => { if (!busy) (formGuard.current ?? ((action) => action()))(guarded); };
  return (
    // Backdrop click is supplemental; Escape and the labelled close button are keyboard equivalents.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); close(); }}
      {...backdropDismiss(close)}
      className={`m-auto w-full max-w-2xl rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
        <h2 id={titleId} className="type-section-title text-text">{title}</h2>
        <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={close} disabled={busy} />
      </div>
      <DismissGuardContext.Provider value={formGuard}>{children}</DismissGuardContext.Provider>
      {keyGuard.confirm}
    </dialog>
  );
}
