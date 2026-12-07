import { useId, useState } from 'react';
import { Button, Input, OptionText } from '../../components/common';
import { FormSidePanel } from '../../components/common/FormSidePanel';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { api, type InviteInput, type InviteResult } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';
import { LinkBox, RoleOptions, SecretBox } from './UserDialogs';
import { UserPlus } from 'lucide-react';

const METHODS: { value: InviteInput['method']; title: string; description: string }[] = [
  { value: 'link', title: '초대 링크(권장)', description: '링크를 전달하면 본인이 비밀번호를 정합니다. 72시간 동안 한 번만 쓸 수 있습니다.' },
  { value: 'password', title: '임시 비밀번호', description: '지금 만든 비밀번호를 전달합니다. 첫 로그인 때 반드시 바꿉니다.' },
];

const EMPTY: InviteInput = { name: '', username: '', role: 'viewer', method: 'link' };

/**
 * 사용자 초대(밀기 패널, DESIGN.md §7). 제출하면 목록에 `초대됨` 행이 바로 생기고, 패널은 링크나 임시 비밀번호를 한 번 보인다.
 * 메일은 보내지 않는다. 열 때마다 빈 폼에서 시작한다(새 key).
 */
export function InvitePanel({ open, onClose, onInvited }: { open: boolean; onClose: () => void; onInvited: () => void }) {
  const [generation, setGeneration] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setGeneration((value) => value + 1);
  }
  return <InviteFlow key={generation} open={open} onClose={onClose} onInvited={onInvited} />;
}

function InviteFlow({ open, onClose, onInvited }: { open: boolean; onClose: () => void; onInvited: () => void }) {
  const formId = useId();
  const [draft, setDraft] = useState<InviteInput>(EMPTY);
  const [errors, setErrors] = useState<{ username?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<InviteResult | null>(null);
  const dirty = !result && Boolean(draft.name.trim() || draft.username.trim());
  const leave = useLeaveGuard(open && dirty);
  // 닫기·취소는 사용자가 고른 것이라 묻지 않는다. Escape는 입력이 남았으면 묻는다(leave.dismiss).
  const close = () => { leave.release(); onClose(); };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.username.trim()) { setErrors({ username: '이메일을 입력하세요' }); return; }
    setSaving(true);
    setErrors({});
    try {
      setResult(await api.inviteUser(draft));
      onInvited();
    } catch (error) {
      const message = getErrorMessage(error);
      setErrors((error as { code?: string }).code === 'USERNAME_TAKEN' ? { username: message } : { form: message });
    } finally {
      setSaving(false);
    }
  };

  const footer = result
    ? <Button onClick={close}>닫기</Button>
    : <>
      <Button type="button" variant="secondary" onClick={close} disabled={saving}>취소</Button>
      <Button type="submit" form={formId} loading={saving}><UserPlus />초대</Button>
    </>;

  const name = result?.user.name;
  return (
    <FormSidePanel mode="push" open={open} title="사용자 초대" onClose={close} onDismiss={() => leave.dismiss(close)} footer={footer}>
      {leave.dialog}
      {result ? (
        <div role="status" className="space-y-item">
          {result.link ? <>
            <p className="type-body text-text"><span className="font-medium">{name}</span> 님을 초대했습니다. 링크를 전달하세요.</p>
            <LinkBox link={result.link} />
            <p className="type-caption text-text-muted">이 창을 닫아도 목록의 더보기에서 링크를 다시 만들 수 있습니다.</p>
          </> : <>
            <p className="type-body text-text"><span className="font-medium">{name}</span> 님을 추가했습니다. 임시 비밀번호는 지금만 보입니다.</p>
            <SecretBox value={result.temporary_password ?? ''} label="임시 비밀번호" toastMessage="임시 비밀번호를 복사했습니다" />
            <p className="type-caption text-text-muted">첫 로그인 때 비밀번호 변경을 요구합니다. 잊으면 더보기에서 재설정 링크를 만듭니다.</p>
          </>}
        </div>
      ) : (
        <form id={formId} onSubmit={(event) => void submit(event)} noValidate>
          <fieldset disabled={saving} className="space-y-heading">
            {errors.form && <p role="alert" className="type-body text-crit-text">{errors.form}</p>}
            <Field label="이름" htmlFor={`${formId}-name`}>
              {/* 패널은 비모달이라 열릴 때 첫 컨트롤로 포커스가 온다(FormSidePanel). */}
              <Input id={`${formId}-name`} maxLength={100} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label="이메일" htmlFor={`${formId}-email`} required error={errors.username} hint="로그인 ID로 씁니다. 메일은 보내지 않습니다.">
              <Input id={`${formId}-email`} type="email" autoComplete="off" maxLength={200} value={draft.username} invalid={Boolean(errors.username)}
                onChange={(e) => { setDraft({ ...draft, username: e.target.value }); setErrors({}); }} />
            </Field>
            <fieldset>
              <legend className="mb-label type-label text-text-muted">역할</legend>
              <RoleOptions name="invite-role" value={draft.role} onChange={(role) => setDraft({ ...draft, role })} />
            </fieldset>
            <fieldset className="space-y-label">
              <legend className="mb-label type-label text-text-muted">초대 방식</legend>
              {METHODS.map((option) => (
                <label key={option.value} className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-surface-hover">
                  <input type="radio" name="invite-method" value={option.value} checked={draft.method === option.value}
                    onChange={() => setDraft({ ...draft, method: option.value })} className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
                  <OptionText title={option.title} description={option.description} />
                </label>
              ))}
            </fieldset>
          </fieldset>
        </form>
      )}
    </FormSidePanel>
  );
}
