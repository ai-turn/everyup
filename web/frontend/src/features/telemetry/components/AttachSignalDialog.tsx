import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button } from '../../../components/common';
import { useUncopiedKeyGuard } from '../../../hooks/useUncopiedKeyGuard';
import type { ObservedService, TelemetrySignal } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { ApplyScope } from '../../connections/ApplyScope';
import { APPLY_SCOPE, SIGNAL_TARGET, connectAction, connectView } from '../../connections/connectCopy';
import { addSignals } from '../addSignals';
import { AUTO_SETUP } from '../appSetups';
import { AttachedSignals } from './AttachedSignals';
import { SetupDialog } from './SetupDialog';

/** 앱 페이지에서 이 앱에 데이터 유형 하나를 더한다. 새 앱은 서버의 `앱 연결`(AppConnectDialog)이 만든다. */
export function AttachSignalDialog({ app, signal, onClose, onIssued, onDone }: {
  app: ObservedService; signal: TelemetrySignal; onClose: () => void;
  /** 앱에 더했다. 닫기만 해도 다시 불러올 것이 생겼다. */
  onIssued: () => void;
  onDone: () => void;
}) {
  const target = SIGNAL_TARGET[signal];
  const [attached, setAttached] = useState<ObservedService | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      setAttached(await addSignals(app, [signal]));
      onIssued();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };
  // 키를 새로 만들지 않으므로 닫을 때 묻지 않는다.
  const keyGuard = useUncopiedKeyGuard(false);
  return (
    <SetupDialog title={connectAction(target)} keyGuard={keyGuard} busy={submitting} onClose={onClose}>
      {attached
        ? <AttachedSignals app={attached} signals={[signal]} onChanged={setAttached} onDone={onDone} doneLabel={connectView(target)} />
        : <form onSubmit={submit}>
          <div className="modal-body space-y-item p-6">
            <ApplyScope scope={app.setup === AUTO_SETUP.key && AUTO_SETUP.only?.includes(signal) ? APPLY_SCOPE.autoAttach : APPLY_SCOPE.directAttach} />
            <p className="type-body text-text"><span className="type-label">대상 앱</span> · {app.name}</p>
          </div>
          <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>취소</Button>
            <Button type="submit" loading={submitting}>연결</Button>
          </div>
        </form>}
    </SetupDialog>
  );
}
