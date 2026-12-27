import { useId, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { Button, Input, Select } from '../../components/common';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { api, type Server, type VersionRow } from '../../services/api';
import { ApiError, getErrorMessage } from '../../utils/errors';
import { Field } from '../alerts/components/FormLayout';
import { UserDialog } from '../users/UserDialogs';

const MAX = 200;
/** 서버 선택지 가운데 `등록하지 않은 곳`. 서버 ID와 겹치지 않는다. */
const OTHER = ':other';

type Draft = { name: string; version: string; server: string; place: string };
type Errors = Partial<Record<keyof Draft, string>>;

function validate(draft: Draft): Errors {
  const text = (value: string, empty: string) => !value.trim() ? empty : value.trim().length > MAX ? `${MAX}자 이하로 입력하세요` : undefined;
  return {
    name: text(draft.name, '이름을 입력하세요'),
    version: text(draft.version, '버전을 입력하세요'),
    server: draft.server ? undefined : '쓰는 곳을 선택하세요',
    place: draft.server === OTHER ? text(draft.place, '쓰는 곳의 이름을 입력하세요') : undefined,
  };
}

/** 자동으로 수집할 수 없는 버전을 직접 입력하거나 고친다. `serverId`는 처음에 고른 서버다(목록에서 거른 서버). */
export function VersionDialog({ entry, serverId = '', servers, onClose, onSaved }: {
  entry?: VersionRow; serverId?: string; servers: Server[]; onClose: () => void; onSaved: () => void;
}) {
  const id = useId();
  const [initial] = useState<Draft>(() => {
    const place = entry?.places[0];
    const server = place ? place.serverId ?? OTHER : serverId || (servers.length === 0 ? OTHER : '');
    return { name: entry?.name ?? '', version: entry?.version ?? '', server, place: place && !place.serverId ? place.name : '' };
  });
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const leave = useLeaveGuard((Object.keys(initial) as (keyof Draft)[]).some((key) => draft[key] !== initial[key]));
  const close = () => { leave.release(); onClose(); };
  const change = (key: keyof Draft) => (event: { target: { value: string } }) => {
    setDraft({ ...draft, [key]: event.target.value });
    setErrors({ ...errors, [key]: undefined });
  };

  const save = async () => {
    const invalid = validate(draft);
    const first = (['name', 'version', 'server', 'place'] as const).find((key) => invalid[key]);
    if (first) { setErrors(invalid); document.getElementById(`${id}-${first}`)?.focus(); return; }
    const data = { name: draft.name.trim(), version: draft.version.trim(), ...(draft.server === OTHER ? { place: draft.place.trim() } : { serverId: draft.server }) };
    setBusy(true);
    try {
      await (entry?.id ? api.updateVersion(entry.id, data) : api.createVersion(data));
      leave.release();
      toast.success(entry ? '버전을 수정했습니다' : `${data.name} ${data.version} 항목을 추가했습니다`);
      onSaved();
    } catch (cause) {
      toast.error(getErrorMessage(cause));
      // 그 사이 다른 곳에서 지워졌다. 창에 남아 다시 눌러도 같은 오류뿐이라 닫고 목록을 새로 받는다.
      if (cause instanceof ApiError && cause.code === 'NOT_FOUND') { leave.release(); onSaved(); }
    } finally {
      setBusy(false);
    }
  };

  return (
    <UserDialog title={entry ? '버전 수정' : '버전 직접 입력'} onClose={close} onDismiss={() => leave.dismiss(close)} busy={busy} onSubmit={() => void save()}
      footer={<><Button type="button" variant="secondary" onClick={close}>취소</Button><Button type="submit" loading={busy}>{entry ? '저장' : <><Plus />추가</>}</Button></>}>
      {leave.dialog}
      <Field label="이름" htmlFor={`${id}-name`} required error={errors.name}>
        <Input id={`${id}-name`} data-autofocus autoComplete="off" spellCheck={false} value={draft.name} invalid={Boolean(errors.name)} placeholder="예: Redis" onChange={change('name')} />
      </Field>
      <Field label="버전" htmlFor={`${id}-version`} required error={errors.version}>
        <Input id={`${id}-version`} autoComplete="off" spellCheck={false} value={draft.version} invalid={Boolean(errors.version)} placeholder="예: 8.8" onChange={change('version')} />
      </Field>
      <Field label="쓰는 곳" htmlFor={`${id}-server`} required error={errors.server}>
        <Select id={`${id}-server`} value={draft.server} onChange={change('server')}>
          <option value="" disabled>서버 선택</option>
          {servers.map((server) => <option key={server.id} value={server.id}>{server.name}</option>)}
          <option value={OTHER}>등록하지 않은 곳</option>
        </Select>
      </Field>
      {draft.server === OTHER && (
        <Field label="쓰는 곳의 이름" htmlFor={`${id}-place`} required error={errors.place}>
          <Input id={`${id}-place`} autoComplete="off" value={draft.place} invalid={Boolean(errors.place)} placeholder="예: 외부 캐시" onChange={change('place')} />
        </Field>
      )}
    </UserDialog>
  );
}
