import { useEffect, useRef, useState } from 'react';
import { CopyButton, COPY_ACTION_PRIMARY } from '../../../components/common/CopyButton';
import { ICON_ACTION_SM, IconButton } from '../../../components/common/IconButton';
import { OptionText } from '../../../components/common/OptionText';
import { SELECTED_CELL } from '../../../components/common/selectedCell';
import { Field } from '../../alerts/components/FormLayout';
import { Input } from '../../../components/common/Input';
import { Select } from '../../../components/common/Select';
import { copyOrWarn as copy } from '../../../hooks/useClipboardCopy';
import { api, type AgentServiceSnapshot, type ConnectedAgent } from '../../../services/api';
import { runtimeLabel } from '../runtimeLabels';
import { receivesTelemetry } from '../setupGuide';
import { SCRIM_MODAL_DIALOG, backdropDismiss } from '../../../hooks/useOverlay';
import { useModalDialog } from '../../../hooks/useModalDialog';
import { useConnectionAddress } from '../useConnectionAddress';
import { ConnectionAddressField } from './ConnectionAddressField';
import { Button } from '../../../components/common/Button';
import { createInstrumentationRun, type InstrumentationRun } from '../instrumentationApi';
import { InstrumentationRunStatus } from './InstrumentationRunStatus';
import { getErrorMessage } from '../../../utils/errors';
import { toast } from 'react-hot-toast';
import { EmptyState } from '../../../components/common/EmptyState';
import { ChevronDown, Container, Globe, X } from 'lucide-react';
import { Skeleton } from '../../../components/skeleton';
import { ApplyScope } from '../../connections/ApplyScope';
import { APPLY_SCOPE, connectAction } from '../../connections/connectCopy';
import { ContainerName } from '../../../components/common/ContainerName';

interface Props {
  agent: ConnectedAgent;
  onClose: () => void;
  /** 수집 범위에 API 요청을 더하는 대화 상자를 연다. */
  onAddApi: () => void;
}

const INJECTABLE = new Set(['java', 'node']);
const DOC_URL = 'https://ai-turn.github.io/everyup/guide/otel-instrumentation';

