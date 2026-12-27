import { useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, Input, SecretBox, SecretCopyButton, SegmentedControl } from '../../../components/common';
import type { ObservedService, ObservedServiceSetup } from '../../../services/api';
import { Field, FormStep } from '../../alerts/components/FormLayout';
import { autoCollectCommand, connectServiceCommand } from '../../infrastructure/collectorCommands';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { AUTO_SETUP, OS_OPTIONS, SERVICE_QUESTIONS, SERVICE_TARGET, collectorSignals, envText, forOs, runMethods, serviceNameError, type AppSetup, type RunMethod, type SetupOs, type SetupStep } from '../appSetups';
import { signalList } from '../signals';
import { objectParticle } from '../../incidents/ackText';
import { AppReceipts } from './AppReceipts';

/** 앱이 재시작되지 않는다는 것을 명령 앞에 적는다. */
const autoHow = (requests: boolean) => `OpenTelemetry Collector${requests ? '와 eBPF Observer' : ''}를 설치하며, 앱은 재시작하지 않습니다.`;
const ENV_GUIDE_URL = 'https://ai-turn.github.io/everyup/guide/monitoring-setup#env-places';
const LINK = 'text-text link-underline';

/** 환경 변수 블록. 한 번만 보이는 키가 들어 있어 경고가 바로 위에 있고, 직접 선택해 복사한 것도 복사로 친다. */
export function EnvBlock({ value, valid, onCopied, copyable = false, children }: {
  value: string; valid: boolean; onCopied: () => void; copyable?: boolean; children?: ReactNode;
}) {
  return <div className="space-y-label">
    {children}
    {/* 주소가 없으면 바로 위의 주소 칸이 입력하라고 말한다. */}
    {valid && <SecretBox value={value} label="환경 변수" toastMessage="환경 변수를 복사했습니다" onCopied={onCopied} copyable={copyable} />}
  </div>;
}

/**
 * 앱 연결의 둘째 단계: 고른 언어와 실행 방법의 단계를 접지 않고 위에서 아래로 보인다. 마지막 단계는 언제나 수신 확인이다.
 * 서비스나 PM2로 실행하는 앱은 이름을 적고 명령을 한 번 실행한다. 터미널에서 직접 시작하는 앱은 설치, 환경 변수, 실행을 따라 한다.
 * 자동 수집은 systemd 서비스뿐이라 실행 방법과 운영체제를 고르지 않고 서비스 이름만 적는다.
 * 운영체제는 여기서 한 번만 고른다. 실행 방법, 명령, 환경 변수, 확인 명령이 함께 바뀐다.
 */
