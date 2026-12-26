import { useEffect, useId, useRef, useState } from 'react';
import { Button, Input, SecretBox, SecretCopyButton } from '../../components/common';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { useUncopiedKeyGuard } from '../../hooks/useUncopiedKeyGuard';
import { api, type InviteInput, type InviteResult } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';
import { LinkBox, LocalOnlyNote, RadioOption, RoleOptions, UserDialog } from './UserDialogs';
import { linkCopy, loginInfoCopy } from './userDisplay';
import { UserPlus } from 'lucide-react';

const METHODS: { value: InviteInput['method']; title: string; description: string }[] = [
  { value: 'link', title: '초대 링크(권장)', description: '받는 사람이 비밀번호를 설정합니다. 링크는 72시간 동안 한 번만 쓸 수 있습니다.' },
  { value: 'password', title: '임시 비밀번호', description: '자동으로 만든 비밀번호를 전달합니다. 첫 로그인 때 변경해야 합니다.' },
];

const EMPTY: InviteInput = { name: '', username: '', role: 'viewer', method: 'link' };

/**
 * 사용자 초대. 짧은 입력이라 토큰·점검 추가와 같은 대화 상자다. 제출하면 목록에 `초대됨` 행이 바로 생기고, 창은 링크나
 * 임시 비밀번호를 한 번 보인다. 메일은 보내지 않는다.
 */
