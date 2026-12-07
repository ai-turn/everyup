import { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { Button, LoadErrorBanner, OptionText } from '../../../components/common';
import { FormSidePanel } from '../../../components/common/FormSidePanel';
import { api, type AgentCollectionCapability, type AgentProfileKind, type Server } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { ApplyScope } from '../../connections/ApplyScope';
import { APPLY_SCOPE, DOCKER_INSTALL } from '../../connections/connectCopy';
import { DockerInstallBody, DockerProfileFields, SetupProgress } from '../../services/components/AddServiceModal';
import { useDockerInstall } from '../../services/useDockerInstall';
import { serverPath } from '../serverPaths';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { useServerForm } from '../useServerForm';
import { ServerFields } from './ServerFields';
import { CircleCheck, Plus } from 'lucide-react';

export type Connection = 'later' | 'docker';

// 연결 방식(ADR 0012). Docker를 쓰는 호스트는 Docker Collector 하나로 컨테이너·로그·인프라·API 요청을 한 번에 연결한다.
// 그 밖의 기능(업타임 모니터, 직접 OpenTelemetry, OpenTelemetry Collector 인프라)은 서버 화면의 각 탭에서 연결한다.
const CONNECTIONS: { value: Connection; title: string; description: string }[] = [
  // 목록의 연결 방식 필터와 같은 이름(`직접 연결`)을 쓴다. 지금은 서버만 만들고 연결은 각 탭에서 한다.
  { value: 'later', title: '직접 연결', description: '서버를 먼저 만들고, 업타임 모니터·앱의 OpenTelemetry·인프라는 서버 화면의 각 탭에서 하나씩 연결합니다.' },
  { value: 'docker', title: DOCKER_INSTALL, description: 'Docker를 쓰는 호스트입니다. 컨테이너 상태·로그·인프라·API 요청을 한 번에 수집합니다.' },
];

/**
 * 서버 추가(밀기 패널, DESIGN.md §7). 이름·설명·연결 방식 → Docker Collector면 패널 안의 설치 단계(설치 명령, 자동 연결 확인)
 * → 끝(서버 보기). 서버를 만드는 순간 목록에 대기 상태로 나타나고, 연결되면 목록이 다시 불러와 바뀐다. 목록은 옆에서 계속 보인다.
 */
export function ServerAddPanel(props: ServerAddProps) {
  // 열 때마다 빈 폼에서 시작한다(새 key). 닫는 동안(폭이 줄어드는 220ms)과 닫힌 뒤에는 그대로 둔다.
  const [generation, setGeneration] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setGeneration((value) => value + 1);
  }
  return <ServerAddFlow key={generation} {...props} />;
}

interface ServerAddProps {
  open: boolean;
  initialConnection: Connection;
  onClose: () => void;
  /** 서버를 만들었다(목록을 다시 불러오고 새 행을 보인다). */
  onCreated: (serverId: string) => void;
  /** 새 서버의 Docker Collector 연결을 확인했다(목록을 다시 불러온다). */
  onConnected: () => void;
}

type Step = 'form' | 'install' | 'collector-failed' | 'done';

