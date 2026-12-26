import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, SecretBox, SecretCopyButton, SegmentedControl, Select, Textarea } from '../../../components/common';
import type { ObservedService, ObservedServiceSetup } from '../../../services/api';
import { Field, FormStep } from '../../alerts/components/FormLayout';
import { linuxInstallCommand, windowsInstallCommand } from '../../infrastructure/collectorCommands';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { objectParticle } from '../../incidents/ackText';
import { envText } from '../appSetups';
import { LOG_ENCODINGS, LOG_KINDS, SERVER_LOG_RECEIPTS, logNames, logNamesError, type LogKind, type LogOs } from '../serverLogs';
import { signalList } from '../signals';
import { AppReceipts } from './AppReceipts';
import { EnvBlock } from './AppSetupSteps';

const OS_OPTIONS = [{ value: 'linux', label: 'Linux' }, { value: 'windows', label: 'Windows' }] as const;
const MULTIPLE = '여러 개면 한 줄에 하나씩 입력하세요.';
const WILDCARD = `${MULTIPLE} 날마다 새 파일이 생기면 날짜 자리에 *를 쓰세요.`;

/** 로그 종류마다 다른 입력 칸. */
const INPUT: Record<LogOs, Partial<Record<LogKind, { label: string; placeholder: string; hint: string }>>> = {
  linux: {
    file: { label: '파일 경로', placeholder: '예: /var/log/nginx/*.log', hint: WILDCARD },
    unit: { label: '서비스 이름', placeholder: '예: nginx', hint: MULTIPLE },
  },
  windows: {
    file: { label: '파일 경로', placeholder: '예: C:\\inetpub\\logs\\LogFiles\\W3SVC1\\*.log', hint: WILDCARD },
    event: { label: '이벤트 로그 이름', placeholder: '예: Application', hint: MULTIPLE },
  },
};

const HOW: Record<LogOs, string> = {
  linux: '로그가 있는 서버에서 한 번 실행하세요. OpenTelemetry Collector를 설치하고, 이 로그를 읽을 권한을 추가합니다.',
  windows: '로그가 있는 서버에서 Windows PowerShell을 관리자 권한으로 열고 한 번 실행하세요. OpenTelemetry Collector를 설치합니다.',
};

/** 앱을 고치지 않고 서버의 로그 파일, systemd 서비스, Windows 이벤트 로그를 이 앱으로 보내는 단계. 앱을 연결할 때와 API Key를 재발급할 때 쓴다. */
export function ServerLogSteps({ app, onAppChanged, onDone, doneLabel, onKeyCopied }: {
  app: ObservedServiceSetup;
  onAppChanged: (app: ObservedService) => void;
  onDone: () => void; doneLabel: string; onKeyCopied: () => void;
}) {
  const [os, setOs] = useState<LogOs>('linux');
  const [kind, setKind] = useState<LogKind>('file');
  const [text, setText] = useState('');
  const [encoding, setEncoding] = useState<string>(LOG_ENCODINGS[0].value);
  const [checked, setChecked] = useState(false);
  const address = useConnectionAddress();
  const setupOs = os === 'linux' ? 'unix' : 'windows';
  // 나중에 API 요청이나 메트릭도 받게 한 앱이다. 재발급한 키는 앱의 환경 변수에도 넣어야 한다. 안내한 값은 창을 연 뒤에 바꾸지 않는다.
  const [others] = useState(() => app.signals.filter(signal => signal !== 'logs'));

  const names = logNames(text);
  const error = logNamesError(names, os, kind);
  const input = INPUT[os][kind]!;
  const ready = address.valid && names.length > 0 && !error;
  const command = ready ? (os === 'linux' ? linuxInstallCommand : windowsInstallCommand)(address.baseUrl, app.apiKey, { appId: app.id, kind, names, encoding }) : '';
  const choose = (nextOs: LogOs, nextKind: LogKind) => { setOs(nextOs); setKind(nextKind); setText(''); setChecked(false); };

  return <>
    <div className="modal-body space-y-section p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="min-w-0 wrap-anywhere type-card-title text-text">{app.name}</h3>
        <SegmentedControl options={OS_OPTIONS} value={os} onChange={next => choose(next, 'file')} ariaLabel="로그가 있는 서버의 운영체제" />
      </div>
      <FormStep n={1} title="수집할 로그">
        <div className="space-y-item">
          <SegmentedControl options={LOG_KINDS[os]} value={kind} onChange={next => choose(os, next)} ariaLabel="로그 종류" />
          <Field label={input.label} htmlFor="server-log-names" hint={input.hint} error={checked ? error : undefined}>
            <Textarea id="server-log-names" data-autofocus mono rows={2} spellCheck={false} autoCapitalize="off" value={text} placeholder={input.placeholder} invalid={checked && Boolean(error)}
              onChange={event => setText(event.target.value)} onBlur={() => setChecked(true)} />
          </Field>
          {os === 'windows' && kind === 'file' && <Field label="문자 인코딩" htmlFor="server-log-encoding" hint="파일과 다르면 명령을 실행할 때 알맞은 인코딩을 안내합니다.">
            <Select id="server-log-encoding" wrapperClassName="w-full sm:w-56" value={encoding} onChange={event => setEncoding(event.target.value)}>
              {LOG_ENCODINGS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </Field>}
        </div>
      </FormStep>
      <FormStep n={2} title="설치 명령">
        <div className="space-y-label">
          <p className="type-body text-text-muted">{HOW[os]}</p>
          {(!address.saved || !address.valid) && <ConnectionAddressField address={address} hint="로그가 있는 서버에서 접속할 EveryUp 주소입니다." />}
          {ready
            ? <>
              <p className="flex items-start gap-1.5 type-label text-text"><TriangleAlert className="icon-lead text-attn-text" />지금 복사하세요. 명령에 API Key가 들어 있어 이 창을 닫으면 다시 볼 수 없습니다.</p>
              <SecretBox value={command} label="설치 명령" toastMessage="설치 명령을 복사했습니다" onCopied={onKeyCopied} copyable={false} />
            </>
            : address.valid && <p className="type-body text-text">수집할 로그를 입력하면 설치 명령이 표시됩니다.</p>}
        </div>
      </FormStep>
      {others.length > 0 && <FormStep n={3} title="앱의 환경 변수">
        <EnvBlock value={envText({ name: app.name, endpoint: address.endpoint, apiKey: app.apiKey, signals: others, os: setupOs })} valid={address.valid} onCopied={onKeyCopied} copyable>
          <p className="type-body text-text-muted">{signalList(others)}{objectParticle(signalList(others))} 보내는 앱에 넣고 앱을 다시 시작하세요.</p>
        </EnvBlock>
      </FormStep>}
      <FormStep n={others.length > 0 ? 4 : 3} title="수신 확인">
        <AppReceipts app={app} {...SERVER_LOG_RECEIPTS} heading={null} onEnabled={onAppChanged}
          check={{ endpoint: address.endpoint, apiKey: app.apiKey, os: setupOs }} />
      </FormStep>
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
      <Button variant="secondary" onClick={onDone}>{doneLabel}</Button>
      <SecretCopyButton value={command} label="설치 명령 복사" onCopied={onKeyCopied} disabled={!ready} disabledReason={address.valid ? '수집할 로그를 먼저 입력하세요' : 'EveryUp 주소를 먼저 입력하세요'} />
    </div>
  </>;
}
