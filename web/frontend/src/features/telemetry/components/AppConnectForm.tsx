import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { Button, Input, SegmentedControl } from '../../../components/common';
import { useLeaveGuard } from '../../../hooks/useLeaveGuard';
import { hasChanges } from '../../../utils/hasChanges';
import { api, type ObservedService, type ObservedServiceSetup, type TelemetrySignal } from '../../../services/api';
import { ApiError, getErrorMessage } from '../../../utils/errors';
import { Field } from '../../alerts/components/FormLayout';
import { DockerHostNote } from '../../connections/DockerHostNote';
import { KEY_SHOWN_ONCE } from '../../connections/connectCopy';
import { appPath } from '../../servers/serverPaths';
import { APP_SETUPS, type AppSetup } from '../appSetups';
import { APP_SIGNALS, signalLabel, signalList } from '../signals';
import { addSignals } from '../addSignals';

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * 앱 연결의 첫 단계: 앱 이름, 연결 방법, 받을 데이터. 이 서버에 같은 이름의 앱이 있으면 새로 만들지 않고 그 앱을 알려 준다
 * (백엔드도 409 APP_NAME_TAKEN으로 막는다).
 */
export function AppConnectForm({ serverId, serverName, apps, onOpenInstrumentation, submitting, onSubmittingChange, onCreated, onAttached, onStale, onCancel }: {
  serverId: string;
  /** 이름이 같은 서버의 Docker Collector를 찾아 안내한다(`DockerHostNote`). */
  serverName: string;
  /** 이 서버의 앱. */
  apps: ObservedService[];
  /** 이 서버의 Docker Collector가 하는 상세 수집 설정을 연다. Docker Collector가 없으면 없다. */
  onOpenInstrumentation?: () => void;
  submitting: boolean;
  onSubmittingChange: (submitting: boolean) => void;
  onCreated: (app: ObservedServiceSetup, setup: AppSetup) => void;
  onAttached: (app: ObservedService, signals: TelemetrySignal[]) => void;
  /** 화면이 모르는 앱과 이름이 겹쳤다. 앱 목록을 다시 불러온다. */
  onStale: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [setupKey, setSetupKey] = useState(APP_SETUPS[0].key);
  const [signals, setSignals] = useState(APP_SIGNALS);
  const [nameError, setNameError] = useState<string>();
  const [signalError, setSignalError] = useState<string>();
  const nameRef = useRef<HTMLInputElement>(null);
  const signalsRef = useRef<HTMLDivElement>(null);

  const setup = APP_SETUPS.find(item => item.key === setupKey) ?? APP_SETUPS[0];
  const offered = setup.only ?? APP_SIGNALS;
  const wanted = offered.length === 1 ? offered : offered.filter(signal => signals.includes(signal));

  const existing = name.trim() ? apps.find(app => sameName(app.name, name)) : undefined;
  const missing = existing?.isActive ? APP_SIGNALS.filter(signal => !existing.signals.includes(signal)) : [];

  // 이미 있는 앱의 이름이면 새로 만들 것이 없다. 그 앱을 여는 링크까지 막지 않는다.
  const leave = useLeaveGuard(!existing && !submitting && hasChanges({ name: name.trim(), setupKey, signals }, { name: '', setupKey: APP_SETUPS[0].key, signals: APP_SIGNALS }));

  const send = async (request: () => Promise<void>) => {
    onSubmittingChange(true);
    try {
      await request();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'APP_NAME_TAKEN') {
        setNameError('이 서버에 이미 있는 앱입니다');
        nameRef.current?.focus();
        onStale();
      } else toast.error(getErrorMessage(error));
    } finally {
      onSubmittingChange(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || existing) {
      setNameError(existing ? '이 서버에 이미 있는 앱입니다' : '앱 이름을 입력하세요');
      nameRef.current?.focus();
      return;
    }
    if (wanted.length === 0) {
      setSignalError('받을 데이터를 하나 이상 선택하세요');
      signalsRef.current?.querySelector('input')?.focus();
      return;
    }
    void send(async () => onCreated(await api.createObservedService({ name: name.trim(), serverId, signals: [...wanted], ...(setup.key !== 'otel' && { setup: setup.key as ObservedService['setup'] }) }), setup));
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="modal-body space-y-item p-6">
        {onOpenInstrumentation
          ? <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 surface-sunken px-4 py-3">
            <p className="min-w-0 type-body text-text">컨테이너로 실행하는 앱은 상세 수집 설정에서 연결하세요.</p>
            <Button type="button" variant="secondary" size="sm" onClick={() => leave.dismiss(onOpenInstrumentation)}>상세 수집 설정</Button>
          </div>
          : <DockerHostNote serverId={serverId} serverName={serverName} />}

        <div className="space-y-label">
          <Field label="앱 이름" htmlFor="app-connect-name" required error={existing ? undefined : nameError}>
            <Input ref={nameRef} id="app-connect-name" name="name" autoComplete="off" maxLength={200} invalid={Boolean(existing ? false : nameError)} value={name} data-autofocus
              aria-describedby={existing ? 'app-connect-existing' : undefined} onChange={event => { setName(event.target.value); setNameError(undefined); }} placeholder="예: orders-api" />
          </Field>
          <div role="status" id="app-connect-existing">
            {existing && <div className="space-y-label">
              <p className="type-body text-text">이 서버에 이미 있는 앱입니다. <Link to={appPath(serverId, existing.id)} className="link-underline">{existing.name} 열기</Link></p>
              {missing.length > 0 && <Button type="button" variant="secondary" size="sm" disabled={submitting}
                onClick={() => void send(async () => onAttached(await addSignals(existing, missing), missing))}>{signalList(missing)} 연결</Button>}
            </div>}
          </div>
        </div>

        <Field label="연결 방법" hint={setup.about}>
          <SegmentedControl options={APP_SETUPS.map(({ key, label }) => ({ value: key, label }))} value={setupKey} onChange={setSetupKey} size="md" ariaLabel="연결 방법" />
        </Field>

        {offered.length > 1 && <Field label="받을 데이터" error={signalError}>
          <div ref={signalsRef} role="group" aria-label="받을 데이터" className="flex flex-wrap gap-x-6">
            {offered.map(signal => <label key={signal} className="flex min-h-11 cursor-pointer items-center gap-2 type-body text-text sm:min-h-8">
              <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-accent" checked={signals.includes(signal)}
                onChange={event => { setSignalError(undefined); setSignals(current => APP_SIGNALS.filter(item => item === signal ? event.target.checked : current.includes(item))); }} />
              {signalLabel(signal)}
            </label>)}
          </div>
        </Field>}
        <p className="type-label text-text">{KEY_SHOWN_ONCE}</p>
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={submitting}>취소</Button>
        <Button type="submit" loading={submitting}>연결</Button>
      </div>
      {leave.dialog}
    </form>
  );
}
