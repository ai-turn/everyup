import { useEffect, useRef, useState } from 'react';
import { useUncopiedKeyGuard } from '../../../hooks/useUncopiedKeyGuard';
import type { ObservedService, ObservedServiceSetup, TelemetrySignal } from '../../../services/api';
import { CONNECT_APP } from '../../connections/connectCopy';
import { SERVER_LOGS, type AppSetup } from '../appSetups';
import { AppConnectForm } from './AppConnectForm';
import { AppSetupSteps } from './AppSetupSteps';
import { AttachedSignals } from './AttachedSignals';
import { ServerLogSteps } from './ServerLogSteps';
import { SetupDialog } from './SetupDialog';

type Result =
  | { kind: 'created'; app: ObservedServiceSetup; setup: AppSetup }
  | { kind: 'attached'; app: ObservedService; signals: TelemetrySignal[] };

/**
 * 앱 연결. 서버 개요와 API 요청·로그·메트릭 탭이 모두 이 창을 연다: 앱을 만들고(`AppConnectForm`) 같은 자리에서 설치부터 수신 확인까지
 * 따라 한다(`AppSetupSteps`).
 */
export function AppConnectDialog({ serverId, serverName, apps, onOpenInstrumentation, onReload, onClose, onOpenApp }: {
  serverId: string; serverName: string; apps: ObservedService[]; onOpenInstrumentation?: () => void;
  /** 앱을 만들었거나 바꿨다. 창을 닫지 않고 서버 데이터를 다시 불러온다. */
  onReload: () => void;
  onClose: () => void;
  onOpenApp: (id: string) => void;
}) {
  const [result, setResult] = useState<Result | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const created = result?.kind === 'created';
  const key = useUncopiedKeyGuard(created);
  const body = useRef<HTMLDivElement>(null);
  // 누른 `연결` 버튼이 사라지므로 다음 단계의 첫 조작으로 포커스를 옮긴다.
  useEffect(() => { if (created) body.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(); }, [created]);
  const show = (next: Result) => { setResult(next); onReload(); };
  // 받지 않던 데이터를 켜면 바뀐 앱으로 수신 확인의 줄을 더한다. 한 번만 받는 키는 그대로 둔다.
  const update = (app: ObservedService) => {
    setResult(current => current && (current.kind === 'created' ? { ...current, app: { ...app, apiKey: current.app.apiKey } } : { ...current, app, signals: app.signals.filter(signal => current.signals.includes(signal) || !current.app.signals.includes(signal)) }));
    onReload();
  };
  const open = () => { if (result) onOpenApp(result.app.id); };
  return (
    <SetupDialog title={CONNECT_APP} keyGuard={key} busy={submitting} onClose={onClose}>
      <div ref={body} className="contents">{!result
        ? <AppConnectForm serverId={serverId} serverName={serverName} apps={apps} onOpenInstrumentation={onOpenInstrumentation}
          submitting={submitting} onSubmittingChange={setSubmitting} onStale={onReload} onCancel={onClose}
          onCreated={(app, setup) => show({ kind: 'created', app, setup })} onAttached={(app, signals) => show({ kind: 'attached', app, signals })} />
        : result.kind === 'created'
          ? result.setup.key === SERVER_LOGS
            ? <ServerLogSteps app={result.app} onAppChanged={update} onDone={key.guard(open)} doneLabel="앱 보기" onKeyCopied={key.markCopied} />
            : <AppSetupSteps app={result.app} setup={result.setup} onAppChanged={update} onDone={key.guard(open)} doneLabel="앱 보기" onKeyCopied={key.markCopied} />
          : <AttachedSignals app={result.app} signals={result.signals} onChanged={update} onDone={open} doneLabel="앱 보기" />}</div>
    </SetupDialog>
  );
}