export function InviteDialog({ onClose, onInvited }: { onClose: () => void; onInvited: () => void }) {
  const formId = useId();
  const [draft, setDraft] = useState<InviteInput>(EMPTY);
  const [errors, setErrors] = useState<{ name?: string; username?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<InviteResult | null>(null);
  const resultRef = useRef<HTMLElement>(null);
  const dirty = !result && Boolean(draft.name.trim() || draft.username.trim());
  const leave = useLeaveGuard(dirty);
  // 바닥의 취소는 묻지 않는다. ×·Escape는 입력이 남았으면 묻는다(leave.dismiss).
  const close = () => { leave.release(); onClose(); };
  // 결과(링크·임시 비밀번호)는 한 번만 보인다. 복사하기 전에 닫으면 ×·Escape·닫기 모두 한 번 묻는다(DESIGN.md §6).
  const secret = result?.link ? linkCopy(result.link) : result ? loginInfoCopy(result) : null;
  const key = useUncopiedKeyGuard(Boolean(secret), secret?.noun);
  const closeResult = key.guard(close);
  // 결과가 폼을 바꿔 끼우면 포커스가 있던 `초대` 버튼이 사라진다. 결과 묶음으로 옮겨 결과 문장을 바로 읽게 한다.
  useEffect(() => { if (result) resultRef.current?.focus(); }, [result]);

  // 초대 링크는 받는 사람이 이름을 넣는다. 임시 비밀번호는 나중에 이름을 넣을 곳이 없어 여기서 받는다.
  const nameRequired = draft.method === 'password';
  const emailInput = () => document.getElementById(`${formId}-email`) as HTMLInputElement | null;
  const emailError = (message: string) => {
    setErrors({ username: message });
    emailInput()?.focus();
  };
  const emailProblem = (username: string) => {
    if (!username) return '이메일을 입력하세요';
    // 서버는 #이 든 로그인 ID를 받지 않는다(handlers/users.go). 보내기 전에 칸에서 알린다.
    if (username.includes('#')) return '이메일에는 #을 쓸 수 없습니다';
    // 형식은 이 창만 본다: 서버와 로그인은 `admin` 같은 ID를 계속 받는다.
    return emailInput()?.validity.typeMismatch ? '이메일 주소를 확인하세요' : undefined;
  };

  const submit = async () => {
    const invalid = {
      name: nameRequired && !draft.name.trim() ? '이름을 입력하세요' : undefined,
      username: emailProblem(draft.username.trim()),
    };
    if (invalid.name || invalid.username) {
      setErrors(invalid);
      (invalid.name ? document.getElementById(`${formId}-name`) : emailInput())?.focus();
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      setResult(await api.inviteUser(draft));
      onInvited();
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'USERNAME_TAKEN') emailError(getErrorMessage(error));
      else if (code === 'INVALID_INPUT') emailError('이메일 주소를 확인하세요');
      else setErrors({ form: getErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  const footer = secret
    ? <><Button variant="secondary" onClick={closeResult}>닫기</Button><SecretCopyButton value={secret.text} label={secret.label} onCopied={key.markCopied} /></>
    : <>
      <Button type="button" variant="secondary" onClick={close} disabled={saving}>취소</Button>
      <Button type="submit" loading={saving}><UserPlus />사용자 초대</Button>
    </>;

  const name = result?.user.name;
  return (
    <UserDialog title="사용자 초대" onClose={close} onDismiss={result ? closeResult : () => leave.dismiss(close)} busy={saving} footer={footer}
      onSubmit={result ? undefined : () => void submit()}>
      {leave.dialog}
      {key.confirm}
      {result ? (
        <section ref={resultRef} tabIndex={-1} aria-labelledby={`${formId}-result`} className="space-y-item outline-none">
          {result.link ? <>
            <p id={`${formId}-result`} className="type-body text-text"><span className="font-medium">{name}</span> 님을 초대했습니다. 링크를 전달하세요.</p>
            <LinkBox link={result.link} onCopied={key.markCopied} />
            <p className="type-caption-stack text-text-muted">링크를 잃어버리면 사용자 목록의 메뉴에서 다시 만드세요.</p>
          </> : <>
            <p id={`${formId}-result`} className="type-body text-text"><span className="font-medium">{name}</span> 님을 초대했습니다. 로그인 정보를 전달하세요. 이 창을 닫으면 임시 비밀번호를 다시 볼 수 없습니다.</p>
            <div className="space-y-label">
              {secret?.localOnly && <LocalOnlyNote />}
              <SecretBox value={secret?.text ?? ''} label="로그인 정보" toastMessage="로그인 정보를 복사했습니다" onCopied={key.markCopied} copyable={false} />
            </div>
            <p className="type-caption-stack text-text-muted">첫 로그인 때 비밀번호를 변경해야 합니다. 비밀번호를 잊으면 사용자 목록의 메뉴에서 재설정 링크를 만드세요.</p>
          </>}
        </section>
      ) : (
        <div className="space-y-group">
          {errors.form && <p role="alert" className="type-body text-crit-text">{errors.form}</p>}
          <div className="space-y-heading">
            <Field label="이름" htmlFor={`${formId}-name`} required={nameRequired} error={errors.name}>
              <Input id={`${formId}-name`} data-autofocus maxLength={100} value={draft.name} invalid={Boolean(errors.name)}
                onChange={(e) => { setDraft({ ...draft, name: e.target.value }); setErrors({ ...errors, name: undefined }); }} />
            </Field>
            <Field label="이메일" htmlFor={`${formId}-email`} required error={errors.username} hint="로그인 ID로 씁니다. 메일은 보내지 않습니다.">
              <Input id={`${formId}-email`} name="email" type="email" autoComplete="off" spellCheck={false} maxLength={200} value={draft.username} invalid={Boolean(errors.username)}
                onChange={(e) => { setDraft({ ...draft, username: e.target.value }); setErrors({ name: errors.name }); }} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-label type-label text-text-muted">역할</legend>
            <RoleOptions name="invite-role" value={draft.role} onChange={(role) => setDraft({ ...draft, role })} />
          </fieldset>
          <fieldset>
            <legend className="mb-label type-label text-text-muted">초대 방식</legend>
            <div className="-my-2">
              {METHODS.map((option) => (
                <RadioOption key={option.value} name="invite-method" value={option.value} checked={draft.method === option.value}
                  onChange={() => { setDraft({ ...draft, method: option.value }); setErrors({ ...errors, name: undefined }); }} title={option.title} description={option.description} />
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </UserDialog>
  );
}
