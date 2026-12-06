import { useState } from 'react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';

/**
 * 한 번만 보이는 API Key 창의 닫기 확인. 키(또는 키가 든 설정)를 복사하기 전에 닫기·Escape·완료를 누르면
 * 한 번 묻는다. 서버는 키를 다시 보여 주지 않으므로, 모르고 닫으면 키를 재발급하는 수밖에 없다.
 * 사용자가 직접 선택해 복사한 것(copy 이벤트)도 복사로 친다. `guard(action)`은 닫는 동작을 감싼다.
 */
export function useUncopiedKeyGuard(active: boolean) {
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  return {
    markCopied: () => setCopied(true),
    guard: (action: () => void) => () => { if (active && !copied) setPending(() => action); else action(); },
    confirm: (
      <ConfirmDialog
        isOpen={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => { const action = pending; setPending(null); action?.(); }}
        title="API Key를 복사하지 않았습니다"
        message="이 창을 닫으면 API Key를 다시 볼 수 없습니다. 잃어버리면 키를 재발급해야 합니다."
        cancelLabel="돌아가기"
        confirmLabel="복사하지 않고 닫기"
      />
    ),
  };
}
