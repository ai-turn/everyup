import { toast } from 'react-hot-toast';
import { Copy } from 'lucide-react';
import { copyOrWarn } from '../../hooks/useClipboardCopy';
import { IconButton } from './IconButton';
import { COPY_ACTION_MAIN, CopyButton } from './CopyButton';

/**
 * 복사할 값(키, 토큰, 링크, 환경 변수 줄)과 상자 안의 복사 버튼. 값은 가로로 스크롤하지 않고 줄을 바꾼다(DESIGN.md §3.9):
 * 320px에서 토큰 끝이 단서 없이 잘렸고, 스크롤하는 code는 대화 상자의 Tab 순환에서도 빠졌다. 복사한 값은 그대로다.
 * 버튼이 상자 안에 있어 상자가 본문 폭을 채우고, 위아래 상자의 오른쪽 끝이 맞는다.
 * `copyable={false}`는 같은 값을 바닥의 `SecretCopyButton`이 복사하는 한 번 보기 창용이다(같은 이름의 버튼이 둘이면 안 된다).
 */
export function SecretBox({ value, label, toastMessage, autoFocus, onCopied, copyable = true }: {
  value: string; label: string; toastMessage: string; autoFocus?: boolean;
  /** 버튼으로 복사했거나 사용자가 직접 선택해 복사했다(한 번 보기 창의 닫기 확인이 쓴다). */
  onCopied?: () => void;
  copyable?: boolean;
}) {
  const copy = async () => {
    if (!(await copyOrWarn(value))) return;
    onCopied?.();
    toast.success(toastMessage);
  };
  return (
    <div role="group" aria-label={label} className={`flex items-start gap-2 rounded-lg border border-border-strong bg-surface-hover py-1 pl-3 ${copyable ? 'pr-1' : 'pr-3'}`}>
      <code onCopy={onCopied} className="min-w-0 flex-1 py-1.5 font-mono type-caption-stack whitespace-pre-wrap wrap-anywhere text-text">{value}</code>
      {/* 상자(8px)에서 4px 들어온 버튼이라 모서리는 4px이다. 바탕이 surface-hover라 hover 채움은 글자색 틴트(action)다. */}
      {copyable && <IconButton icon={Copy} label={`${label} 복사`} size="sm" className="rounded-sm" data-autofocus={autoFocus || undefined} onClick={() => void copy()} />}
    </div>
  );
}

/**
 * 한 번만 보이는 값 창의 주 버튼(DESIGN.md §6 "한 번만 보이는 값"). 바닥 오른쪽 끝에 두고, 닫기·완료는 그 앞의 보조 버튼이다.
 * 창을 열면 여기로 포커스가 온다(`data-autofocus`).
 */
export function SecretCopyButton({ value, label, onCopied, disabled, disabledReason }: {
  value: string; label: string; onCopied: () => void; disabled?: boolean; disabledReason?: string;
}) {
  return (
    <CopyButton title={label} className={COPY_ACTION_MAIN} disabled={disabled} disabledReason={disabledReason} autoFocus
      onCopy={async () => { const ok = await copyOrWarn(value); if (ok) onCopied(); return ok; }}>
      {label}
    </CopyButton>
  );
}
