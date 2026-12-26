import { useId, useRef, useState, type ReactNode } from 'react';
import { toast } from 'react-hot-toast';
import { Button, IconButton, OptionText, SecretBox, SecretCopyButton } from '../../components/common';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../hooks/useOverlay';
import { useModalDialog } from '../../hooks/useModalDialog';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { useUncopiedKeyGuard } from '../../hooks/useUncopiedKeyGuard';
import { api, type TeamUser, type UserLink, type UserRole } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatLongDateTime } from '../../utils/incidentFormat';
import { linkCopy, ROLE_DESCRIPTION, ROLE_LABEL } from './userDisplay';
import { useAuth } from '../../contexts/AuthContext';
import { usePasswordForm } from './usePasswordForm';
import { TriangleAlert, X } from 'lucide-react';

/** 한 칸짜리 결정의 대화 상자 틀(역할 바꾸기, 링크, 비밀번호 변경). 점검 시간 창과 같은 모양이다. */
export function UserDialog({ title, danger, description, onClose, onDismiss = onClose, busy, footer, children, onSubmit }: {
  title: string; onClose: () => void; busy?: boolean; footer: ReactNode; children: ReactNode;
  /** 되돌릴 수 없는 일. 제목 앞에 ConfirmDialog와 같은 경고 아이콘을 둔다. */
  danger?: boolean;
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
  const id = useId();
  useModalDialog(true, ref);
  const body = <>
    <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        {danger && <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-crit-bg"><TriangleAlert size={20} className="-translate-y-px text-crit-text" /></span>}
        <h2 id={`${id}-title`} className="type-section-title text-text">{title}</h2>
      </div>
      {/* ✕의 글리프가 본문 글자 열 끝에 오도록 버튼의 안쪽 여백만큼 밖으로 뺀다. */}
      <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={onDismiss} disabled={busy} />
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
      className={`m-auto w-full max-w-lg rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}>
      {onSubmit ? <form noValidate onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>{body}</form> : body}
    </dialog>
  );
}

/** 건넬 주소를 받는 사람이 열 수 없다(초대·재설정 링크, 임시 비밀번호의 접속 주소). 값 상자 바로 위에 둔다. */
export const LocalOnlyNote = () => (
  <p className="flex items-start gap-1.5 type-body text-text"><TriangleAlert className="icon-lead text-attn-text" />이 컴퓨터에서만 열리는 주소입니다. 받는 사람이 접속할 주소로 바꿔 전달하세요.</p>
);

/** 초대·재설정 링크 본문. 복사는 바닥의 `SecretCopyButton`이 한다. 받는 사람이 열 수 없는 주소면 상자 바로 위에서 알린다(설정 방법은 문서의 몫이다). */
export function LinkBox({ link, onCopied }: { link: UserLink; onCopied: () => void }) {
  const { text, localOnly, noun } = linkCopy(link);
  return (
    <div className="space-y-label">
      {localOnly && <LocalOnlyNote />}
      <SecretBox value={text} label={noun} toastMessage="링크를 복사했습니다" onCopied={onCopied} copyable={false} />
      <p className="type-caption-stack text-text-muted">{formatLongDateTime(link.expires_at)}까지 유효하고, 한 번 쓰면 만료됩니다.</p>
    </div>
  );
}

/**
 * 라디오 선택지 하나(제목 + 설명). 역할·초대 방식·토큰 권한이 같이 쓴다. 이름은 제목만이고 설명은 `aria-describedby`다:
 * 라벨이 설명까지 감싸 선택지 이름이 문장 전체로 읽혔다. 목록은 `-my-2`로 hover 여백만큼 당겨 legend와의 간격을 지킨다.
 */
export function RadioOption({ name, value, checked, onChange, title, description, autoFocus }: {
  name: string; value: string; checked: boolean; onChange: () => void; title: ReactNode; description: ReactNode; autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <label className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-md px-2 py-2 transition-colors hover:bg-hover-fill active:bg-press-fill">
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
        data-autofocus={autoFocus && checked ? true : undefined} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
      <OptionText title={<span id={`${id}-title`}>{title}</span>} description={description} descriptionId={`${id}-description`} />
    </label>
  );
}

/** 역할 고르기(초대와 역할 바꾸기가 같이 쓴다). 감싸는 fieldset의 legend가 묶음 이름이다. */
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

/** `writeTokens`는 이 사용자가 만든, 만료되지 않은 쓰기 토큰의 수다. 읽기 전용이 되면 그 토큰도 읽기만 된다. */
export function RoleDialog({ user, writeTokens, onClose, onDone }: { user: TeamUser; writeTokens: number; onClose: () => void; onDone: () => void }) {
  const [role, setRole] = useState<UserRole>(user.role);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (role === user.role) { onClose(); return; }
    setBusy(true);
    try {
      await api.setUserRole(user.id, role);
      toast.success(`${user.name} 님의 역할을 ${ROLE_LABEL[role]}${role === 'admin' ? '로' : '으로'} 변경했습니다`);
      onDone();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <UserDialog title={`${user.name} 님의 역할 바꾸기`} onClose={onClose} busy={busy} onSubmit={() => void save()}
      footer={<><Button type="button" variant="secondary" onClick={onClose}>취소</Button><Button type="submit" loading={busy}>저장</Button></>}>
      <fieldset>
        <legend className="sr-only">역할</legend>
        <RoleOptions name="role-change" value={role} onChange={setRole} autoFocus />
      </fieldset>
      {/* 고른 뒤에 나타나므로 자리(status)는 늘 두어 낭독기가 읽게 한다. */}
      <p role="status" className="type-body text-text empty:hidden">
        {role === 'viewer' && user.role !== 'viewer' && writeTokens > 0 && `이 사용자가 만든 쓰기 토큰 ${writeTokens}개도 읽기 전용으로 바뀝니다.`}
      </p>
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
        : `${user.name} 님에게 전달하세요. 이 링크로 비밀번호를 바꾸면 모든 기기에서 로그아웃됩니다.`}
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
  const leave = useLeaveGuard(form.dirty);
  return (
    <UserDialog title="비밀번호 변경" onClose={onClose} onDismiss={() => leave.dismiss(onClose)} busy={form.busy} onSubmit={form.submit}
      footer={<><Button type="button" variant="secondary" onClick={onClose}>취소</Button><Button type="submit" loading={form.busy}>비밀번호 변경</Button></>}>
      {/* 비밀번호 관리자가 어느 계정의 비밀번호인지 알도록 로그인 ID를 숨겨 둔다. */}
      <input type="text" name="username" autoComplete="username" value={user?.username ?? ''} readOnly hidden />
      {form.fields}
      {leave.dialog}
    </UserDialog>
  );
}
