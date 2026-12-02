import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { Button, ConfirmDialog, COPY_ACTION_SUBTLE, CopyButton, ICON_ACTION, Section, SegmentedControl } from '../../../components/common';
import { copyTextToClipboard } from '../../../hooks/useClipboardCopy';
import { api, type UptimeMonitor } from '../../../services/api';
import { getErrorMessage } from '../../../utils/errors';
import { env } from '../../../config/env';
import { useConnectionAddress } from '../../services/useConnectionAddress';
import { ConnectionAddressField } from '../../services/components/ConnectionAddressField';
import { RefreshCw } from 'lucide-react';

const EXAMPLES = [{ label: 'curl', value: 'curl' }, { label: 'crontab', value: 'cron' }, { label: '실패 알리기', value: 'fail' }] as const;
type Example = typeof EXAMPLES[number]['value'];

const copy = (value: string) => copyTextToClipboard(value).then(() => true).catch(() => {
  toast.error('복사하지 못했습니다. 내용을 직접 선택해 복사해 주세요.');
  return false;
});

/** 정기 작업에 넣는 한 줄. 실패한 호출이 작업을 멈추지 않도록 시간 제한과 재시도를 붙인다. */
function pushExamples(url: string): Record<Example, string> {
  const curl = `curl -fsS -m 10 --retry 3 ${url}`;
  return {
    curl,
    cron: `0 3 * * * /backup.sh && ${curl}`,
    fail: `/backup.sh && ${curl} || curl -fsS -m 10 "${url}/fail?msg=backup%20failed"`,
  };
}

/**
 * 하트비트의 신호 주소와 명령 예시. 첫 신호가 오기 전에는 예시를 펼쳐 두고, 신호가 오기 시작하면 접는다 —
 * 그때부터는 주소를 다시 볼 일이 드물다.
 */
export function PushSignalSection({ monitor, disabled, onChanged }: { monitor: UptimeMonitor; disabled: boolean; onChanged: () => Promise<void> }) {
  const address = useConnectionAddress();
  // 외부 주소(EVERYUP_PUBLIC_URL)가 없고 localhost로 열었으면 다른 서버에서 닿는 주소를 받는다. 입력하는 동안에는 칸이 사라지지 않는다.
  const [edited, setEdited] = useState(false);
  const addressField = { ...address, setBaseUrl: (value: string) => { setEdited(true); address.setBaseUrl(value); } };
  const [example, setExample] = useState<Example>('curl');
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  // 주소가 비어 있어도 명령은 완성된 모양이다: 이 컴퓨터에서는 지금 API 주소로 닿는다.
  const base = address.valid ? address.baseUrl : new URL(env.apiBaseUrl, window.location.origin).href.replace(/\/api\/v1\/?$/, '');
  const url = `${base.replace(/\/+$/, '')}/api/v1/push/${monitor.pushToken ?? ''}`;
  const command = pushExamples(url)[example];

  const regenerate = async () => {
    setWorking(true);
    try {
      await api.regeneratePushToken(monitor.id);
      await onChanged();
      toast.success('새 신호 주소를 만들었습니다. 작업에 넣어 둔 주소를 바꿔 주세요.');
      setConfirming(false);
    } catch (cause) {
      toast.error(getErrorMessage(cause));
    } finally {
      setWorking(false);
    }
  };

  return (
    <Section title="신호 주소" meta={monitor.lastPushAt ? undefined : '첫 신호 대기'}
      actions={<Button size="sm" variant="ghost" disabled={disabled || working} onClick={() => setConfirming(true)}><RefreshCw />주소 다시 만들기</Button>}>
      <div className="space-y-heading">
        {(!address.valid || edited) && <ConnectionAddressField address={addressField}
          hint="신호를 보낼 서버에서 닿는 주소입니다. EVERYUP_PUBLIC_URL을 설정하면 입력하지 않아도 됩니다." />}
        <div className="flex items-center gap-2 rounded-md bg-surface-hover p-3">
          <code data-push-url className="min-w-0 flex-1 break-all font-mono text-xs text-text">{url}</code>
          <CopyButton onCopy={() => copy(url)} title="신호 주소 복사" className={ICON_ACTION} />
        </div>
        <details open={!monitor.lastPushAt}>
          <summary className="cursor-pointer type-label text-text">명령 예시</summary>
          <div className="mt-4 space-y-label">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl options={EXAMPLES} value={example} onChange={setExample} ariaLabel="명령 예시" />
              <CopyButton onCopy={() => copy(command)} title="명령 복사" className={COPY_ACTION_SUBTLE}>복사</CopyButton>
            </div>
            <pre className="whitespace-pre-wrap break-all rounded-md bg-surface-hover p-4 font-mono text-xs text-text">{command}</pre>
          </div>
        </details>
      </div>
      <ConfirmDialog
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void regenerate()}
        title="신호 주소를 다시 만들까요?"
        message="지금 주소는 바로 멈춥니다. 작업에 넣어 둔 주소를 새 주소로 바꾸기 전까지 신호가 오지 않아 장애로 기록될 수 있습니다."
        confirmLabel="다시 만들기"
        isProcessing={working}
      />
    </Section>
  );
}
