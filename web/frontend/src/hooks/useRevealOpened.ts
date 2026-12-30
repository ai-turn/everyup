import { useEffect } from 'react';

/**
 * 누른 접힘 줄의 펼친 내용이 가려져 있으면 필요한 만큼만 스크롤한다. 앱의 모든 `<details>`와, `aria-controls`로 내용을 가리키는
 * 펼침 버튼(DetailMeta, 설정 줄)을 MainLayout 한 곳에서 맡는다. 떠 있는 목록을 여는 `combobox`는 자리를 옮기지 않아 뺀다.
 * 창과 패널의 바닥 가까이에 있는 줄은 펼쳐도 내용이 화면 밖이라, 눌렀는데 아무 일도 없어 보였다.
 * `block: 'nearest'`는 다 보이면 움직이지 않고, 넘치면 아래 끝을 맞추며, 보이는 영역보다 길면 누른 줄을 맨 위에 맞춘다(버튼은 내용과 형제라 버튼을 한 번 더 맞춘다).
 * 화면이 스스로 펼친 줄(검증 오류)은 누른 것이 아니라 움직이지 않는다. 키보드로 펼쳐도 click이 온다.
 */
export function useRevealOpened() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const trigger = (event.target as Element).closest?.('summary, button[aria-expanded]:not([role])');
      // 펼침은 click이 끝난 뒤에 일어난다.
      if (trigger) requestAnimationFrame(() => {
        const details = trigger.parentElement;
        if (details instanceof HTMLDetailsElement) { if (details.open) details.scrollIntoView({ block: 'nearest' }); return; }
        const content = trigger.getAttribute('aria-expanded') === 'true' && document.getElementById(trigger.getAttribute('aria-controls') ?? '');
        if (content) { content.scrollIntoView({ block: 'nearest' }); trigger.scrollIntoView({ block: 'nearest' }); }
      });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
}
