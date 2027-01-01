import { useEffect, useId, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, ButtonLink, COPY_ACTION_MAIN, CopyButton, Input, LoadErrorBanner, OptionText, Select } from '../../components/common';
import { Skeleton } from '../../components/skeleton';
import { copyOrWarn } from '../../hooks/useClipboardCopy';
import { useUncopiedKeyGuard } from '../../hooks/useUncopiedKeyGuard';
import { api, type Database, type DatabaseKind, type DatabaseStatus, type FoundDatabase } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { Field, FormStep } from '../alerts/components/FormLayout';
import { connectAction } from '../connections/connectCopy';
import { connectDatabaseCommand } from '../infrastructure/collectorCommands';
import { useConnectionAddress } from '../services/useConnectionAddress';
import { useSetupStatus } from '../services/useSetupStatus';
import { serverPath } from '../servers/serverPaths';
import type { ServerRow } from '../servers/serverStatus';
import { SetupDialog } from '../telemetry/components/SetupDialog';
import { DatabaseCommandSteps } from './DatabaseCommand';
import { ADD_DATABASE, CONNECTABLE, KIND_NAME, addressError, connectable, kindText } from './databaseValues';

/** 서버 하나의 DB 수(handlers/databases.go maxServerDatabases). */
const MOST = 20;

/**
 * `DB 추가`와 `연결 명령 보기`(`existing`). 등록하면 같은 창에서 명령과 수신 확인이 이어진다. 명령에는 비밀값이 없고
 * 닫아도 DB 탭에서 다시 볼 수 있으므로 닫을 때 묻지 않는다.
 */
