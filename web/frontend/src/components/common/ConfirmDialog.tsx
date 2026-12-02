import { ReactNode, useRef } from 'react';
import { CircleHelp, TriangleAlert, type LucideIcon } from 'lucide-react';
import { SCRIM_MODAL_DIALOG } from '../../hooks/useOverlay';
import { Button } from './Button';
import { useModalDialog } from '../../hooks/useModalDialog';

type Variant = 'danger' | 'primary';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: Variant;
  icon?: LucideIcon;
  isProcessing?: boolean;
}

const variantStyles: Record<Variant, { iconBg: string; iconText: string; defaultIcon: LucideIcon }> = {
  danger: {
    iconBg: 'bg-crit-bg',
    iconText: 'text-crit-text',
    defaultIcon: TriangleAlert,
  },
  primary: {
    iconBg: 'bg-accent-bg',
    iconText: 'text-text',
    defaultIcon: CircleHelp,
  },
};

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  description,
  confirmLabel,
  cancelLabel,
  variant = 'danger',
  icon,
  isProcessing = false,
}: ConfirmDialogProps) {

  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const styles = variantStyles[variant];
  const Icon = icon ?? styles.defaultIcon;

  useModalDialog(isOpen, dialogRef, cancelRef);

  if (!isOpen) return null;

  return (
    // 네이티브 <dialog>라 Escape·포커스는 브라우저가 맡는다. 배경 클릭은 마우스용 지름길이고, keydown은 Escape를 이 층에 가두기만 한다.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-dialog-title"
      // 맨 위의 모달이 Escape를 가진다. 밑에 깔린 층까지 닫히면 안 된다: 바깥 <dialog>의 onCancel은 React 트리를 따라,
      // 오버레이 패널(useOverlay)은 window의 keydown으로 같은 Escape를 받는다.
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isProcessing) onClose();
      }}
      onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}
      onClick={(e) => {
        // ::backdrop clicks are delivered with the dialog itself as target.
        if (e.target === e.currentTarget && !isProcessing) onClose();
      }}
      className={`m-auto max-h-[calc(100dvh-2rem)] bg-surface border border-border rounded-xl w-full max-w-md shadow-lg overflow-y-auto animate-zoom-in ${SCRIM_MODAL_DIALOG}`}
    >
      <div className="px-6 py-4 border-b border-border flex items-center gap-3">
        <div className={`flex items-center justify-center w-10 h-10 rounded-full ${styles.iconBg}`}>
          <Icon size={20} className={styles.iconText} />
        </div>
        <h2 id="confirm-dialog-title" className="type-section-title text-text">
          {title}
        </h2>
      </div>

      <div className="p-6">
        <div className="text-text-muted mb-2">{message}</div>
        {description && (
          <p className="type-body text-text-muted">{description}</p>
        )}
      </div>

      {/* 푸터 규칙(DESIGN.md §7): 우측 정렬, [취소][주 액션]. 진행 중에도 라벨을 유지해 폭이 흔들리지 않게 한다 */}
      <div className="px-6 pb-6 flex justify-end gap-2">
        <Button
          ref={cancelRef}
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={isProcessing}
        >
          {cancelLabel ?? '취소'}
        </Button>
        <Button
          type="button"
          variant={variant}
          onClick={onConfirm}
          loading={isProcessing}
        >
          {confirmLabel ?? '삭제'}
        </Button>
      </div>
    </dialog>
  );
}
