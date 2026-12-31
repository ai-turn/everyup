import type { MouseEvent as ReactMouseEvent } from 'react';

const INTERACTIVE = 'a,button,input,select,textarea,summary,label,[role="button"],[role="switch"],[role="combobox"],[contenteditable]:not([contenteditable="false"])';

/** 이 안의 글자를 끌어서 고르는 중인가. 그때의 클릭은 행이나 값의 동작이 아니다. */
export function hasSelectionIn(element: Element) {
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && element.contains(selection.anchorNode));
}

function followRowLink(event: ReactMouseEvent<HTMLTableRowElement>) {
  if (event.defaultPrevented || !(event.target instanceof Element) || event.target.closest(INTERACTIVE)) return;
  if ((event.type === 'click' && event.button !== 0) || (event.type === 'auxclick' && event.button !== 1)) return;
  if (hasSelectionIn(event.currentTarget)) return;
  // 펼침 행(감사 로그)은 링크 대신 버튼을 행 동작으로 둔다.
  const toggle = event.currentTarget.querySelector<HTMLButtonElement>('button[data-row-link]');
  if (toggle) {
    if (event.type === 'click') toggle.click();
    return;
  }
  const link = event.currentTarget.querySelector<HTMLAnchorElement>('a[data-row-link]');
  if (!link) return;

  event.preventDefault();
  if (event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey) {
    window.open(link.href, '_blank', 'noopener,noreferrer');
  } else {
    // 기존 Link가 보존하는 Router state와 뒤로가기 경로를 사용한다.
    link.click();
  }
}

// tr의 시맨틱은 유지한다. 키보드는 셀 안의 기본 링크와 관리 버튼을 그대로 사용한다.
export const tableRowLinkHandlers = { onClick: followRowLink, onAuxClick: followRowLink };
