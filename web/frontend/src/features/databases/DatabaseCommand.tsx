import { useState } from 'react';
import { ConfirmDialog, SecretBox, SegmentedControl, StatusLight } from '../../components/common';
import { toast } from 'react-hot-toast';
import { api, type Database, type DatabaseStatus } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';
import { connectDatabaseCommand, removeDatabaseCommand } from '../infrastructure/collectorCommands';
import { FormStep } from '../alerts/components/FormLayout';
import { ConnectionAddressField } from '../services/components/ConnectionAddressField';
import { useWaitedLong } from '../services/useWaitedLong';
import { useConnectionAddress } from '../services/useConnectionAddress';
import { OS_OPTIONS, type LogOs } from '../telemetry/serverLogs';
import { KIND_NAME, attentionText, containerName, osOf } from './databaseValues';

type Address = ReturnType<typeof useConnectionAddress>;
/** 연결 주소를 정해 두지 않았거나 확인할 수 없을 때만 묻는다. 정해 두었으면 명령에 이미 들어 있다. */
const AddressField = ({ address }: { address: Address }) => address.saved && address.valid ? null
  : <ConnectionAddressField address={address} hint="DB의 값을 보내는 서버에서 접속할 수 있는 EveryUp 주소를 입력하세요." />;

/** 서버의 프로그램 목록을 받지 못했을 때만 묻는다. 알면 명령이 이미 그 운영체제의 것이다. */
const OsField = ({ db, os, onOs }: { db: Database; os: LogOs; onOs: (os: LogOs) => void }) => db.os || db.container ? null
  : <SegmentedControl options={OS_OPTIONS} value={os} onChange={onOs} ariaLabel="서버의 운영체제" />;
const runOnce = (serverName: string, os: LogOs) => os === 'windows' ? `${serverName}에서 Windows PowerShell을 관리자 권한으로 열고 아래 명령을 한 번 실행하세요.` : `${serverName}에서 아래 명령을 한 번 실행하세요.`;
/** 명령이 DB에 관리자로 접속해 계정을 스스로 만들고 지우는 DB. 나머지는 실행할 글을 보여 준다(collector_install.sh, .ps1). */
const managesAccount = ({ kind, address, container }: Database, os: LogOs) => !!container
  || !address && (kind === 'redis' || (os === 'windows' ? kind === 'sqlserver' : ['postgresql', 'mysql', 'mariadb'].includes(kind)));

/** 연결 명령과 수신 확인. DB를 추가한 창과 `연결 명령 보기`가 같은 두 단계를 보인다. */
export function DatabaseCommandSteps({ db, os, onOs, serverName, status, error, address, first = 1 }: {
  db: Database; os: LogOs; onOs: (os: LogOs) => void; serverName: string; status: DatabaseStatus | null; error: string; address: Address; first?: number;
}) {
  const late = useWaitedLong();
  const unreachable = status?.status !== 'collecting' && status?.attention.find(({ problem }) => problem);
  return <>
    <FormStep n={first} title="연결 명령">
      <AddressField address={address} />
      <OsField db={db} os={os} onOs={onOs} />
      <p className="type-body text-text-muted">
        {runOnce(serverName, os)} 상태만 읽는 계정을 만들고 연결을 확인합니다. DB를 다시 시작하지 않고, 비밀번호는 EveryUp으로 보내지 않습니다.
        {db.container && ` Docker Collector가 ${containerName(db.container)} 컨테이너의 네트워크에 연결되므로 포트를 열지 않아도 됩니다.`}
        {' '}{managesAccount(db, os) ? '10~20초 걸립니다.' : '실행하면 계정을 만드는 방법을 보여 주고 기다립니다.'}
      </p>
      {address.valid && <SecretBox copyable={false} value={connectDatabaseCommand(address.baseUrl, { ...db, os })} label="연결 명령" toastMessage="연결 명령을 복사했습니다" />}
    </FormStep>
    <FormStep n={first + 1} title="수신 확인">
      <div role="status" className="space-y-label">
        {status?.status === 'collecting' ? <StatusLight tone="healthy" label="수집 중" />
          : <StatusLight tone="idle" label={status?.status === 'stopped' ? '값을 기다리는 중' : '첫 값을 기다리는 중'} />}
        {unreachable && <p className="type-body text-text">{attentionText(unreachable)}</p>}
        {error && <p className="type-body text-text-muted">수신 상태를 확인하지 못했습니다. 5초마다 다시 확인합니다.</p>}
        {late && status?.status !== 'collecting' && <div className="space-y-intra type-body text-text">
          <p>2분이 지나도 값이 오지 않으면 아래 내용을 확인하세요.</p>
          <ol className="list-decimal space-y-intra pl-5">
            <li>연결 명령이 끝나고 Done.이 표시됐나요?</li>
            {db.container ? <li>{containerName(db.container)} 컨테이너와 Docker Collector가 실행 중인가요?</li> : <>
              <li>{serverName}에서 {KIND_NAME[db.kind]}에 접속할 수 있나요?</li>
              <li>{serverName}의 인프라가 수집 중인가요?</li>
            </>}
          </ol>
        </div>}
      </div>
    </FormStep>
  </>;
}

/** 연결 해제. 서버의 명령을 먼저 실행해야 한다: 화면에서만 지우면 수집기가 계속 보내고 만든 계정도 DB에 남는다. 컨테이너의 DB는 Docker Collector가 스스로 멈추고 계정만 남는다. */
export function DatabaseDisconnectDialog({ db, serverName, onClose, onDeleted }: { db: DatabaseStatus; serverName: string; onClose: () => void; onDeleted: () => void }) {
  const address = useConnectionAddress();
  const [processing, setProcessing] = useState(false);
  const [chosen, setOs] = useState<LogOs>('linux');
  const os = osOf(db, chosen);
  const remove = async () => {
    setProcessing(true);
    try {
      await api.deleteDatabase(db.id);
      toast.success(`${db.name} 연결을 해제했습니다`);
      onDeleted();
    } catch (error) {
      toast.error(`연결을 해제하지 못했습니다. ${getErrorMessage(error)}`);
      setProcessing(false);
    }
  };
  return (
    <ConfirmDialog isOpen onClose={onClose} onConfirm={() => void remove()} isProcessing={processing} title={`${db.name} 연결을 해제할까요?`} confirmLabel="연결 해제"
      message={<div className="space-y-heading">
        <div className="space-y-label">
          <p>먼저 {runOnce(serverName, os)} {db.container ? '연결할 때 만든 계정을 지웁니다. 실행하지 않으면 수집은 멈추지만 계정이 DB에 남습니다.' : managesAccount(db, os) ? '수집을 멈추고, 연결할 때 만든 계정을 지웁니다.' : '수집을 멈추고, 만든 계정을 지우는 방법을 보여 줍니다.'}</p>
          <AddressField address={address} />
          <OsField db={db} os={os} onOs={setOs} />
          {address.valid && <SecretBox value={removeDatabaseCommand(address.baseUrl, { ...db, os })} label="해제 명령" toastMessage="해제 명령을 복사했습니다" />}
        </div>
        <p>그다음 연결 해제를 누르면 저장된 기록과 이 DB만 대상으로 하는 알림 규칙도 삭제됩니다. 되돌릴 수 없습니다.</p>
      </div>} />
  );
}