function ServerAddFlow({ open, initialConnection, onClose, onCreated, onConnected }: ServerAddProps) {
  const navigate = useNavigate();
  const formId = useId();
  const form = useServerForm({ name: '', description: '' });
  const [connection, setConnection] = useState<Connection>(initialConnection);
  const [profileKind, setProfileKind] = useState<AgentProfileKind>('all-in-one');
  const [customCapabilities, setCustomCapabilities] = useState<AgentCollectionCapability[]>(['uptime']);
  const [step, setStep] = useState<Step>('form');
  const [server, setServer] = useState<Server | null>(null);
  const [collectorError, setCollectorError] = useState('');
  const [retrying, setRetrying] = useState(false);
  const install = useDockerInstall({ onConnected, active: open });
  const dirty = step === 'form' && Boolean(form.draft.name.trim() || form.draft.description.trim());
  // 목록의 검색어·필터는 패널이 열린 채 주소(쿼리)를 바꾼다. 같은 경로 안의 이동은 입력을 지우지 않는다.
  const leave = useLeaveGuard(open && dirty, ({ currentLocation, nextLocation }) => currentLocation.pathname === nextLocation.pathname);
  // 닫기·취소는 사용자가 고른 것이라 묻지 않는다. Escape는 실수로 누르기 쉬워 입력이 남았으면 묻는다(leave.dismiss).
  // 닫기는 목록으로 이동(뒤로 가기)이라 가드를 먼저 푼다.
  const close = () => { leave.release(); onClose(); };

  // 서버는 이미 만들었다. Docker Collector를 만들지 못하면 같은 이름으로 다시 제출하지 않게 패널 안에 실패를 두고
  // 고른 수집 범위 그대로 Collector만 다시 만든다. 성공 안내는 API가 둘 다 만든 뒤에만 보인다.
  const createCollector = async (target: Server) => {
    try {
      const agent = await api.createAgent(target.name, { kind: profileKind, capabilities: profileKind === 'custom' ? customCapabilities : [] }, { serverId: target.id });
      install.start(agent.id, agent);
      onCreated(target.id);
      toast.success('서버를 만들었습니다');
      setStep('install');
    } catch (error) {
      setCollectorError(getErrorMessage(error));
      setStep('collector-failed');
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void form.submit(async (input) => {
      const created = await api.createServer(input);
      setServer(created);
      onCreated(created.id);
      if (connection === 'docker') { await createCollector(created); return; }
      toast.success('서버를 만들었습니다');
      setStep('done');
    });
  };

  const retryCollector = async () => {
    if (!server) return;
    setRetrying(true);
    await createCollector(server);
    setRetrying(false);
  };

  // 저장하는 동안 입력과 버튼이 꺼지고 단계가 바뀌면 그 칸이 사라져 포커스가 body로 떨어진다.
  // 끝나면 지금 단계의 본문(폼이면 이름 칸)으로 옮긴다. 키보드 사용자가 결과를 듣고 Escape·Tab을 계속 쓴다.
  const bodyRef = useRef<HTMLDivElement>(null);
  const { nameRef } = form;
  useEffect(() => {
    if (!open || form.saving || retrying || document.activeElement !== document.body) return;
    (step === 'form' ? nameRef.current : bodyRef.current)?.focus();
  }, [open, step, form.saving, retrying, nameRef]);

  const viewServer = () => { if (server) navigate(serverPath(server.id), { state: { focusPanel: true } }); };
  const finished = step === 'done' || (step === 'install' && install.connected);

  const footer = step === 'form' ? (
    <>
      <Button type="button" variant="secondary" onClick={close} disabled={form.saving}>취소</Button>
      <Button type="submit" form={formId} loading={form.saving}
        disabled={connection === 'docker' && profileKind === 'custom' && customCapabilities.length === 0}><Plus />서버 추가</Button>
    </>
  ) : step === 'collector-failed' ? (
    <>
      <Button variant="secondary" onClick={onClose}>닫기</Button>
      <Button onClick={() => void retryCollector()} loading={retrying}>다시 시도</Button>
    </>
  ) : finished ? (
    <>
      <Button variant="secondary" onClick={onClose}>닫기</Button>
      <Button onClick={viewServer}>서버 보기</Button>
    </>
  ) : (
    <>
      <Button variant="secondary" onClick={onClose}>나중에 확인</Button>
      <Button onClick={() => void install.check(true)} loading={install.checking}>연결 확인</Button>
    </>
  );

  return (
    <FormSidePanel mode="push" open={open} title="서버 추가" onClose={close} onDismiss={() => leave.dismiss(close)} footer={footer}>
      {leave.dialog}
      {step === 'form' ? (
        <form id={formId} onSubmit={submit} noValidate>
          <fieldset disabled={form.saving} className="space-y-heading">
            <ServerFields form={form} idPrefix="new-server" autoFocus />
            <fieldset className="space-y-label">
              <legend className="mb-label type-label text-text">연결 방식</legend>
              {CONNECTIONS.map((option) => (
                <label key={option.value} className="-mx-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-surface-hover">
                  <input type="radio" name="server-connection" value={option.value} checked={connection === option.value} onChange={() => setConnection(option.value)}
                    className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent" />
                  <OptionText title={option.title} description={option.description} />
                </label>
              ))}
            </fieldset>
            {connection === 'docker' && (
              <div className="space-y-item">
                <ApplyScope>{APPLY_SCOPE.docker}</ApplyScope>
                <DockerProfileFields profileKind={profileKind} customCapabilities={customCapabilities}
                  onProfileKindChange={setProfileKind} onCustomCapabilitiesChange={setCustomCapabilities} />
              </div>
            )}
          </fieldset>
        </form>
      ) : step === 'install' ? (
        <div ref={bodyRef} tabIndex={-1} className="space-y-item outline-none">
          <SetupProgress step="install" connected={install.connected} diagnosed={install.diagnosed} />
          <p className="type-body text-text">서버 <span className="font-medium">{server?.name}</span>에 Docker Collector를 설치합니다. 목록의 이 서버는 연결되면 상태가 바뀝니다.</p>
          <DockerInstallBody install={install} />
        </div>
      ) : step === 'collector-failed' ? (
        <div ref={bodyRef} tabIndex={-1} className="outline-none">
          <LoadErrorBanner title="Docker Collector를 만들지 못했습니다"
            message={<><span className="font-medium">{server?.name}</span> 서버는 추가했습니다. {collectorError} 닫으면 서버 화면의 개요에서 설치할 수 있습니다.</>} />
        </div>
      ) : (
        <div ref={bodyRef} tabIndex={-1} role="status" className="outline-none flex items-start gap-3 rounded-md bg-surface-hover p-4">
          <CircleCheck className="icon-lead text-ok-text" />
          <div className="space-y-label">
            <p className="type-body text-text"><span className="font-medium">{server?.name}</span> 서버를 추가했습니다</p>
            <p className="type-body text-text-muted">업타임 모니터, 앱의 OpenTelemetry, 인프라는 서버 화면의 각 탭에서 연결합니다.</p>
          </div>
        </div>
      )}
    </FormSidePanel>
  );
}
