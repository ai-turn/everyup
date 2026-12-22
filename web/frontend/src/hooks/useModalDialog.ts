import { useEffect, type RefObject } from 'react';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 연 버튼이 사라졌을 때 갈 곳: 아직 열린 아래 층(대화 상자·패널), 없으면 본문 스크롤러(MainLayout의 `tabIndex=-1`). */
function focusFallback() {
  // 다른 층이 먼저 포커스를 돌려놓았으면(패널과 그 위 확인 창이 함께 닫힐 때) 그대로 둔다.
  if (document.activeElement && document.activeElement !== document.body) return;
  const layer = Array.from(document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"]:not([inert])')).pop();
  const target = layer
    ? (layer.tabIndex >= 0 || layer.hasAttribute('tabindex') ? layer : layer.querySelector<HTMLElement>(FOCUSABLE))
    : document.getElementById('main-content');
  target?.focus();
}

/**
 * 층을 닫은 뒤 포커스를 연 버튼으로 돌려준다. 버튼이 이미 없으면(삭제한 행의 메뉴) 위 대체 자리로 보낸다.
 * 닫은 직후 목록을 다시 불러와 그 행이 나중에 사라지는 경우도 많아서, 다른 곳으로 포커스가 옮겨 가기 전까지 잠깐 지켜본다.
 * ponytail: 대체 자리는 본문 전체다. 옆 행의 메뉴처럼 더 가까운 자리가 필요하면 부르는 쪽이 직접 포커스를 옮긴다.
 */
export function restoreFocus(trigger: HTMLElement | null) {
  if (!trigger?.isConnected || trigger === document.body) {
    focusFallback();
    return;
  }
  trigger.focus();
  const stop = () => {
    observer.disconnect();
    document.removeEventListener('focusin', stop);
    window.clearTimeout(timer);
  };
  const observer = new MutationObserver(() => {
    if (trigger.isConnected) return;
    stop();
    focusFallback();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('focusin', stop);
  const timer = window.setTimeout(stop, 10_000);
}

/**
 * Keep native modal keyboard navigation inside the dialog and restore its trigger.
 * 처음 포커스는 `initialFocusRef`, 없으면 `data-autofocus`가 붙은 칸이다(useOverlay와 같은 약속). 둘 다 없으면 브라우저가 첫 버튼(닫기 ✕)을 고른다.
 * Escape(`onCancel`)와 배경 클릭(`backdropDismiss`, useOverlay.ts)은 대화 상자마다 붙인다.
 */
export function useModalDialog(open: boolean, dialogRef: RefObject<HTMLDialogElement | null>, initialFocusRef?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    (initialFocusRef?.current ?? dialog.querySelector<HTMLElement>('[data-autofocus]'))?.focus();
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]'))
        .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first) { event.preventDefault(); dialog.focus(); return; }
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    dialog.addEventListener('keydown', trapFocus);
    return () => {
      dialog.removeEventListener('keydown', trapFocus);
      dialog.close();
      restoreFocus(trigger);
    };
  }, [open, dialogRef, initialFocusRef]);
}