export function AppSetupSteps({ app, setup, onAppChanged, onDone, doneLabel, onKeyCopied }: {
  app: ObservedServiceSetup; setup: AppSetup;
  /** 받지 않던 데이터를 켰다. */
  onAppChanged: (app: ObservedService) => void;
  onDone: () => void; doneLabel: string; onKeyCopied: () => void;
}) {
  const [os, setOs] = useState<SetupOs>('unix');
  const [picked, setPicked] = useState<RunMethod | null>(null);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState(false);
  const address = useConnectionAddress();
  const auto = setup === AUTO_SETUP;
  const methods = auto ? [{ value: 'systemd' as const, label: '' }] : runMethods(setup, os);
  // 고르지 않았거나 이 운영체제에 없는 방법이면 첫 방법이다.
  const method = methods.find(item => item.value === picked)?.value ?? methods[0].value;
  const service = method === 'terminal' ? null : method;
  const choose = (next: RunMethod) => { setPicked(next); setText(''); setChecked(false); };
  // 이미 안내한 환경 변수는 나중에 데이터를 켜도 바꾸지 않는다: 복사한 값과 화면이 달라진다.
  const [signals] = useState(app.signals);
  // 자동 수집으로 받지 않는 데이터(메트릭)는 앱의 OpenTelemetry가 보낸다. 재발급한 키는 앱의 환경 변수에도 넣어야 한다.
  const others = auto ? signals.filter(signal => !setup.only?.includes(signal)) : [];
  const env = address.valid ? envText({ name: app.name, endpoint: address.endpoint, apiKey: app.apiKey, signals: auto ? others : signals, os }) : '';
  const target = text.trim();
  const error = service && target ? serviceNameError(target, service) : undefined;
  const command = service && address.valid && target && !error
    ? auto ? autoCollectCommand(address.baseUrl, app.apiKey, { appId: app.id, appName: app.name, target, signals: signals.filter(signal => !others.includes(signal)) }) : connectServiceCommand(address.baseUrl, app.apiKey, { appId: app.id, appName: app.name, language: setup.key, os, kind: service, target, signals }) : '';

  const warning = (what: string) => <p className="flex items-start gap-1.5 type-label text-text"><TriangleAlert className="icon-lead text-attn-text" />{what}</p>;
  const addressField = (!address.saved || !address.valid) && <ConnectionAddressField address={address} hint="앱이 접속할 EveryUp 주소입니다. 앱이 있는 서버에서 접속할 수 있는 주소를 입력하세요." />;
  const step = (item: SetupStep) => {
    if (item.kind === 'code') return <div className="space-y-heading">
      {item.note && <p className="type-body text-text-muted">{forOs(item.note, os)}</p>}
      {item.blocks.map(block => <div key={block.label} className="space-y-label">
        {item.blocks.length > 1 && <p className="font-mono type-caption text-text-muted">{block.label}</p>}
        <SecretBox value={forOs(block.text, os)} label={block.label} toastMessage={`${block.label} 복사됨`} />
      </div>)}
    </div>;
    return <EnvBlock value={env} valid={address.valid} onCopied={onKeyCopied}>
      {warning('지금 복사하세요. 이 창을 닫으면 API Key를 다시 볼 수 없습니다.')}
      <p className="type-body text-text-muted">{forOs(item.note, os)} <a className={LINK} href={ENV_GUIDE_URL} target="_blank" rel="noreferrer">컨테이너나 작업 스케줄러에 넣는 방법</a></p>
      {item.keepExisting && <p className="type-body text-text-muted">기존 대상에도 계속 보내려면 앱은 그대로 두고, OpenTelemetry Collector에 EveryUp으로 보내는 OTLP/HTTP exporter를 추가하세요. <a className={LINK} href="https://opentelemetry.io/docs/collector/configuration/" target="_blank" rel="noreferrer">Collector 설정 안내</a></p>}
      {addressField}
    </EnvBlock>;
  };

  const steps: { key: string; title: string; content: ReactNode }[] = [...setup.code ?? [], ...service ? [] : setup.steps]
    .map(item => ({ key: item.kind === 'env' ? 'env' : item.title, title: item.kind === 'env' ? '환경 변수' : item.title, content: step(item) }));
  if (auto || methods.length > 1) steps.splice(setup.code?.length ?? 0, 0, { key: 'method', title: auto ? '연결할 서비스' : '실행 방법', content: <div className="space-y-item">
    {!auto && <SegmentedControl options={methods} value={method} onChange={choose} ariaLabel="앱을 실행하는 방법" />}
    {service && <Field label={SERVICE_TARGET[service].label} htmlFor="app-service-name" hint={SERVICE_TARGET[service].hint} error={checked ? error : undefined}>
      <Input id="app-service-name" data-autofocus className="font-mono" spellCheck={false} autoCapitalize="off" autoComplete="off" value={text} placeholder={SERVICE_TARGET[service].placeholder} invalid={checked && Boolean(error)}
        onChange={event => setText(event.target.value)} onBlur={() => setChecked(true)} />
    </Field>}
  </div> });
  if (service) steps.push({ key: 'command', title: '설치 명령', content: <div className="space-y-label">
    <p className="type-body text-text-muted">{forOs(SERVICE_TARGET[service].how, os)} {auto ? autoHow(signals.includes('traces')) : `${setup.code ? '환경 변수를 설정하고' : 'OpenTelemetry를 설치하고'} ${SERVICE_TARGET[service].restart}`}</p>
    {addressField}
    {command
      ? <>
        {warning('지금 복사하세요. 명령에 API Key가 들어 있어 이 창을 닫으면 다시 볼 수 없습니다.')}
        <SecretBox value={command} label="설치 명령" toastMessage="설치 명령을 복사했습니다" onCopied={onKeyCopied} copyable={false} />
      </>
      : address.valid && <p className="type-body text-text">{SERVICE_TARGET[service].label}을 입력하면 설치 명령이 표시됩니다.</p>}
  </div> });
  if (others.length > 0) steps.push({ key: 'env', title: '앱의 환경 변수', content: <EnvBlock value={env} valid={address.valid} onCopied={onKeyCopied} copyable>
    <p className="type-body text-text-muted">{signalList(others)}{objectParticle(signalList(others))} 보내는 앱에 설정한 뒤 앱을 재시작하세요.</p>
  </EnvBlock> });

  return <>
    <div className="modal-body space-y-section p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="min-w-0 wrap-anywhere type-card-title text-text">{app.name} · {setup.label}</h3>
        {!auto && <SegmentedControl options={OS_OPTIONS} value={os} onChange={setOs} ariaLabel="앱을 실행하는 운영체제" />}
      </div>
      {steps.map((item, index) => <FormStep key={item.key} n={index + 1} title={item.title}>{item.content}</FormStep>)}
      <FormStep n={steps.length + 1} title="수신 확인">
        <AppReceipts app={app} logHint={setup.logHint} questions={service ? SERVICE_QUESTIONS : undefined} collector={collectorSignals(setup.key)} heading={null} onEnabled={onAppChanged} check={{ endpoint: address.endpoint, apiKey: app.apiKey, os }} />
      </FormStep>
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
      <Button variant="secondary" onClick={onDone}>{doneLabel}</Button>
      {service
        ? <SecretCopyButton value={command} label="설치 명령 복사" onCopied={onKeyCopied} disabled={!command} disabledReason={address.valid ? `${SERVICE_TARGET[service].label}을 먼저 입력하세요` : 'EveryUp 주소를 먼저 입력하세요'} />
        : <SecretCopyButton value={env} label="환경 변수 복사" onCopied={onKeyCopied} disabled={!address.valid} disabledReason="EveryUp 주소를 먼저 입력하세요" />}
    </div>
  </>;
}
