import { useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, SecretBox, SecretCopyButton, SegmentedControl } from '../../../components/common';
import type { ObservedService, ObservedServiceSetup } from '../../../services/api';
import { FormStep } from '../../alerts/components/FormLayout';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { OS_OPTIONS, envText, forOs, type AppSetup, type SetupOs, type SetupStep } from '../appSetups';
import { AppReceipts } from './AppReceipts';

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
 * 앱 연결의 둘째 단계: 고른 언어의 단계를 접지 않고 위에서 아래로 보인다. 마지막 단계는 언제나 수신 확인이다.
 * 운영체제는 여기서 한 번만 고른다. 명령, 환경 변수, 실행, 확인 명령이 함께 바뀐다.
 */
export function AppSetupSteps({ app, setup, onAppChanged, onDone, onKeyCopied }: {
  app: ObservedServiceSetup; setup: AppSetup;
  /** 받지 않던 데이터를 켰다. */
  onAppChanged: (app: ObservedService) => void;
  onDone: () => void; onKeyCopied: () => void;
}) {
  const [os, setOs] = useState<SetupOs>('unix');
  const address = useConnectionAddress();
  // 이미 안내한 환경 변수는 나중에 데이터를 켜도 바꾸지 않는다: 복사한 값과 화면이 달라진다.
  const [signals] = useState(app.signals);
  const env = address.valid ? envText({ name: app.name, endpoint: address.endpoint, apiKey: app.apiKey, signals, os }) : '';

  const step = (item: SetupStep) => {
    if (item.kind === 'code') return <div className="space-y-heading">
      {item.note && <p className="type-body text-text-muted">{item.note}</p>}
      {item.blocks.map(block => <div key={block.label} className="space-y-label">
        {item.blocks.length > 1 && <p className="font-mono type-caption text-text-muted">{block.label}</p>}
        <SecretBox value={forOs(block.text, os)} label={block.label} toastMessage={`${block.label} 복사됨`} />
      </div>)}
    </div>;
    return <EnvBlock value={env} valid={address.valid} onCopied={onKeyCopied}>
      <p className="flex items-start gap-1.5 type-label text-text"><TriangleAlert className="icon-lead text-attn-text" />지금 복사하세요. 이 창을 닫으면 API Key를 다시 볼 수 없습니다.</p>
      <p className="type-body text-text-muted">{forOs(item.note, os)} <a className={LINK} href={ENV_GUIDE_URL} target="_blank" rel="noreferrer">서비스나 컨테이너에 넣는 방법</a></p>
      {item.keepExisting && <p className="type-body text-text-muted">기존 대상에도 계속 보내려면 앱은 그대로 두고, OpenTelemetry Collector에 EveryUp으로 보내는 OTLP/HTTP exporter를 추가하세요. <a className={LINK} href="https://opentelemetry.io/docs/collector/configuration/" target="_blank" rel="noreferrer">Collector 설정 안내</a></p>}
      {(!address.saved || !address.valid) && <ConnectionAddressField address={address} hint="앱이 접속할 EveryUp 주소입니다. 앱이 있는 서버에서 접속할 수 있는 주소를 입력하세요." />}
    </EnvBlock>;
  };

  return <>
    <div className="modal-body space-y-section p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="min-w-0 wrap-anywhere type-card-title text-text">{app.name} · {setup.label}</h3>
        <SegmentedControl options={OS_OPTIONS} value={os} onChange={setOs} ariaLabel="앱을 실행하는 운영체제" />
      </div>
      {setup.steps.map((item, index) => <FormStep key={item.kind === 'env' ? 'env' : item.title} n={index + 1} title={item.kind === 'env' ? '환경 변수' : item.title}>{step(item)}</FormStep>)}
      <FormStep n={setup.steps.length + 1} title="수신 확인">
        <AppReceipts app={app} logHint={setup.logHint} heading={null} onEnabled={onAppChanged} check={{ endpoint: address.endpoint, apiKey: app.apiKey, os }} />
      </FormStep>
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
      <Button variant="secondary" onClick={onDone}>앱 보기</Button>
      <SecretCopyButton value={env} label="환경 변수 복사" onCopied={onKeyCopied} disabled={!address.valid} disabledReason="EveryUp 주소를 먼저 입력하세요" />
    </div>
  </>;
}
