import { useState } from 'react';
import { Button, COPY_ACTION_SUBTLE, CopyButton, SecretBox, SecretCopyButton, SegmentedControl } from '../../../components/common';
import { connectView } from '../../connections/connectCopy';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { TelemetryReceiptStatus } from '../../services/components/TelemetryReceiptStatus';
import { copyOrWarn as copy } from '../../../hooks/useClipboardCopy';
import type { InfrastructureResourceSetup } from '../../../services/api';
import { DOCKER_RUN_COMMAND, INSTALL_QUESTIONS, dockerCollectorConfig, linuxInstallCommand, windowsInstallCommand } from '../collectorCommands';
import { CircleCheck, TriangleAlert } from 'lucide-react';

type RunMode = 'linux' | 'windows' | 'docker';
const RUN_MODES = [{ label: 'Linux', value: 'linux' }, { label: 'Windows', value: 'windows' }, { label: 'Docker', value: 'docker' }] as const;
/** 명령 하나로 설치하는 방식. */
const INSTALLERS = {
  linux: {
    command: linuxInstallCommand,
    how: '연결할 서버에서 아래 명령을 한 번 실행하세요.',
    where: 'Ubuntu, Debian, RHEL, Rocky, AlmaLinux 등 systemd를 쓰는 서버에서 사용할 수 있습니다.',
  },
  windows: {
    command: windowsInstallCommand,
    how: '연결할 서버에서 Windows PowerShell을 관리자 권한으로 열고 아래 명령을 한 번 실행하세요.',
    where: 'Windows Server 2016 이상에서 사용할 수 있습니다.',
  },
};
const ADDRESS_NEEDED = '연결할 서버에서 접속할 수 있는 EveryUp 주소를 입력하세요.';

