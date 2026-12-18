import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'react-hot-toast';
import { Button, IconButton, OptionText, SecretBox, SecretCopyButton } from '../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../hooks/useOverlay';
import { useModalDialog } from '../../hooks/useModalDialog';
import { useUncopiedKeyGuard } from '../../hooks/useUncopiedKeyGuard';
import { api, type TeamUser, type UserLink, type UserRole } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/incidentFormat';
import { linkCopy, ROLE_DESCRIPTION, ROLE_LABEL } from './userDisplay';
import { useAuth } from '../../contexts/AuthContext';
import { usePasswordForm } from './usePasswordForm';
import { X } from 'lucide-react';

/** 한 칸짜리 결정의 대화 상자 틀(역할 바꾸기, 링크, 비밀번호 변경). 점검 시간 창과 같은 모양이다. */
export function UserDialog({ title, description, onClose, onDismiss = onClose, busy, footer, children, onSubmit }: {
  title: string; onClose: () => void; busy?: boolean; footer: ReactNode; children: ReactNode;
  /** 본문 첫 문단. 창을 열면 제목과 함께 읽히도록 `aria-describedby`로 잇는다(ConfirmDialog와 같다). */
  description?: ReactNode;
  /**
   * 머리의 ×·Escape·배경 클릭. 셋은 같은 길이다(DESIGN.md §6). 바뀐 입력이 있으면 `() => leave.dismiss(close)`를,
   * 한 번만 보이는 값이면 `key.guard(close)`를 넘긴다. `onClose`는 아무것도 묻지 않고 닫는다.
   */
  onDismiss?: () => void;
  /** 있으면 본문이 form이 되어 Enter로 제출한다. */
  onSubmit?: () => void;
}) {
  const dismissable = !busy;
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
      <IconButton icon={X} label="닫기" tone="quiet" size="sm" className="-mr-2" onClick={onDismiss} disabled={busy} />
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
      className={`m-auto w-full max-w-lg rounded-xl border border-border bg-surface shadow-lg ${SCRIM_MODAL_DIALOG}`}>
      {onSubmit ? <form noValidate onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>{body}</form> : body}
    </dialog>
  );
}

/**
 * 초대·재설정 링크 본문. 복사는 바닥의 `SecretCopyButton`이 한다. 공개 주소가 없어 경로만 보이면, 받는 사람이 그대로 열 수 없으니
 * 무엇을 해야 하는지를 상자 바로 위 한 문장으로 말한다(설정 방법은 문서의 몫이다).
 */
export function LinkBox({ link, onCopied }: { link: UserLink; onCopied: () => void }) {
  const { text, relative, noun } = linkCopy(link);
  return (
    <div className="space-y-label">
      {relative && <p className="type-body text-text">이 EveryUp 주소 뒤에 경로를 붙여 전달하세요.</p>}
      <SecretBox value={text} label={noun} toastMessage="링크를 복사했습니다" onCopied={onCopied} copyable={false} />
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

/** 한 번 보기 창(DESIGN.md §6): 주 버튼은 복사이고, 복사하기 전에 닫으면 한 번 묻는다. */
export function LinkDialog({ user, link, onClose }: { user: TeamUser; link: UserLink; onClose: () => void }) {
  const copy = linkCopy(link);
  const key = useUncopiedKeyGuard(true, copy.noun);
  const close = key.guard(onClose);
  return (
    <UserDialog title={link.kind === 'invite' ? '초대 링크' : '비밀번호 재설정 링크'} onClose={onClose} onDismiss={close}
      description={link.kind === 'invite'
        ? `${user.name} 님에게 전달하세요. 이전 초대 링크는 더 이상 쓸 수 없습니다.`
        : `${user.name} 님에게 전달하세요. 이 링크로 비밀번호를 바꾸면 그 사용자는 모든 곳에서 로그아웃됩니다.`}
      footer={<><Button type="button" variant="secondary" onClick={close}>닫기</Button><SecretCopyButton value={copy.text} label={copy.label} onCopied={key.markCopied} /></>}>
      <LinkBox link={link} onCopied={key.markCopied} />
      {key.confirm}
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
