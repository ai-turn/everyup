import { useId, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, Input, SecretBox, SecretCopyButton, Select } from '../../components/common';
import { env } from '../../config/env';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { useUncopiedKeyGuard } from '../../hooks/useUncopiedKeyGuard';
import { api, type ApiToken, type CreatedApiToken } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';
import { RadioOption, UserDialog } from '../users/UserDialogs';
import { curlLine, serversUrl, DEFAULT_EXPIRY_DAYS, EXPIRY_OPTIONS, expiryHint, SCOPE_DESCRIPTION, SCOPE_LABEL, tokenExpiry, type TokenDraft } from './tokenDisplay';
import { Plus } from 'lucide-react';

const NAME_MAX = 64;

/** 이름 칸의 검사. `maxLength`로 막으면 붙여 넣은 이름이 말없이 잘려서, 제출할 때 칸 아래에 알린다. */
function nameError(name: string): string | undefined {
  if (!name) return '이름을 입력하세요';
  if (name.length > NAME_MAX) return `이름을 ${NAME_MAX}자 이하로 입력하세요`;
  return undefined;
}

/** 토큰 추가(오버레이, 목업 §2): 이름·범위·만료 셋. 추가하면 결과 창(CreatedTokenDialog)으로 넘어간다. 만료된 토큰의 이름을 받아 열면 다시 만들기다. */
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
    const invalid = nameError(name);
    if (invalid) { setError(invalid); document.getElementById(`${id}-name`)?.focus(); return; }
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
    <UserDialog title={initial.name ? '토큰 다시 만들기' : '토큰 추가'} onClose={close} onDismiss={() => leave.dismiss(close)} busy={busy} onSubmit={() => void submit()}
      footer={<><Button type="button" variant="secondary" onClick={close}>취소</Button><Button type="submit" loading={busy}><Plus />추가</Button></>}>
      {leave.dialog}
      <Field label="이름" htmlFor={`${id}-name`} required error={error} hint="감사 로그에 이 이름으로 남습니다.">
        <Input id={`${id}-name`} name="token-name" data-autofocus autoComplete="off" spellCheck={false} value={draft.name} invalid={Boolean(error)} placeholder="ci-deploy"
          onChange={(event) => { setDraft({ ...draft, name: event.target.value }); setError(undefined); }} />
      </Field>
      <fieldset>
        <legend className="mb-label type-label text-text-muted">범위</legend>
        <div className="-my-2">
          {(['read', 'write'] as const).map((scope) => (
            <RadioOption key={scope} name={`${id}-scope`} value={scope} checked={draft.scope === scope} onChange={() => setDraft({ ...draft, scope })}
              title={SCOPE_LABEL[scope]} description={SCOPE_DESCRIPTION[scope]} />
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
 * 토큰 한 번 보기(DESIGN.md §6 "한 번만 보이는 값"). 서버는 해시만 남기므로 이 창을 닫으면 다시 볼 수 없다.
 * 주 버튼은 `토큰 복사`이고, 복사하기 전에 ×·Escape·바깥 클릭·닫기로 닫으면 한 번 묻는다.
 * 아래의 curl 한 줄에는 실제 토큰이 들어 있어 복사해 바로 200을 확인할 수 있다. 그것을 복사해도 토큰을 복사한 것으로 친다.
 */
export function CreatedTokenDialog({ created, onClose }: { created: CreatedApiToken; onClose: () => void }) {
  const { token, secret } = created;
  const expiry = tokenExpiry(token);
  const key = useUncopiedKeyGuard(true, '토큰');
  const close = key.guard(onClose);
  return (
    <UserDialog title={`${token.name} 토큰`} onClose={onClose} onDismiss={close}
      footer={<><Button type="button" variant="secondary" onClick={close}>닫기</Button><SecretCopyButton value={secret} label="토큰 복사" onCopied={key.markCopied} /></>}
      description="지금 복사하세요. 이 창을 닫으면 다시 볼 수 없습니다.">
      <SecretBox value={secret} label="토큰" toastMessage="토큰을 복사했습니다" onCopied={key.markCopied} copyable={false} />
      <div className="space-y-label">
        <p className="type-label text-text">바로 써 보기</p>
        <SecretBox value={curlLine(secret, serversUrl(window.location.origin, env.apiBaseUrl, env.isDemoMode))} label="curl 명령" toastMessage="명령을 복사했습니다" onCopied={key.markCopied} />
      </div>
      <p className="type-body text-text-muted">
        {SCOPE_LABEL[token.scope]} 범위, {expiry.state === 'never' ? '만료 없음' : `${expiry.label} 만료`}. 잃어버리면 폐기하고 새로 추가하세요.
      </p>
      {key.confirm}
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
    const invalid = nameError(next);
    if (invalid) { setError(invalid); document.getElementById(`${id}-name`)?.focus(); return; }
    if (next === token.name) { close(); return; }
    setBusy(true);
    try {
      await api.renameApiToken(token.id, next);
      leave.release();
      toast.success(`이름을 바꿨습니다: ${next}`);
      onDone();
    } catch (cause) {
      // 그 사이 다른 곳에서 폐기됐다. 창에 남아 다시 눌러도 같은 오류뿐이라 닫고 목록을 새로 받는다.
      if (cause instanceof ApiError && cause.code === 'NOT_FOUND') {
        leave.release();
        toast.error(`${token.name} 토큰은 이미 폐기되어 이름을 바꿀 수 없습니다`);
        onDone();
      } else {
        toast.error(getErrorMessage(cause));
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <UserDialog title={`${token.name} 토큰 이름 바꾸기`} onClose={close} onDismiss={() => leave.dismiss(close)} busy={busy} onSubmit={() => void save()}
      footer={<><Button type="button" variant="secondary" onClick={close}>취소</Button><Button type="submit" loading={busy}>저장</Button></>}>
      {leave.dialog}
      <Field label="이름" htmlFor={`${id}-name`} required error={error} hint="토큰 값은 그대로이고, 이후 감사 로그에 새 이름이 남습니다.">
        <Input id={`${id}-name`} name="token-name" data-autofocus autoComplete="off" spellCheck={false} value={name} invalid={Boolean(error)}
          onChange={(event) => { setName(event.target.value); setError(undefined); }} />
      </Field>
    </UserDialog>
  );
}