function composeTargetOf(key: string): { project: string; service: string } | null {
  const separator = key.indexOf(':');
  if (separator <= 0 || separator === key.length - 1) return null;
  return { project: key.slice(0, separator), service: key.slice(separator + 1) };
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

function buildApplyCommand(
  webBaseUrl: string,
  composePath: string,
  targets: { composeService: string; runtime: string }[],
  captureBodies: boolean,
  project: string,
  command: 'plan' | 'apply',
  reportRef?: string,
): string {
  const baseUrl = webBaseUrl.trim().replace(/\/+$/, '') || 'http://EVERYUP_WEB_SERVER:3001';
  const path = composePath.trim() || './docker-compose.yml';
  const targetArgs = targets
    .map(({ composeService, runtime }) => shellQuote(`${composeService}=${runtime}`))
    .join(' ');
  const bodyOption = captureBodies ? ' --capture-bodies' : '';
  const installCLI = [
    'tmp="$(mktemp)"',
    'trap \'rm -f "$tmp"\' EXIT',
    `curl -fsSL ${shellQuote(`${baseUrl}/api/v1/agents/otel.sh`)} -o "$tmp"`,
    'sudo install -m 0755 "$tmp" /usr/local/bin/everyup-otel',
  ].join(' && ');
  return `(${installCLI}) && sudo everyup-otel ${command} ${shellQuote(path)} --project=${shellQuote(project)}${reportRef ? ` --report=${shellQuote(reportRef)}` : ''}${bodyOption} ${targetArgs}`;
}

function CommandRow({
  label,
  command,
  onCopy,
}: {
  label: string;
  command: string;
  onCopy: (value: string) => Promise<boolean>;
}) {
  return (
    <div className="surface-sunken px-3 py-2">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="type-label-sm text-text-muted">{label}</span>
        <CopyButton
          onCopy={() => onCopy(command)}
          title={`${label} 복사`}
          className={ICON_ACTION_SM}
        />
      </div>
      <code data-scroll-x className="block overflow-x-auto whitespace-nowrap font-mono text-xs text-text">
        {command}
      </code>
    </div>
  );
}

export function InstrumentationOverrideModal({ agent, onClose, onAddApi }: Props) {
  const agentId = agent.id;
  // 앱이 보낼 주소(4318)가 꺼진 수집 범위다. 적용해도 데이터가 오지 않으므로 명령 대신 할 일을 말한다(API도 거절한다).
  const blocked = !receivesTelemetry(agent);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useModalDialog(true, dialogRef);
  const [services, setServices] = useState<AgentServiceSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [captureBodies, setCaptureBodies] = useState(false);
  const address = useConnectionAddress();
  const webBaseUrl = address.baseUrl;
  const [composePath, setComposePath] = useState('./docker-compose.yml');
  const [composeProject, setComposeProject] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState<{ run: InstrumentationRun; signature: string }>();

  useEffect(() => {
    api.getAgentServices(agentId)
      .then((list) => setServices(list ?? []))
      .catch(error => { toast.error(getErrorMessage(error)); setServices([]); })
      .finally(() => setLoading(false));
  }, [agentId]);

  const targetsByProject = new Map<string, Map<string, { composeService: string; runtime: string; name: string }>>();
  services.forEach((service) => {
    if (!service.runtime || !INJECTABLE.has(service.runtime)) return;
    const target = composeTargetOf(service.key);
    if (!target) return;
    const projectTargets = targetsByProject.get(target.project) ?? new Map();
    if (!projectTargets.has(target.service)) {
      projectTargets.set(target.service, {
        composeService: target.service,
        runtime: service.runtime,
        name: service.name,
      });
    }
    targetsByProject.set(target.project, projectTargets);
  });
  const composeProjects = Array.from(targetsByProject.keys()).sort();
  const selectedProject = composeProjects.includes(composeProject) ? composeProject : (composeProjects[0] ?? '');
  const candidates = Array.from(targetsByProject.get(selectedProject)?.values() ?? []);
  const selectedSet = new Set(selectedKeys);
  const targets = candidates.filter(target => selectedSet.has(`${selectedProject}:${target.composeService}`));
  const skipped = services.filter(
    (service) => service.runtime && INJECTABLE.has(service.runtime) && !composeTargetOf(service.key),
  );
  const hasJava = targets.some((target) => target.runtime === 'java');
  const webAddressMissing = !address.valid;
  const composePathMissing = !composePath.trim();
  const keys = targets.map(target => `${selectedProject}:${target.composeService}`);
  const signature = JSON.stringify([webBaseUrl, composePath, selectedProject, keys, captureBodies]);
  const plan = prepared?.signature === signature && Date.now() - new Date(prepared.run.createdAt).getTime() < 3_600_000 ? prepared.run : undefined;
  const planCommand = buildApplyCommand(webBaseUrl, composePath, targets, captureBodies, selectedProject, 'plan');
  const applyCommand = plan ? buildApplyCommand(webBaseUrl, composePath, targets, captureBodies, selectedProject, 'apply', `${agentId}/${plan.id}`) : '';
  const prepare = async () => {
    setPreparing(true);
    try { setPrepared({ run: await createInstrumentationRun(agentId, selectedProject, keys, captureBodies), signature }); }
    catch (error) { toast.error(getErrorMessage(error)); }
    finally { setPreparing(false); }
  };
  const verifyCommand = `sudo everyup-otel verify ${shellQuote(composePath.trim() || './docker-compose.yml')}`;
  const statusCommand = `sudo everyup-otel status ${shellQuote(composePath.trim() || './docker-compose.yml')}`;
  const rollbackCommand = `sudo everyup-otel rollback ${shellQuote(composePath.trim() || './docker-compose.yml')}`;
  const removeCommand = `sudo everyup-otel remove ${shellQuote(composePath.trim() || './docker-compose.yml')}`;

  return (
    // 다른 모달과 같은 네이티브 <dialog> 틀이다(DESIGN.md §7): 위 고정, 머리(제목 + 닫기), 본문(modal-body)만 스크롤, 바닥 줄에 [닫기][변경 사항 확인].
    // react-doctor-disable-next-line no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby="instrumentation-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      {...backdropDismiss(onClose)}
      className={`m-auto w-full max-w-2xl rounded-card surface-float ${SCRIM_MODAL_DIALOG}`}
    >
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <h2 id="instrumentation-title" className="type-section-title text-text">상세 수집 설정</h2>
          <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={onClose} />
        </div>

        <div className="modal-body space-y-item p-6">
          {blocked ? (
            <EmptyState icon={Globe} title="수집 범위에 API 요청을 추가하세요"
              description="상세 수집을 적용한 앱은 이 서버의 Docker Collector로 데이터를 보냅니다. 지금 수집 범위에서는 Docker Collector가 이 데이터를 받지 않습니다.">
              <Button onClick={onAddApi}>{connectAction('api')}</Button>
            </EmptyState>
          ) : loading ? (
            <Skeleton className="h-40 rounded-xl" />
          ) : candidates.length === 0 ? (
            // 공용 빈 상태(아이콘 원 + 제목 + 설명). 손으로 쌓은 아이콘·문단은 제목이 없고 간격이 화면마다 달랐다.
            <EmptyState icon={Container} title="자동으로 적용할 수 있는 컨테이너가 없습니다"
              description="Compose로 실행 중인 Java·Node.js 컨테이너에만 적용할 수 있습니다. 나머지 컨테이너는 기본 수집이 계속됩니다." />
          ) : (
            <>
              {/* 회색 안내 상자 대신 다른 연결 대화 상자와 같은 적용 범위 펼침이다(DESIGN.md §9.17). */}
              <ApplyScope scope={APPLY_SCOPE.instrumentation}>
                <p>
                  Authorization, Cookie 같은 민감한 헤더는 EveryUp 서버가 자동으로 마스킹합니다.{' '}
                  <a href={DOC_URL} target="_blank" rel="noreferrer" className="text-text link-underline">상세 수집 문서<span className="sr-only"> (새 탭)</span></a>
                </p>
              </ApplyScope>

              <div>
                <p className="mb-label type-label text-text">적용 대상</p>
                <div className="flex flex-wrap gap-1.5">
                  {candidates.map((target) => {
                    const key = `${selectedProject}:${target.composeService}`;
                    const checked = selectedSet.has(key);
                    return (
                      <label
                        key={target.composeService}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full forced-colors:border px-2.5 py-1 type-label-sm ${checked ? SELECTED_CELL : 'inset-ring inset-ring-border text-text hover:bg-hover-fill active:bg-press-fill'}`}
                      >
                        <input type="checkbox" aria-label={`${target.name} 상세 수집`} checked={checked} onChange={event => {
                          setSelectedKeys(current => event.target.checked ? [...current, key] : current.filter(item => item !== key));
                        }} className="h-4 w-4 cursor-pointer accent-accent" />
                        <ContainerName name={target.name} />
                        <span className="opacity-70">· {runtimeLabel(target.runtime)}</span>
                      </label>
                    );
                  })}
                </div>
                {targets.length === 0 && <p className="mt-label type-body text-text-muted">적용할 컨테이너를 하나 이상 선택하세요.</p>}
              </div>

              {/* 바디 옵션은 대상 바로 뒤다. 지원 런타임이 대상의 런타임 표시와 함께 보인다. */}
              <label className="-mx-3 flex cursor-pointer items-start gap-3 rounded-md p-3 transition-colors hover:bg-hover-fill active:bg-press-fill">
                <input
                  type="checkbox"
                  checked={captureBodies}
                  onChange={(event) => setCaptureBodies(event.target.checked)}
                  className="icon-lead h-4 w-4 shrink-0 cursor-pointer accent-accent"
                />
                <OptionText title={<>요청·응답 바디도 수집 <span className="type-label-sm text-text-muted">Node.js만</span></>} descriptionSize="body" description={<>
                  민감한 필드는 마스킹하고, 긴 바디는 앞부분만 저장합니다.
                  {hasJava && captureBodies && ' Java 컨테이너에는 헤더 수집만 적용됩니다.'}
                </>} />
              </label>
              <div className={`grid gap-3 ${composeProjects.length > 1 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                {composeProjects.length > 1 && (
                  <Field label="Compose 프로젝트" htmlFor="otel-compose-project" hint="한 번에 한 Compose 프로젝트씩 적용합니다">
                    <Select
                      id="otel-compose-project"
                      value={selectedProject}
                      onChange={(event) => setComposeProject(event.target.value)}
                    >
                      {composeProjects.map((project) => (
                        <option key={project} value={project}>{project}</option>
                      ))}
                    </Select>
                  </Field>
                )}
                <ConnectionAddressField address={address} />
                <Field label="앱의 Compose 파일 경로" htmlFor="otel-compose-path">
                  <Input
                    id="otel-compose-path"
                    type="text"
                    value={composePath}
                    onChange={(event) => setComposePath(event.target.value)}
                    placeholder="./docker-compose.yml"
                    mono warn={composePathMissing}
                  />
                </Field>
              </div>


              {plan && <div className="space-y-label" aria-label="상세 수집 변경 미리보기">
                <p className="type-label text-text">재시작 대상: {targets.map(target => target.name).join(', ')}</p>
                <p className="type-body text-text-muted">선택한 컨테이너에 Java agent 또는 Node preload, OTLP 전송 설정, 상세 수집용 파일 볼륨을 추가하고, 이 프로젝트와 Docker Collector만 사용하는 네트워크에 연결합니다. 기존 네트워크와 다른 컨테이너의 설정은 그대로 유지됩니다.</p>
                <p className="type-body text-text-muted">먼저 아래 미리보기 명령으로 바뀔 내용을 확인한 뒤 적용하세요. 적용 명령은 1시간 안에 실행해야 하며, 결과는 아래에 표시됩니다.</p>
                <CommandRow label="변경 미리보기 명령" command={planCommand} onCopy={copy} />
              </div>}
              {plan && <div className="space-y-label">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="type-label text-text">적용 명령</p>
                    <p className="mt-intra type-body text-text-muted">앱의 Compose 파일이 있는 Linux 서버에서 실행하세요.</p>
                  </div>
                  <CopyButton
                    onCopy={() => copy(applyCommand)}
                    title="적용 명령 복사"
                    disabledReason={webAddressMissing || composePathMissing ? '주소와 Compose 경로를 입력하세요' : undefined}
                    disabled={webAddressMissing || composePathMissing || !plan}
                    className={COPY_ACTION_PRIMARY}
                  >
                    <span>복사</span>
                  </CopyButton>
                </div>
                <pre className="whitespace-pre-wrap break-all surface-sunken p-4 font-mono type-caption-stack text-text">
                  {applyCommand}
                </pre>
              </div>}

              <InstrumentationRunStatus agentId={agentId} runId={prepared?.run.id} />

              <details className="group">
                <summary className="-mx-3 flex cursor-pointer list-none items-center gap-2 rounded-md px-3 py-2 type-label text-text transition-colors hover:bg-hover-fill active:bg-press-fill">
                  적용 후 관리 명령
                  <ChevronDown className="ml-auto text-text-faint transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-label pt-2">
                  <CommandRow label="상태 확인" command={statusCommand} onCopy={copy} />
                  <CommandRow label="다시 검증" command={verifyCommand} onCopy={copy} />
                  <CommandRow label="직전 설정으로 되돌리기" command={rollbackCommand} onCopy={copy} />
                  <CommandRow label="상세 수집 해제" command={removeCommand} onCopy={copy} />
                </div>
              </details>

              {skipped.length > 0 && (
                <p className="type-body text-text-muted">
                  제외된 컨테이너(Compose로 실행하지 않음): {skipped.map((service) => service.name).join(', ')}
                </p>
              )}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
          <Button type="button" variant="secondary" onClick={onClose}>닫기</Button>
          {!blocked && candidates.length > 0 && (
            // 계획이 나온 뒤의 주 동작은 명령 복사다. 주 버튼은 한 번에 하나다.
            <Button variant={plan ? 'secondary' : 'primary'} onClick={() => void prepare()} disabled={targets.length === 0 || webAddressMissing || composePathMissing} loading={preparing}>변경 사항 확인</Button>
          )}
        </div>
    </dialog>
  );
}
