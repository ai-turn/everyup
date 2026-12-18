import { ReactNode, useId, useRef } from 'react';
import { CircleHelp, TriangleAlert, type LucideIcon } from 'lucide-react';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../hooks/useOverlay';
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
  const id = useId();

  useModalDialog(isOpen, dialogRef, cancelRef);

  if (!isOpen) return null;

  return (
    // 네이티브 <dialog>라 Escape·포커스는 브라우저가 맡는다. 배경 클릭은 마우스용 지름길이고, keydown은 Escape를 이 층에 가두기만 한다.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      // 본문(무엇이 바뀌는지)을 제목 다음에 읽는다.
      aria-describedby={description ? `${id}-message ${id}-description` : `${id}-message`}
      // 맨 위의 모달이 Escape를 가진다. 밑에 깔린 층까지 닫히면 안 된다: 바깥 <dialog>의 onCancel은 React 트리를 따라,
      // 오버레이 패널(useOverlay)은 window의 keydown으로 같은 Escape를 받는다.
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isProcessing) onClose();
      }}
      onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}
      // ::backdrop clicks are delivered with the dialog itself as target. 창 안에서 끌다 밖에서 놓은 것은 닫지 않는다.
      {...backdropDismiss(() => { if (!isProcessing) onClose(); })}
      className={`m-auto bg-surface border border-border rounded-xl w-full max-w-lg shadow-lg ${SCRIM_MODAL_DIALOG}`}
    >
      {/* 아이콘은 32px이라 머리 줄이 다른 대화 상자(제목 + 닫기)와 같은 65px이다. 휴대폰은 간격 8px: 제목 자리가 넓어져 `API Key` 같은 짧은 제목이 두 줄로 갈리지 않는다. */}
      <div className="px-6 py-4 border-b border-border flex items-center gap-2 sm:gap-3">
        <div className={`flex shrink-0 items-center justify-center size-8 rounded-full ${styles.iconBg}`}>
          {/* 세모는 무게 중심이 아래라 원 안에서 처져 보인다. 1px 올린다. */}
          <Icon size={20} className={`${styles.iconText} ${Icon === TriangleAlert ? '-translate-y-px' : ''}`} />
        </div>
        <h2 id={`${id}-title`} className="type-card-title text-text">
          {/* 한 낱말인 `API Key`는 가운데서 줄을 바꾸지 않는다. */}
          {title.replace(/API Key/g, 'API Key')}
        </h2>
      </div>

      <div className="modal-body space-y-label p-6">
        <div id={`${id}-message`} className="type-body text-pretty text-text">{message}</div>
        {description && (
          <p id={`${id}-description`} className="type-body text-pretty text-text-muted">{description}</p>
        )}
      </div>

      {/* 푸터 규칙(DESIGN.md §7): 우측 정렬, [취소][주 액션]. 진행 중에도 라벨을 유지해 폭이 흔들리지 않게 한다 */}
      <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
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
