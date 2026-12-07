import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'react-hot-toast';
import { Button, IconButton, OptionText } from '../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../hooks/useOverlay';
import { useModalDialog } from '../../hooks/useModalDialog';
import { copyTextToClipboard } from '../../hooks/useClipboardCopy';
import { api, type TeamUser, type UserLink, type UserRole } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/incidentFormat';
import { linkText, ROLE_DESCRIPTION, ROLE_LABEL } from './userDisplay';
import { useAuth } from '../../contexts/AuthContext';
import { usePasswordForm } from './usePasswordForm';
import { Copy, X } from 'lucide-react';

/** 한 칸짜리 결정의 대화 상자 틀(역할 바꾸기, 링크, 비밀번호 변경). 점검 시간 창과 같은 모양이다. */
export function UserDialog({ title, description, onClose, onDismiss = onClose, busy, footer, children, onSubmit, persistent }: {
  title: string; onClose: () => void; busy?: boolean; footer: ReactNode; children: ReactNode;
  /** 본문 첫 문단. 창을 열면 제목과 함께 읽히도록 `aria-describedby`로 잇는다(ConfirmDialog와 같다). */
  description?: ReactNode;
  /** Escape·배경 클릭. 바뀐 입력이 있으면 묻도록 `() => leave.dismiss(close)`를 넘긴다(DESIGN.md §6). 닫기 버튼은 onClose. */
  onDismiss?: () => void;
  /** 있으면 본문이 form이 되어 Enter로 제출한다. */
  onSubmit?: () => void;
  /** 한 번만 보이는 값을 담은 창: Escape·바깥 클릭으로 닫히지 않고, 아래의 버튼으로만 닫는다. */
  persistent?: boolean;
}) {
  const dismissable = !busy && !persistent;
  const ref = useRef<HTMLDialogElement>(null);
  const initialFocus = useRef<HTMLElement | null>(null);
  const id = useId();
  // 처음 포커스는 `data-autofocus`가 붙은 칸이다(패널의 useOverlay와 같은 약속). 없으면 브라우저가 첫 버튼(닫기 ✕)을 골라
  // 창을 열자마자 닫기 툴팁이 떴다. layout effect라 useModalDialog의 effect보다 먼저 찾는다.
  useLayoutEffect(() => { initialFocus.current = ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? null; }, []);
  useModalDialog(true, ref, initialFocus);
  const body = <>
    <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
      <h2 id={`${id}-title`} className="type-card-title text-text">{title}</h2>
      {/* ✕의 글리프가 본문 글자 열 끝에 오도록 버튼의 안쪽 여백만큼 밖으로 뺀다. */}
      {!persistent && <IconButton icon={X} label="닫기" tone="quiet" size="sm" className="-mr-2" onClick={onClose} disabled={busy} />}
    </div>
    <div className="modal-body">
    <fieldset className="min-w-0 space-y-heading p-6">
      {description && <p id={`${id}-description`} className="type-body text-text">{description}</p>}
      {children}
    </fieldset>
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">{footer}</div>
  </>;
  return (
    // Backdrop click is supplemental; Escape and the labelled close button are keyboard equivalents.
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog ref={ref} aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-description` : undefined}
      onCancel={(event) => { event.preventDefault(); if (dismissable) onDismiss(); }}
      {...backdropDismiss(() => { if (dismissable) onDismiss(); })}
      className={`m-auto w-full max-w-md rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}>
      {onSubmit ? <form noValidate onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>{body}</form> : body}
    </dialog>
  );
}

/**
 * 한 번만 보이는 값(링크, 임시 비밀번호, 토큰)과 복사 버튼. 값은 가로로 스크롤하지 않고 줄을 바꾼다(DESIGN.md §3.9):
 * 320px에서 토큰 끝이 단서 없이 잘렸고, 스크롤하는 code는 대화 상자의 Tab 순환에서도 빠졌다. 복사한 값은 그대로다.
 */
export function SecretBox({ value, label, toastMessage, autoFocus }: { value: string; label: string; toastMessage: string; autoFocus?: boolean }) {
  const copy = async () => {
    try { await copyTextToClipboard(value); toast.success(toastMessage); } catch { toast.error('복사하지 못했습니다. 내용을 직접 선택해 복사하세요.'); }
  };
  return (
    <div role="group" aria-label={label} className="flex items-start gap-2 rounded-lg border border-border-strong bg-surface-hover py-1 pl-3 pr-1">
      <code className="min-w-0 flex-1 py-1.5 font-mono type-caption-stack whitespace-pre-wrap break-all text-text">{value}</code>
      {/* 상자(8px)에서 4px 들어온 버튼이라 모서리는 4px이다. 바탕이 surface-hover라 hover 채움은 글자색 틴트(action)다. */}
      <IconButton icon={Copy} label={`${label} 복사`} size="sm" className="rounded-sm" data-autofocus={autoFocus || undefined} onClick={() => void copy()} />
    </div>
  );
}

