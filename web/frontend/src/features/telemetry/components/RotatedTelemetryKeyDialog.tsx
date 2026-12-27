import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, SecretBox, SecretCopyButton, SegmentedControl } from '../../../components/common';
import { useUncopiedKeyGuard } from '../../../hooks/useUncopiedKeyGuard';
import type { ObservedService, ObservedServiceSetup } from '../../../services/api';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { AUTO_SETUP, OS_OPTIONS, SERVER_LOGS, envText, languageSetup, type SetupOs } from '../appSetups';
import { AppReceipts } from './AppReceipts';
import { AppSetupSteps, EnvBlock } from './AppSetupSteps';
import { ServerLogSteps } from './ServerLogSteps';
import { SetupDialog } from './SetupDialog';

/** 재발급한 키를 한 번 보이는 창. 명령으로 연결한 앱은 연결할 때와 같은 단계를 새 키로 다시 보인다. */
export function RotatedTelemetryKeyDialog({ setup, onClose }: { setup: ObservedServiceSetup; onClose: () => void }) {
  const key = useUncopiedKeyGuard(true);
  const address = useConnectionAddress();
  const [os, setOs] = useState<SetupOs>('unix');
  const [app, setApp] = useState<ObservedService>(setup);
  const env = address.valid ? envText({ name: setup.name, endpoint: address.endpoint, apiKey: setup.apiKey, signals: setup.signals, os }) : '';
  if (setup.setup === SERVER_LOGS) return (
    <SetupDialog title="API Key 재발급" keyGuard={key} onClose={onClose}>
      <ServerLogSteps app={{ ...app, apiKey: setup.apiKey }} onAppChanged={setApp} onDone={key.guard(onClose)} doneLabel="완료" onKeyCopied={key.markCopied} />
    </SetupDialog>
  );
  const steps = setup.setup === AUTO_SETUP.key ? AUTO_SETUP : languageSetup(setup.setup);
  if (steps) return (
    <SetupDialog title="API Key 재발급" keyGuard={key} onClose={onClose}>
      <AppSetupSteps app={{ ...app, apiKey: setup.apiKey }} setup={steps} onAppChanged={setApp} onDone={key.guard(onClose)} doneLabel="완료" onKeyCopied={key.markCopied} />
    </SetupDialog>
  );
  return (
    <SetupDialog title="API Key 재발급" keyGuard={key} onClose={onClose}>
      <div className="modal-body space-y-item p-6">
        <div className="space-y-label">
          <h3 className="type-card-title text-text">새 API Key를 발급했습니다</h3>
          <p className="flex items-start gap-1.5 type-label text-text"><TriangleAlert className="icon-lead text-attn-text" />지금 복사하세요. 이 창을 닫으면 API Key를 다시 볼 수 없습니다.</p>
          <SecretBox value={setup.apiKey} label="API Key" toastMessage="API Key를 복사했습니다" onCopied={key.markCopied} copyable={false} />
        </div>
        {(!address.saved || !address.valid) && <ConnectionAddressField address={address} />}
        <EnvBlock value={env} valid={address.valid} onCopied={key.markCopied} copyable>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="type-label text-text">환경 변수</p>
            <SegmentedControl options={OS_OPTIONS} value={os} onChange={setOs} ariaLabel="앱을 실행하는 운영체제" />
          </div>
        </EnvBlock>
        <AppReceipts app={app} onEnabled={setApp} check={{ endpoint: address.endpoint, apiKey: setup.apiKey, os }} />
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
        <Button variant="secondary" onClick={key.guard(onClose)}>완료</Button>
        <SecretCopyButton value={setup.apiKey} label="API Key 복사" onCopied={key.markCopied} />
      </div>
    </SetupDialog>
  );
}