export function DatabaseAddDialog({ row, existing, onClose, onCreated, onOpen }: {
  row: ServerRow; existing?: Database; onClose: () => void; onCreated: (db: Database) => void;
  /** 첫 값이 온 뒤 그 DB를 연다. */
  onOpen: () => void;
}) {
  const { server } = row;
  const [db, setDb] = useState<Database | undefined>(existing);
  const [busy, setBusy] = useState(false);
  const keyGuard = useUncopiedKeyGuard(false);
  const address = useConnectionAddress();
  const { data: status, error } = useSetupStatus<DatabaseStatus>(db ? `/databases/${db.id}` : null);
  // 추가를 누른 버튼은 명령으로 바뀌며 사라진다. 다음에 할 일(복사)로 포커스를 옮긴다.
  const created = db !== existing;
  useEffect(() => { if (created) document.querySelector<HTMLElement>('dialog[open] [data-autofocus]')?.focus(); }, [created]);
  const create = async (input: { kind: DatabaseKind; address?: string }) => {
    setBusy(true);
    try {
      const added = await api.createDatabase({ serverId: server.id, ...input });
      setDb(added);
      onCreated(added);
    } catch (cause) {
      toast.error(`DB를 추가하지 못했습니다. ${getErrorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  };
  const close = <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>닫기</Button>;
  const footer = 'flex justify-end gap-2 border-t border-border px-6 py-4';
  const blocked = !row.targets.infrastructure ? <p className="type-body text-text">DB의 값은 서버의 인프라를 수집하는 OpenTelemetry Collector가 함께 보냅니다. 먼저 {server.name}의 인프라를 연결하세요.</p>
    : row.targets.databases.length >= MOST ? <p className="type-body text-text">서버 하나에 DB를 {MOST}개까지 추가할 수 있습니다.</p> : null;
  return (
    <SetupDialog title={existing ? `${existing.name} 연결 명령` : ADD_DATABASE} keyGuard={keyGuard} busy={busy} onClose={onClose}>
      {db ? <>
        <div className="modal-body space-y-group p-6">
          {!existing && <FormStep n={1} title="연결할 DB"><p className="type-label text-text">{db.name}{db.address && <span className="ml-2 type-caption text-text-muted">{db.address}</span>}</p></FormStep>}
          <DatabaseCommandSteps db={db} serverName={server.name} status={status} error={error} address={address} first={existing ? 1 : 2} />
        </div>
        <div className={footer}>
          {close}
          {status?.status === 'collecting' && !existing ? <Button type="button" onClick={onOpen}>DB 보기</Button>
            : <CopyButton title="연결 명령 복사" className={COPY_ACTION_MAIN} autoFocus disabled={!address.valid} disabledReason="연결 주소를 먼저 입력하세요"
                onCopy={() => copyOrWarn(connectDatabaseCommand(address.baseUrl, db))}>연결 명령 복사</CopyButton>}
        </div>
      </> : blocked ? <>
        <div className="modal-body p-6">{blocked}</div>
        <div className={footer}>{close}{!row.targets.infrastructure && <ButtonLink to={serverPath(server.id, 'infrastructure')}>{connectAction('infrastructure')}</ButtonLink>}</div>
      </> : <ChooseDatabase serverId={server.id} busy={busy} onSubmit={(input) => void create(input)} footer={footer} close={close} />}
    </SetupDialog>
  );
}

/** 고르는 것: 찾은 DB의 번호, 이 서버에서 찾지 못한 DB(`here`), 다른 서버나 클라우드의 DB(`away`). */
type Choice = number | 'here' | 'away';

function ChooseDatabase({ serverId, busy, onSubmit, footer, close }: {
  serverId: string; busy: boolean; onSubmit: (input: { kind: DatabaseKind; address?: string }) => void; footer: string; close: React.ReactNode;
}) {
  const id = useId();
  const [found, setFound] = useState<FoundDatabase[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [kind, setKind] = useState<DatabaseKind>(CONNECTABLE[0]);
  const [host, setHost] = useState('');
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let active = true;
    api.getFoundDatabases(serverId).then((list) => { if (active) setFound(connectable(list ?? [])); }).catch(() => { if (active) { setFound([]); setFailed(true); } });
    return () => { active = false; };
  }, [serverId]);
  if (!found) return <div className="p-6"><Skeleton className="h-40 rounded-control" label="이 서버의 DB를 찾는 중…" /></div>;

  const picked = choice ?? (found.length > 0 ? 0 : 'here');
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (typeof picked === 'number') return onSubmit({ kind: found[picked].kind });
    if (picked === 'here') return onSubmit({ kind });
    const invalid = addressError(host);
    setProblem(invalid);
    if (invalid) document.getElementById(`${id}-host`)?.focus();
    else onSubmit({ kind, address: host.trim() });
  };
  const option = (value: Choice, title: string, note?: string) => (
    <label key={value} className="-mx-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-hover-fill active:bg-press-fill sm:min-h-9">
      <input type="radio" name={`${id}-db`} checked={picked === value} onChange={() => setChoice(value)} className="size-4 shrink-0 cursor-pointer accent-accent" />
      <OptionText title={<>{title}{note && <span className="ml-2 type-caption text-text-muted">{note}</span>}</>} />
    </label>
  );
  const fields = <div className="grid gap-heading py-2 ps-7 sm:grid-cols-2">
    <Field label="종류" htmlFor={`${id}-kind`}>
      <Select id={`${id}-kind`} value={kind} onChange={(event) => setKind(event.target.value as DatabaseKind)}>
        {CONNECTABLE.map((item) => <option key={item} value={item}>{KIND_NAME[item]}</option>)}
      </Select>
    </Field>
    {picked === 'away' && <Field label="주소" htmlFor={`${id}-host`} required error={problem}>
      <Input id={`${id}-host`} value={host} spellCheck={false} autoCapitalize="none" placeholder="10.0.0.5:5432" onChange={(event) => { setHost(event.target.value); setProblem(undefined); }} />
    </Field>}
  </div>;
  return (
    <form onSubmit={submit} noValidate>
      <div className="modal-body p-6">
        <FormStep n={1} title="연결할 DB" subtitle="Linux 서버에서 연결할 수 있습니다.">
          {failed && <LoadErrorBanner inline title="이 서버의 DB를 찾지 못했습니다" message="아래에서 직접 선택하세요." />}
          <fieldset>
            <legend className="sr-only">연결할 DB</legend>
            {found.map((item, index) => option(index, kindText(item), '이 서버에서 찾음'))}
            {option('here', found.length > 0 ? '이 서버에 설치한 다른 DB' : '이 서버에 설치한 DB')}
            {picked === 'here' && fields}
            {option('away', '다른 서버나 클라우드의 DB')}
            {picked === 'away' && fields}
          </fieldset>
        </FormStep>
      </div>
      <div className={footer}>{close}<Button type="submit" loading={busy}>추가</Button></div>
    </form>
  );
}
