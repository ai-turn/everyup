import { Button, SecretBox } from '../../../components/common';
import type { ObservedService, TelemetrySignal } from '../../../services/api';
import { SERVER_LOGS, exporterOff } from '../appSetups';
import { signalList } from '../signals';
import { objectParticle } from '../../incidents/ackText';
import { AppReceipts } from './AppReceipts';

/** 있는 앱에 데이터 유형을 더한 결과: 앱의 환경 변수에서 지울 줄과 수신 확인. 키와 나머지 설정은 그대로다. */
export function AttachedSignals({ app, signals, onChanged, onDone, doneLabel }: {
  app: ObservedService; signals: TelemetrySignal[]; onChanged: (app: ObservedService) => void; onDone: () => void; doneLabel: string;
}) {
  const names = signalList(signals);
  return <>
    <div className="modal-body space-y-item p-6">
      <h3 className="type-card-title text-text">{app.name}에 {names}{objectParticle(names)} 연결했습니다</h3>
      {app.setup === SERVER_LOGS ? <p className="type-body text-text">앱에 OpenTelemetry를 설정해야 데이터가 들어옵니다. API Key를 재발급하면 앱에 설정할 환경 변수가 표시됩니다.</p> : <div className="space-y-label">
        <p className="type-body text-text">앱의 환경 변수에 아래 줄이 있으면 삭제하고 앱을 재시작하세요. API Key는 바꾸지 않아도 됩니다.</p>
        <SecretBox value={signals.map(exporterOff).join('\n')} label="지울 환경 변수" toastMessage="지울 환경 변수를 복사했습니다" />
      </div>}
      <AppReceipts app={app} signals={signals} onEnabled={onChanged} />
    </div>
    <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
      {/* 누른 버튼이 사라졌으므로 키보드 포커스를 다음 할 일로 옮긴다. */}
      <Button autoFocus onClick={onDone}>{doneLabel}</Button>
    </div>
  </>;
}
