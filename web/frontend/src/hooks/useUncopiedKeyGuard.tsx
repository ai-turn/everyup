import { useState } from 'react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';

/** 받침이 있으면 `을`, 없으면 `를`. 한글이 아닌 끝(`API Key`)은 읽는 소리(키)를 따라 `를`이다. */
export function objectParticle(noun: string): string {
  const code = noun.charCodeAt(noun.length - 1) - 0xac00;
  return code >= 0 && code < 11172 && code % 28 !== 0 ? '을' : '를';
}

/**
 * 한 번만 보이는 값(API Key, 토큰, 초대 링크, 임시 비밀번호) 창의 닫기 확인. 값(또는 값이 든 설정)을 복사하기 전에
 * ×·Escape·바깥 클릭·닫기·완료를 누르면 한 번 묻는다(DESIGN.md §6). 서버는 값을 다시 보여 주지 않으므로, 모르고 닫으면
 * 새로 발급하는 수밖에 없다. 사용자가 직접 선택해 복사한 것(copy 이벤트)도 복사로 친다. `guard(action)`은 닫는 동작을 감싼다.
 */
export function useUncopiedKeyGuard(active: boolean, noun = 'API Key') {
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
        title="복사하지 않고 닫을까요?"
        message={`이 창을 닫으면 ${noun}${objectParticle(noun)} 다시 볼 수 없습니다.`}
        cancelLabel="취소"
        confirmLabel="복사하지 않고 닫기"
      />
    ),
  };
}
