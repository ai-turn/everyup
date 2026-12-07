import { useId, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, Input, OptionText, Select } from '../../components/common';
import { env } from '../../config/env';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { api, type ApiToken, type CreatedApiToken } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';
import { SecretBox, UserDialog } from '../users/UserDialogs';
import { curlLine, DEFAULT_EXPIRY_DAYS, EXPIRY_OPTIONS, expiryHint, SCOPE_DESCRIPTION, SCOPE_LABEL, tokenExpiry, type TokenDraft } from './tokenDisplay';

const NAME_MAX = 64;

/** 토큰 만들기(오버레이, 목업 §2): 이름·범위·만료 셋. 만들면 결과 창(CreatedTokenDialog)으로 넘어간다. */
export function CreateTokenDialog({ initial, onClose, onCreated }: {
  initial: TokenDraft; onClose: () => void; onCreated: (created: CreatedApiToken) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [days, setDays] = useState<number>(DEFAULT_EXPIRY_DAYS);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const leave = useLeaveGuard(draft.name !== initial.name || draft.scope !== initial.scope);
  const close = () => { leave.release(); onClose(); };

  const submit = async () => {
    const name = draft.name.trim();
    if (!name) { setError('이름을 입력하세요'); document.getElementById(`${id}-name`)?.focus(); return; }
    setBusy(true);
    try {
      const created = await api.createApiToken({ name, scope: draft.scope, expires_in_days: days });
      leave.release();
      onCreated(created);
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <UserDialog title="토큰 만들기" onClose={close} onDismiss={() => leave.dismiss(close)} busy={busy} onSubmit={() => void submit()}
      footer={<><Button type="button" variant="quiet" onClick={close}>취소</Button><Button type="submit" loading={busy}>만들기</Button></>}>
      {leave.dialog}
      <Field label="이름" htmlFor={`${id}-name`} required error={error} hint="감사 로그와 마지막 사용에 이 이름이 보입니다.">
        <Input id={`${id}-name`} maxLength={NAME_MAX} value={draft.name} invalid={Boolean(error)} placeholder="ci-deploy"
          onChange={(event) => { setDraft({ ...draft, name: event.target.value }); setError(undefined); }} />
      </Field>
      <fieldset>
        <legend className="mb-label type-label text-text-muted">범위</legend>
        <div role="radiogroup" aria-label="범위" className="space-y-label">
          {(['read', 'write'] as const).map((scope) => (
            <label key={scope} className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-surface-hover">
              <input type="radio" name={`${id}-scope`} value={scope} checked={draft.scope === scope} onChange={() => setDraft({ ...draft, scope })}
                className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
              <OptionText title={SCOPE_LABEL[scope]} description={SCOPE_DESCRIPTION[scope]} />
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="만료" htmlFor={`${id}-expiry`} hint={expiryHint(days)}>
        <Select id={`${id}-expiry`} value={String(days)} onChange={(event) => setDays(Number(event.target.value))}>
          {EXPIRY_OPTIONS.map((option) => <option key={option.days} value={option.days}>{option.label}</option>)}
        </Select>
      </Field>
    </UserDialog>
  );
}

/**
 * 토큰 한 번 보기. 서버는 해시만 남기므로 이 창을 닫으면 다시 볼 수 없다. 그래서 Escape·바깥 클릭으로 닫히지 않는다.
 * 아래의 curl 한 줄에는 실제 토큰이 들어 있어 복사해 바로 200을 확인할 수 있다.
 */
export function CreatedTokenDialog({ created, onClose }: { created: CreatedApiToken; onClose: () => void }) {
  const { token, secret } = created;
  const expiry = tokenExpiry(token);
  return (
    <UserDialog persistent title={`${token.name} 토큰`} onClose={onClose} footer={<Button type="button" onClick={onClose}>닫기</Button>}>
      <p className="type-body text-text">지금 복사하세요. 이 창을 닫으면 다시 볼 수 없습니다.</p>
      <SecretBox value={secret} label="토큰" toastMessage="토큰을 복사했습니다" />
      <div className="space-y-label">
        <p className="type-label text-text-muted">바로 써 보기</p>
        <SecretBox value={curlLine(secret, window.location.origin, env.apiBaseUrl)} label="curl 명령" toastMessage="명령을 복사했습니다" />
      </div>
      <p className="type-caption text-text-muted">
        {SCOPE_LABEL[token.scope]} 범위, {expiry.state === 'never' ? '만료 없음' : `${expiry.label} 만료`}. 잃어버리면 폐기하고 새로 만드세요.
      </p>
    </UserDialog>
  );
}

export function RenameTokenDialog({ token, onClose, onDone }: { token: ApiToken; onClose: () => void; onDone: () => void }) {
  const id = useId();
  const [name, setName] = useState(token.name);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const leave = useLeaveGuard(name !== token.name);
  const close = () => { leave.release(); onClose(); };
  const save = async () => {
    const next = name.trim();
    if (!next) { setError('이름을 입력하세요'); document.getElementById(`${id}-name`)?.focus(); return; }
    if (next === token.name) { close(); return; }
    setBusy(true);
    try {
      await api.renameApiToken(token.id, next);
      leave.release();
      toast.success(`이름을 바꿨습니다: ${next}`);
      onDone();
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <UserDialog title="이름 바꾸기" onClose={close} onDismiss={() => leave.dismiss(close)} busy={busy} onSubmit={() => void save()}
      footer={<><Button type="button" variant="quiet" onClick={close}>취소</Button><Button type="submit" loading={busy}>저장</Button></>}>
      {leave.dialog}
      <Field label="이름" htmlFor={`${id}-name`} required error={error} hint="토큰 값은 그대로이고, 이후 감사 로그에 새 이름이 남습니다.">
        <Input id={`${id}-name`} maxLength={NAME_MAX} value={name} invalid={Boolean(error)}
          onChange={(event) => { setName(event.target.value); setError(undefined); }} />
      </Field>
    </UserDialog>
  );
}
