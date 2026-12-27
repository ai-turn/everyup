import { useState } from 'react';
import { Button, SecretBox, SegmentedControl } from '../../../components/common';
import type { ObservedService, TelemetrySignal } from '../../../services/api';
import { updateServiceCommand } from '../../infrastructure/collectorCommands';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { AUTO_SETUP, OS_OPTIONS, SERVER_LOGS, SERVICE_QUESTIONS, SERVICE_TARGET, collectorSignals, exporterOff, forOs, languageSetup, type SetupOs } from '../appSetups';
import { APP_SIGNALS, signalList } from '../signals';
import { objectParticle, topicParticle } from '../../incidents/ackText';
import { AppReceipts } from './AppReceipts';

/** 있는 앱에 데이터 유형을 더한 결과: 서비스에서 실행할 명령이나 앱의 환경 변수에서 지울 줄, 그리고 수신 확인. 키와 나머지 설정은 그대로다. */
export function AttachedSignals({ app, signals, onChanged, onDone, doneLabel }: {
  app: ObservedService; signals: TelemetrySignal[]; onChanged: (app: ObservedService) => void; onDone: () => void; doneLabel: string;
}) {
  const names = signalList(signals);
  // 서비스로 연결했는지 터미널에서 시작하는지는 서버만 알므로 창에서 고른다.
  const [method, setMethod] = useState<'service' | 'pm2' | 'terminal'>('service');
  const [os, setOs] = useState<SetupOs>('unix');
  const address = useConnectionAddress();
  const language = languageSetup(app.setup);
  const lines = <div className="space-y-label">
    <p className="type-body text-text">앱의 환경 변수에 아래 줄이 있으면 삭제하고 앱을 재시작하세요. API Key는 바꾸지 않아도 됩니다.</p>
    <SecretBox value={signals.map(exporterOff).join('\n')} label="지울 환경 변수" toastMessage="지울 환경 변수를 복사했습니다" />
  </div>;
  const receipts = (questions?: string[]) => <AppReceipts app={app} signals={signals} questions={questions} collector={collectorSignals(app.setup)} onEnabled={onChanged} />;
  const command = (service: { os: SetupOs; pm2?: boolean }, sent: readonly TelemetrySignal[], how: string) => <>
    {(!address.saved || !address.valid) && <ConnectionAddressField address={address} />}
    <div className="space-y-label">
      <p className="type-body text-text-muted">{how}</p>
      {address.valid && <SecretBox value={updateServiceCommand(address.baseUrl, { ...service, appId: app.id, signals: sent.filter(signal => app.signals.includes(signal)) })} label="변경 명령" toastMessage="변경 명령을 복사했습니다" />}
    </div>
  </>;
  // 자동 수집으로 연결한 앱의 API 요청과 로그는 서버의 명령으로, 나머지는 앱의 OpenTelemetry로 받는다.
  const outside = app.setup === AUTO_SETUP.key ? AUTO_SETUP.only ?? [] : [];
  const byApp = signalList(signals.filter(signal => !outside.includes(signal)));
  return <>
    <div className="modal-body space-y-item p-6">
      <h3 className="type-card-title text-text">{app.name}에 {names}{objectParticle(names)} 연결했습니다</h3>
      {language ? <>
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl options={[{ value: 'service', label: language.services?.[os].includes('iis') ? '서비스 · IIS' : '서비스' }, ...language.services?.[os].includes('pm2') ? [{ value: 'pm2' as const, label: 'PM2' }] : [], { value: 'terminal', label: '터미널' }]} value={method} onChange={setMethod} ariaLabel="앱을 실행하는 방법" />
          {method !== 'terminal' && <SegmentedControl options={OS_OPTIONS} value={os} onChange={setOs} ariaLabel="앱을 실행하는 운영체제" />}
        </div>
        {method === 'terminal' ? lines : command({ os, pm2: method === 'pm2' }, APP_SIGNALS, `${forOs(SERVICE_TARGET[method === 'pm2' ? 'pm2' : os === 'unix' ? 'systemd' : 'windows'].how, os)} ${SERVICE_TARGET.systemd.restart}`)}
        {receipts(method === 'terminal' ? undefined : SERVICE_QUESTIONS)}
      </> : outside.length > 0 ? <>
        {signals.some(signal => outside.includes(signal)) && command({ os: 'unix' }, outside, `${forOs(SERVICE_TARGET.systemd.how, 'unix')} 앱은 재시작하지 않습니다.`)}
        {byApp && <p className="type-body text-text">{byApp}{topicParticle(byApp)} 앱에 OpenTelemetry를 설정해야 들어옵니다. API Key를 재발급하면 앱에 설정할 환경 변수가 표시됩니다.</p>}
        {receipts(byApp ? undefined : SERVICE_QUESTIONS)}
      </> : <>
        {app.setup === SERVER_LOGS ? <p className="type-body text-text">앱에 OpenTelemetry를 설정해야 데이터가 들어옵니다. API Key를 재발급하면 앱에 설정할 환경 변수가 표시됩니다.</p> : lines}
        {receipts()}
      </>}
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
      {/* 누른 버튼이 사라졌으므로 키보드 포커스를 다음 할 일로 옮긴다. */}
      <Button autoFocus onClick={onDone}>{doneLabel}</Button>
    </div>
  </>;
}
