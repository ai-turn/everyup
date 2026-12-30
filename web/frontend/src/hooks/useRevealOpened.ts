import { useEffect } from 'react';

/**
 * 누른 접힘 줄(`<summary>`)의 펼친 내용이 가려져 있으면 필요한 만큼만 스크롤한다. 앱의 모든 `<details>`를 MainLayout 한 곳에서 맡는다.
 * 창과 패널의 바닥 가까이에 있는 줄은 펼쳐도 내용이 화면 밖이라, 눌렀는데 아무 일도 없어 보였다.
 * `block: 'nearest'`는 다 보이면 움직이지 않고, 넘치면 아래 끝을 맞추며, 보이는 영역보다 길면 누른 줄을 맨 위에 맞춘다.
 * 화면이 스스로 펼친 줄(검증 오류)은 누른 것이 아니라 움직이지 않는다. 키보드로 펼쳐도 click이 온다.
 */
export function useRevealOpened() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const details = (event.target as Element).closest?.('summary')?.parentElement;
      // 펼침은 click이 끝난 뒤에 일어난다.
      if (details instanceof HTMLDetailsElement) requestAnimationFrame(() => { if (details.open) details.scrollIntoView({ block: 'nearest' }); });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
}