export function InfrastructureCollectorSetupResult({
  setup,
  title,
  onDone,
  doneLabel,
  onKeyCopied,
}: {
  setup: InfrastructureResourceSetup;
  title: string;
  onDone: () => void;
  /** 끝 버튼 이름. 기본은 인프라 보기이고, 키만 다시 받는 창은 닫기다. */
  doneLabel?: string;
  /** API Key나 키가 든 설정을 복사했다(버튼 또는 직접 선택). 닫기 확인(`useUncopiedKeyGuard`)이 쓴다. */
  onKeyCopied: () => void;
}) {
  const address = useConnectionAddress();
  const [mode, setMode] = useState<RunMode>('linux');
  const installer = mode === 'docker' ? null : INSTALLERS[mode];
  const command = installer && address.valid ? installer.command(address.baseUrl, setup.apiKey) : ADDRESS_NEEDED;
  const config = address.valid ? dockerCollectorConfig(address.endpoint, setup.apiKey) : ADDRESS_NEEDED;
  const copyKey = (value: string) => copy(value).then(ok => { if (ok) onKeyCopied(); return ok; });
  // 한 번만 보이는 값(DESIGN.md §6): Linux와 Windows는 명령에, Docker는 설정 파일에 키가 들어 있다.
  const onceWarning = (what: string) => (
    <p className="flex items-start gap-1.5 type-label text-text"><TriangleAlert className="text-attn-text" />지금 복사하세요. {what}</p>
  );
  return (
    <>
    <div className="modal-body space-y-item p-6">
      <h3 className="flex items-start gap-2 type-card-title text-text"><CircleCheck className="icon-lead text-ok-text" />{title}</h3>
      <ConnectionAddressField address={address} hint="OpenTelemetry Collector가 접속할 EveryUp 주소입니다. 모니터링할 서버에서 접속할 수 있는 주소를 입력하세요." />
      <div className="space-y-label">
        <p className="type-label text-text">실행 방법</p>
        <SegmentedControl options={RUN_MODES} value={mode} onChange={setMode} ariaLabel="OpenTelemetry Collector 실행 방법" />
        <p className="type-body text-text-muted">
          {installer
            ? `${installer.how} OpenTelemetry Collector를 설치하고, 서버를 다시 시작해도 계속 실행되게 합니다. 서버에 설치된 프로그램의 버전도 함께 수집합니다.`
            : 'Docker가 있는 Linux 서버에 아래 설정을 otelcol-contrib.yaml로 저장하고, 같은 폴더에서 실행 명령을 실행하세요. 호스트의 /를 읽기 전용으로 마운트해 컨테이너가 아닌 호스트를 측정합니다.'}
        </p>
      </div>
      {installer ? (
        <div className="space-y-label">
          <p className="type-label text-text">설치 명령</p>
          {onceWarning('명령에 API Key가 들어 있어 이 창을 닫으면 다시 볼 수 없습니다.')}
          <pre onCopy={onKeyCopied} className="whitespace-pre-wrap break-all surface-sunken p-4 font-mono type-caption-stack text-text">{command}</pre>
          <p className="type-body text-text-muted">{installer.where} 이미 사용 중인 OpenTelemetry Collector 설정은 바꾸지 않습니다.</p>
        </div>
      ) : <>
        <div className="space-y-label">
          <p className="type-label text-text">API Key</p>
          {onceWarning('이 창을 닫으면 API Key를 다시 볼 수 없습니다.')}
          <SecretBox value={setup.apiKey} label="API Key" toastMessage="API Key를 복사했습니다" onCopied={onKeyCopied} copyable={false} />
        </div>
        <div className="space-y-label">
          <div className="flex items-center justify-between gap-2">
            <p className="type-label text-text">otelcol-contrib.yaml</p>
            <CopyButton disabled={!address.valid} onCopy={() => copyKey(config)} title="OpenTelemetry Collector 설정 복사" className={COPY_ACTION_SUBTLE}>복사</CopyButton>
          </div>
          <pre data-scroll-x onCopy={onKeyCopied} className="overflow-auto overscroll-x-contain whitespace-pre surface-sunken p-4 font-mono type-caption-stack text-text">{config}</pre>
        </div>
        <div className="space-y-label">
          <div className="flex items-center justify-between gap-2">
            <p className="type-label text-text">실행 명령</p>
            <CopyButton onCopy={() => copy(DOCKER_RUN_COMMAND)} title="실행 명령 복사" className={COPY_ACTION_SUBTLE}>복사</CopyButton>
          </div>
          {/* 명령은 줄을 바꿔 다 보인다(320px에서 가로 스크롤 없이, DESIGN.md §3.9). 설정 파일은 들여쓰기가 뜻이라 가로로 둔다. */}
          <pre className="whitespace-pre-wrap break-all surface-sunken p-4 font-mono type-caption-stack text-text">{DOCKER_RUN_COMMAND}</pre>
        </div>
      </>}
      <TelemetryReceiptStatus
        path={`/infrastructure-resources/${setup.id}/setup-status`}
        expected={['infrastructure']}
        note={installer ? '명령이 끝나면 30초 안에 첫 메트릭이 들어옵니다. 수신 여부는 5초마다 자동으로 확인합니다.' : 'OpenTelemetry Collector를 실행하면 30초 안에 첫 메트릭이 들어옵니다. 수신 여부는 5초마다 자동으로 확인합니다.'}
        collector
        questions={installer ? INSTALL_QUESTIONS : ['실행 명령이 오류 없이 끝났나요?', 'everyup-collector 컨테이너가 실행 중인가요?', '연결할 서버에서 EveryUp 주소에 접속할 수 있나요?']}
        check={{ endpoint: address.endpoint, apiKey: setup.apiKey, os: mode === 'windows' ? 'windows' : 'unix' }}
      />
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
      <Button variant="secondary" onClick={onDone}>{doneLabel ?? connectView('infrastructure')}</Button>
      {/* 바닥의 주 버튼은 하나다: 방식을 바꾸면 복사할 값만 바뀐다. */}
      {installer
        ? <SecretCopyButton key={mode} value={command} label="설치 명령 복사" onCopied={onKeyCopied} disabled={!address.valid} disabledReason="연결 주소를 먼저 입력하세요" />
        : <SecretCopyButton key="key" value={setup.apiKey} label="API Key 복사" onCopied={onKeyCopied} />}
    </div>
    </>
  );
}
