import { useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
  const subscribe = (onStoreChange: () => void) => {
    if (typeof window === 'undefined') return () => {};
    const mql = window.matchMedia(query);
    const handler = () => onStoreChange();
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  };

  const getSnapshot = () => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(query).matches;
  };

  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

/**
 * Tailwind 분기점(`sm:`·`md:`·`lg:`·`xl:`)과 글자 하나 다르지 않은 쿼리. 분기점은 rem이라 브라우저 기본 글자 크기를 키우면
 * 더 넓은 화면에서 갈린다. JS 쪽을 px로 쓰면 CSS는 상단 바를 숨겼는데 JS는 아직 넓은 화면이라 상단 바에 그린 조작이
 * 사라졌다(2026-12-06 점검). 화면 폭으로 갈리는 JS 분기는 이 쿼리만 쓴다.
 */
export const BREAKPOINT = {
  sm: '(width >= 40rem)',
  md: '(width >= 48rem)',
  lg: '(width >= 64rem)',
  xl: '(width >= 80rem)',
} as const;

/** 화면이 그 분기점 이상인가(`lg:`가 켜지는 폭이면 `useBreakpoint('lg')`가 참). */
export function useBreakpoint(name: keyof typeof BREAKPOINT): boolean {
  return useMediaQuery(BREAKPOINT[name]);
}

/** md 미만(`max-md:`). */
export function useIsMobile(): boolean {
  return !useBreakpoint('md');
}
