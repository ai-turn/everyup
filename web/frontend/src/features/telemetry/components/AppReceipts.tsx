import { useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button } from '../../../components/common';
import { AdminOnly } from '../../../contexts/AuthContext';
import type { ObservedService, TelemetrySignal } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { SIGNAL_TARGET, connectAction } from '../../connections/connectCopy';
import { TelemetryReceiptStatus, type CheckContext } from '../../services/components/TelemetryReceiptStatus';
import { addSignals } from '../addSignals';
import { APP_SIGNALS, APP_WAIT_HINT } from '../signals';

/** 앱의 수신 확인. 받지 않도록 설정한 데이터가 오고 있으면 그 자리에서 켠다(관리자만). */
export function AppReceipts({ app, signals = app.signals, logHint, questions, collector, heading, since, check, onReceived, onEnabled }: {
  app: ObservedService;
  signals?: string[];
  logHint?: string;
  questions?: string[];
  collector?: readonly string[];
  heading?: 'h3' | 'h4' | null;
  since?: string;
  check?: CheckContext;
  onReceived?: () => void;
  onEnabled: (app: ObservedService) => void;
}) {
  const [enabling, setEnabling] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const enable = async (signal: TelemetrySignal) => {
    setEnabling(true);
    try {
      onEnabled(await addSignals(app, [signal]));
      // 켜는 버튼은 곧 사라진다. 포커스를 수신 확인에 남긴다.
      box.current?.focus();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setEnabling(false);
    }
  };
  return <div ref={box} tabIndex={-1} className="outline-none"><TelemetryReceiptStatus path={`/observed-services/${app.id}/setup-status`} expected={APP_SIGNALS.filter(signal => signals.includes(signal))} heading={heading} since={since} questions={questions} collector={collector} check={check} onReceived={onReceived}
    hints={logHint ? { ...APP_WAIT_HINT, logs: logHint } : APP_WAIT_HINT}
    enableAction={(signal) => <AdminOnly><Button size="sm" variant="secondary" loading={enabling} onClick={() => void enable(signal as TelemetrySignal)}>
      {connectAction(SIGNAL_TARGET[signal as TelemetrySignal])}
    </Button></AdminOnly>} /></div>;
}
