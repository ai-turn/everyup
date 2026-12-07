import { useId, useRef, useState, type ReactNode } from 'react';
import { toast } from 'react-hot-toast';
import { Button, IconButton, OptionText } from '../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../hooks/useOverlay';
import { useModalDialog } from '../../hooks/useModalDialog';
import { copyTextToClipboard } from '../../hooks/useClipboardCopy';
import { api, type TeamUser, type UserLink, type UserRole } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/incidentFormat';
import { linkText, ROLE_DESCRIPTION, ROLE_LABEL } from './userDisplay';
import { usePasswordForm } from './usePasswordForm';
import { Copy, X } from 'lucide-react';

/** 한 칸짜리 결정의 대화 상자 틀(역할 바꾸기, 링크, 비밀번호 변경). 점검 시간 창과 같은 모양이다. */
export function UserDialog({ title, onClose, onDismiss = onClose, busy, footer, children, onSubmit, persistent }: {
  title: string; onClose: () => void; busy?: boolean; footer: ReactNode; children: ReactNode;
  /** Escape·배경 클릭. 바뀐 입력이 있으면 묻도록 `() => leave.dismiss(close)`를 넘긴다(DESIGN.md §6). 닫기 버튼은 onClose. */
  onDismiss?: () => void;
  /** 있으면 본문이 form이 되어 Enter로 제출한다. */
  onSubmit?: () => void;
  /** 한 번만 보이는 값을 담은 창: Escape·바깥 클릭으로 닫히지 않고, 아래의 버튼으로만 닫는다. */
  persistent?: boolean;
}) {
  const dismissable = !busy && !persistent;
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useModalDialog(true, ref);
  const body = <>
    <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
      <h2 id={`${id}-title`} className="type-card-title text-text">{title}</h2>
      {!persistent && <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={onClose} disabled={busy} />}
    </div>
    <div className="modal-body">
    <fieldset disabled={busy} className="min-w-0 space-y-heading p-6">{children}</fieldset>
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-3">{footer}</div>
  </>;
  return (
    // Backdrop click is supplemental; Escape and the labelled close button are keyboard equivalents.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog ref={ref} aria-labelledby={`${id}-title`}
      onCancel={(event) => { event.preventDefault(); if (dismissable) onDismiss(); }}
      {...backdropDismiss(() => { if (dismissable) onDismiss(); })}
      className={`m-auto w-full max-w-md rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}>
      {onSubmit ? <form noValidate onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>{body}</form> : body}
    </dialog>
  );
}

/** 한 번만 보이는 값(링크, 임시 비밀번호)과 복사 버튼. */
export function SecretBox({ value, label, toastMessage }: { value: string; label: string; toastMessage: string }) {
  const copy = async () => {
    try { await copyTextToClipboard(value); toast.success(toastMessage); } catch { toast.error('복사하지 못했습니다. 직접 선택해 복사하세요.'); }
  };
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border-strong bg-surface-hover py-1 pl-3 pr-1">
      <code data-scroll-x aria-label={label} className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono type-caption text-text">{value}</code>
      <IconButton icon={Copy} label={`${label} 복사`} tone="quiet" size="sm" onClick={() => void copy()} />
    </div>
  );
}

/** 초대·재설정 링크 본문. 공개 주소(EVERYUP_PUBLIC_URL)가 없으면 경로만 보이고 한 줄로 알린다. */
export function LinkBox({ link }: { link: UserLink }) {
  const { text, relative } = linkText(link);
  return (
    <div className="space-y-label">
      <SecretBox value={text} label={link.kind === 'invite' ? '초대 링크' : '재설정 링크'} toastMessage="링크를 복사했습니다" />
      {relative && (
        <p className="type-caption text-attn-text">
          공개 주소(EVERYUP_PUBLIC_URL)가 설정되지 않아 경로만 보입니다. 이 EveryUp의 주소 뒤에 붙여 전달하세요.
        </p>
      )}
      <p className="type-caption text-text-muted">{formatDateTime(link.expires_at)}까지 유효하고, 한 번 쓰면 만료됩니다.</p>
    </div>
  );
}

/** 역할 고르기(초대 패널과 역할 바꾸기가 같이 쓴다). */
export function RoleOptions({ name, value, onChange }: { name: string; value: UserRole; onChange: (role: UserRole) => void }) {
  return (
    <div role="radiogroup" aria-label="역할" className="space-y-label">
      {(['viewer', 'admin'] as const).map((role) => (
        <label key={role} className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-surface-hover">
          <input type="radio" name={name} value={role} checked={value === role} onChange={() => onChange(role)}
            className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
          <OptionText title={ROLE_LABEL[role]} description={ROLE_DESCRIPTION[role]} />
        </label>
      ))}
    </div>
  );
}

export function RoleDialog({ user, onClose, onDone }: { user: TeamUser; onClose: () => void; onDone: () => void }) {
  const [role, setRole] = useState<UserRole>(user.role);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (role === user.role) { onClose(); return; }
    setBusy(true);
    try {
      await api.setUserRole(user.id, role);
      toast.success(`${user.name} 님의 역할을 바꿨습니다: ${ROLE_LABEL[role]}`);
      onDone();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <UserDialog title={`${user.name} 님의 역할`} onClose={onClose} busy={busy} onSubmit={() => void save()}
      footer={<><Button type="button" variant="quiet" onClick={onClose}>취소</Button><Button type="submit" loading={busy}>저장</Button></>}>
      <RoleOptions name="role-change" value={role} onChange={setRole} />
      <p className="type-caption text-text-muted">바꾸면 그 사용자의 다음 요청부터 바로 적용됩니다.</p>
    </UserDialog>
  );
}

export function LinkDialog({ user, link, onClose }: { user: TeamUser; link: UserLink; onClose: () => void }) {
  return (
    <UserDialog title={link.kind === 'invite' ? '초대 링크' : '비밀번호 재설정 링크'} onClose={onClose}
      footer={<Button type="button" onClick={onClose}>닫기</Button>}>
      <p className="type-body text-text">
        {link.kind === 'invite'
          ? <>{user.name} 님에게 전달하세요. 이전 초대 링크는 더 이상 쓸 수 없습니다.</>
          : <>{user.name} 님에게 전달하세요. 링크로 비밀번호를 바꾸면 그 사용자의 기존 로그인이 모두 끊깁니다.</>}
      </p>
      <LinkBox link={link} />
    </UserDialog>
  );
}

export function PasswordDialog({ onClose }: { onClose: () => void }) {
  const id = useId();
  const form = usePasswordForm({ id, onDone: onClose });
  return (
    <UserDialog title="비밀번호 변경" onClose={onClose} busy={form.busy} onSubmit={form.submit}
      footer={<><Button type="button" variant="quiet" onClick={onClose}>취소</Button><Button type="submit" loading={form.busy}>변경</Button></>}>
      {form.fields}
    </UserDialog>
  );
}
