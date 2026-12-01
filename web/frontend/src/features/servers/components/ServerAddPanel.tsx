import { useContext, useEffect, useId, useState } from 'react';
import { toast } from 'react-hot-toast';
import { UNSAFE_NavigationContext, useNavigate, type Navigator } from 'react-router-dom';
import { Button, ConfirmDialog, OptionText } from '../../../components/common';
import { FormSidePanel } from '../../../components/common/FormSidePanel';
import { api, type AgentCollectionCapability, type AgentProfileKind, type Server } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { ApplyScope } from '../../connections/ApplyScope';
import { APPLY_SCOPE, DOCKER_INSTALL } from '../../connections/connectCopy';
import { DockerInstallBody, DockerProfileFields, SetupProgress } from '../../services/components/AddServiceModal';
import { useDockerInstall } from '../../services/useDockerInstall';
import { isServersListPath, serverPath } from '../serverPaths';
import { useServerForm } from '../useServerForm';
import { ServerFields } from './ServerFields';
import { CircleCheck, Plus } from 'lucide-react';

export type Connection = 'later' | 'docker';

// 연결 방식(ADR 0012). Docker를 쓰는 호스트는 Docker Collector 하나로 컨테이너·로그·인프라·API 요청을 한 번에 연결한다.
// 그 밖의 기능(업타임 모니터, 직접 OpenTelemetry, OpenTelemetry Collector 인프라)은 서버 화면의 각 탭에서 연결한다.
const CONNECTIONS: { value: Connection; title: string; description: string }[] = [
  { value: 'later', title: '나중에 연결', description: '업타임 모니터, 앱의 OpenTelemetry, 인프라는 서버 화면의 각 탭에서 연결합니다.' },
  { value: 'docker', title: DOCKER_INSTALL, description: 'Docker를 쓰는 호스트입니다. 컨테이너 상태·로그·인프라·API 요청을 한 번에 수집합니다.' },
];

/**
 * 입력이 남은 패널을 두고 서버 화면 밖으로 가려 하면 확인한다. BrowserRouter라 useBlocker(데이터 라우터 전용)를 쓸 수 없어,
 * 링크와 navigate가 모두 지나가는 navigator의 push·replace를 열려 있는 동안만 감싼다. 새로 고침·탭 닫기는 beforeunload다.
 * ponytail: 브라우저 뒤로 가기(popstate)는 막지 못한다. 막아야 하면 createBrowserRouter로 옮기고 useBlocker를 쓴다.
 */
function LeaveGuard({ active }: { active: boolean }) {
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const [pending, setPending] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (!active) return;
    const original: Pick<Navigator, 'push' | 'replace'> = { push: navigator.push, replace: navigator.replace };
    // 열려 있는 동안만 감싸고 닫으면 되돌린다. navigator 객체 자체는 바뀌지 않아 이 context를 읽는 쪽이 다시 그려질 일이 없다.
    const swap = (methods: Pick<Navigator, 'push' | 'replace'>) => Object.assign(navigator, methods);
    const guard = (go: Navigator['push']): Navigator['push'] => (to, ...rest) => {
      const pathname = typeof to === 'string' ? new URL(to, window.location.href).pathname : to.pathname ?? window.location.pathname;
      if (isServersListPath(pathname)) go(to, ...rest);
      else setPending(() => () => go(to, ...rest));
    };
    swap({ push: guard(original.push), replace: guard(original.replace) });
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      swap(original);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [active, navigator]);

  return (
    <ConfirmDialog isOpen={pending !== null} onClose={() => setPending(null)}
      onConfirm={() => { const go = pending; setPending(null); go?.(); }}
      title="입력한 내용을 버릴까요?" message="서버를 아직 추가하지 않았습니다. 이 화면을 떠나면 입력한 이름과 설명이 사라집니다."
      confirmLabel="버리고 이동" cancelLabel="계속 입력" />
  );
}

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

type Step = 'form' | 'install' | 'done';

function ServerAddFlow({ open, initialConnection, onClose, onCreated, onConnected }: ServerAddProps) {
  const navigate = useNavigate();
  const formId = useId();
  const form = useServerForm({ name: '', description: '' });
  const [connection, setConnection] = useState<Connection>(initialConnection);
  const [profileKind, setProfileKind] = useState<AgentProfileKind>('all-in-one');
  const [customCapabilities, setCustomCapabilities] = useState<AgentCollectionCapability[]>(['uptime']);
  const [step, setStep] = useState<Step>('form');
  const [server, setServer] = useState<Server | null>(null);
  const install = useDockerInstall({ onConnected, active: open });
  const dirty = step === 'form' && Boolean(form.draft.name.trim() || form.draft.description.trim());

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void form.submit(async (input) => {
      const created = await api.createServer(input);
      setServer(created);
      onCreated(created.id);
      toast.success('서버를 만들었습니다');
      if (connection !== 'docker') { setStep('done'); return; }
      // 서버는 이미 만들었다. Docker Collector를 만들지 못하면 같은 이름으로 다시 제출하지 않게 끝 단계로 가고 서버 화면에서 설치하게 한다.
      try {
        const agent = await api.createAgent(created.name, { kind: profileKind, capabilities: profileKind === 'custom' ? customCapabilities : [] }, { serverId: created.id });
        install.start(agent.id, agent);
        onCreated(created.id);
        setStep('install');
      } catch (error) {
        toast.error(getErrorMessage(error));
        setStep('done');
      }
    });
  };

  const viewServer = () => { if (server) navigate(serverPath(server.id), { state: { focusPanel: true } }); };
  const finished = step === 'done' || (step === 'install' && install.connected);

  const footer = step === 'form' ? (
    <>
      <Button type="button" variant="secondary" onClick={onClose} disabled={form.saving}>취소</Button>
      <Button type="submit" form={formId} loading={form.saving}
        disabled={connection === 'docker' && profileKind === 'custom' && customCapabilities.length === 0}><Plus />서버 추가</Button>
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
    <FormSidePanel mode="push" open={open} title="서버 추가" onClose={onClose} footer={footer}>
      <LeaveGuard active={open && dirty} />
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
        <div className="space-y-item">
          <SetupProgress step="install" connected={install.connected} diagnosed={install.diagnosed} />
          <p className="type-body text-text">서버 <span className="font-medium">{server?.name}</span>에 Docker Collector를 설치합니다. 목록의 이 서버는 연결되면 상태가 바뀝니다.</p>
          <DockerInstallBody install={install} />
        </div>
      ) : (
        <div role="status" className="flex items-start gap-3 rounded-md bg-surface-hover p-4">
          <CircleCheck className="icon-lead text-ok-text" />
          <div className="space-y-label">
            <p className="type-body text-text"><span className="font-medium">{server?.name}</span> 서버를 추가했습니다</p>
            <p className="type-body text-text-muted">
              {connection === 'docker'
                ? 'Docker Collector는 서버 화면의 개요에서 설치할 수 있습니다.'
                : '업타임 모니터, 앱의 OpenTelemetry, 인프라는 서버 화면의 각 탭에서 연결합니다.'}
            </p>
          </div>
        </div>
      )}
    </FormSidePanel>
  );
}
