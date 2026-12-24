import { useLayoutEffect, useRef } from 'react';

/**
 * 다시 시도에 성공하면 배너가 사라지며 누른 버튼도 함께 없어져 포커스가 문서 맨 앞으로 떨어졌다. 그래서 배너 안에 포커스가
 * 있던 채로 사라지면, 배너를 품은 영역(탭 패널·섹션·대화 상자)의 제목으로 옮긴다. 키보드 사용자는 결과를 그 자리에서 읽는다.
 */
export function useFocusRegionOnRemoval() {
  const ref = useRef<HTMLDivElement>(null);
  // layout 정리는 DOM에서 떼기 전에 돈다: 그때 포커스가 안에 있었는지 본다.
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      const region = element.parentElement?.closest<HTMLElement>('[role="tabpanel"], section, [role="region"], dialog, [role="dialog"], main');
      requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        const target = region?.querySelector<HTMLElement>('h1, h2, h3') ?? region ?? document.getElementById('main-content');
        if (!target) return;
        if (!target.hasAttribute('tabindex') && target.tabIndex < 0) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      });
    };
  }, []);
  return ref;
}