/** 초대·재설정 링크 본문. 공개 주소(EVERYUP_PUBLIC_URL)가 없으면 경로만 보이고 한 줄로 알린다. */
export function LinkBox({ link, autoFocus }: { link: UserLink; autoFocus?: boolean }) {
  const { text, relative } = linkText(link);
  return (
    <div className="space-y-label">
      <SecretBox value={text} label={link.kind === 'invite' ? '초대 링크' : '재설정 링크'} toastMessage="링크를 복사했습니다" autoFocus={autoFocus} />
      {relative && (
        <p className="type-caption-stack text-attn-text">
          공개 주소(<code className="font-mono">EVERYUP_PUBLIC_URL</code>)가 설정되지 않아 경로만 보입니다. 이 EveryUp의 주소 뒤에 붙여 전달하세요.
        </p>
      )}
      <p className="type-caption-stack text-text-muted">{formatDateTime(link.expires_at)}까지 유효하고, 한 번 쓰면 만료됩니다.</p>
    </div>
  );
}

/**
 * 라디오 선택지 하나(제목 + 설명). 역할·초대 방식·토큰 범위가 같이 쓴다. 이름은 제목만이고 설명은 `aria-describedby`다:
 * 라벨이 설명까지 감싸 선택지 이름이 문장 전체로 읽혔다. 목록은 `-my-2`로 hover 여백만큼 당겨 legend와의 간격을 지킨다.
 */
export function RadioOption({ name, value, checked, onChange, title, description, autoFocus }: {
  name: string; value: string; checked: boolean; onChange: () => void; title: ReactNode; description: ReactNode; autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <label className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-2 py-2 transition-colors hover:bg-surface-hover">
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
        data-autofocus={autoFocus && checked ? true : undefined} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
      <OptionText title={<span id={`${id}-title`}>{title}</span>} description={description} descriptionId={`${id}-description`} />
    </label>
  );
}

/** 역할 고르기(초대 패널과 역할 바꾸기가 같이 쓴다). 감싸는 fieldset의 legend가 묶음 이름이다. */
export function RoleOptions({ name, value, onChange, autoFocus }: { name: string; value: UserRole; onChange: (role: UserRole) => void; autoFocus?: boolean }) {
  return (
    <div className="-my-2">
      {(['viewer', 'admin'] as const).map((role) => (
        <RadioOption key={role} name={name} value={role} checked={value === role} onChange={() => onChange(role)}
          title={ROLE_LABEL[role]} description={ROLE_DESCRIPTION[role]} autoFocus={autoFocus} />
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
      footer={<><Button type="button" variant="secondary" onClick={onClose}>취소</Button><Button type="submit" loading={busy}>저장</Button></>}>
      <fieldset>
        <legend className="sr-only">역할</legend>
        <RoleOptions name="role-change" value={role} onChange={setRole} autoFocus />
      </fieldset>
    </UserDialog>
  );
}

export function LinkDialog({ user, link, onClose }: { user: TeamUser; link: UserLink; onClose: () => void }) {
  return (
    <UserDialog title={link.kind === 'invite' ? '초대 링크' : '비밀번호 재설정 링크'} onClose={onClose}
      description={link.kind === 'invite'
        ? `${user.name} 님에게 전달하세요. 이전 초대 링크는 더 이상 쓸 수 없습니다.`
        : `${user.name} 님에게 전달하세요. 이 링크로 비밀번호를 바꾸면 그 사용자는 모든 곳에서 로그아웃됩니다.`}
      footer={<Button type="button" variant="quiet" onClick={onClose}>닫기</Button>}>
      <LinkBox link={link} autoFocus />
    </UserDialog>
  );
}

export function PasswordDialog({ onClose }: { onClose: () => void }) {
  const id = useId();
  const { user } = useAuth();
  const form = usePasswordForm({ id, onDone: onClose });
  return (
    <UserDialog title="비밀번호 변경" onClose={onClose} busy={form.busy} onSubmit={form.submit}
      footer={<><Button type="button" variant="secondary" onClick={onClose}>취소</Button><Button type="submit" loading={form.busy}>비밀번호 변경</Button></>}>
      {/* 비밀번호 관리자가 어느 계정의 비밀번호인지 알도록 로그인 ID를 숨겨 둔다. */}
      <input type="text" name="username" autoComplete="username" value={user?.username ?? ''} readOnly hidden />
      {form.fields}
    </UserDialog>
  );
}
