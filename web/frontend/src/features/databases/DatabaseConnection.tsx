import { useId, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Pencil, SquareTerminal, Unplug } from 'lucide-react';
import { Button, DetailMeta, Input } from '../../components/common';
import { useIsAdmin } from '../../contexts/AuthContext';
import { api, type DatabaseStatus } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { formatDateTime } from '../../utils/incidentFormat';
import { containerName } from './databaseValues';

/** DB의 연결 정보(접힘). 이름 변경은 그 자리에서, 연결 해제는 실행할 명령을 보이는 창에서 한다. 읽기 전용 계정에는 조작이 없다. */
export function DatabaseConnection({ db, serverName, names, onRenamed, onShowCommand, onDisconnect }: {
  db: DatabaseStatus; serverName: string; /** 같은 서버의 다른 DB 이름. 겹칠 수 없다. */ names: string[];
  onRenamed: () => Promise<void> | void; onShowCommand: () => void; onDisconnect: () => void;
}) {
  const admin = useIsAdmin();
  // 한 번 닫은 뒤(false)에는 다시 나타난 `변경`이 포커스를 받는다.
  const [editing, setEditing] = useState<boolean>();
  return (
    <DetailMeta collapsed collapseLabel="연결 정보" fields={[
      { label: '이름', value: editing ? <RenameField db={db} names={names} onRenamed={onRenamed} onClose={() => setEditing(false)} />
        : <>{db.name}{admin && <Button variant="ghost" autoFocus={editing === false} className="shrink-0" onClick={() => setEditing(true)}><Pencil />변경</Button>}</> },
      { label: '주소', value: db.container ? `${containerName(db.container)} 컨테이너` : db.address || '이 서버' },
      { label: '값을 보내는 서버', value: serverName },
      { label: '마지막 수신', value: db.lastSeenAt ? formatDateTime(db.lastSeenAt) : '아직 없음' },
      ...(admin ? [{ label: '연결', value: <span className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={onShowCommand}><SquareTerminal />연결 명령 보기</Button>
        <Button variant="destructive" size="sm" onClick={onDisconnect}><Unplug />연결 해제</Button>
      </span> }] : []),
    ]} />
  );
}

function RenameField({ db, names, onRenamed, onClose }: { db: DatabaseStatus; names: string[]; onRenamed: () => Promise<void> | void; onClose: () => void }) {
  const id = useId();
  const [name, setName] = useState(db.name);
  const [saving, setSaving] = useState(false);
  const next = name.trim();
  const taken = names.some((other) => other.toLowerCase() === next.toLowerCase());
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await api.renameDatabase(db.id, next);
      await onRenamed();
      toast.success('DB 이름을 변경했습니다');
      onClose();
    } catch (error) {
      toast.error(`이름을 변경하지 못했습니다. ${getErrorMessage(error)}`);
      setSaving(false);
    }
  };
  return (
    <form data-editing onSubmit={(event) => void save(event)} className="flex max-w-md flex-col gap-label">
      <Input aria-label="DB 이름" autoFocus maxLength={200} value={name} onChange={(event) => setName(event.target.value)} aria-invalid={taken || undefined} aria-describedby={taken ? `${id}-error` : undefined} />
      {taken && <p id={`${id}-error`} role="alert" className="type-body text-crit-text">이 서버에 같은 이름의 DB가 있습니다.</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={saving} disabled={!next || next === db.name || taken}>저장</Button>
        <Button size="sm" variant="quiet" onClick={onClose} disabled={saving}>취소</Button>
      </div>
    </form>
  );
}
