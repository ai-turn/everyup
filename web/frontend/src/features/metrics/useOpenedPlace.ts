import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

/** 누른 칸의 키(`data-metric-cell`)와 펼친 그래프의 키(`data-metric-open`, BigMetric)는 같다. */
const find = (root: HTMLElement, name: 'open' | 'cell', key: string) =>
  [...root.querySelectorAll<HTMLElement>(`[data-metric-${name}]`)].find(el => el.getAttribute(`data-metric-${name}`) === key);

/** 틀(머리와 표까지)을 먼저 보이고, 틀이 화면보다 길면 그래프를 보인다. */
function reveal(target: HTMLElement) {
  (target.closest('[data-target-panel], [data-layout-card]') ?? target).scrollIntoView({ block: 'nearest' });
  target.scrollIntoView({ block: 'nearest' });
}

/** 늦게 오는 표와 분포로 보드가 길어질 때마다 부른다. 사용자가 스크롤하거나 무엇을 누르면, 그리고 요청의 시간 제한(15초)이 지나면 멈춘다. */
function whileLoading(board: HTMLElement, onGrow: () => void) {
  const observer = new ResizeObserver(onGrow);
  const inputs = ['wheel', 'touchmove', 'pointerdown', 'keydown'];
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    inputs.forEach(name => window.removeEventListener(name, stop, true));
  };
  const timer = setTimeout(stop, 15_000);
  observer.observe(board);
  inputs.forEach(name => window.addEventListener(name, stop, { capture: true, passive: true }));
  return stop;
}

/**
 * 그래프를 펼치고 접을 때의 자리와 포커스. 위에 펼쳐 둔 것이 접혀도 누른 대상(`placeId`의 요소)은 화면의 같은 높이에 남고, 펼친 그래프가
 * 화면 밖이면 보일 만큼만 스크롤한다. 누른 버튼은 사라지므로 포커스는 펼친 그래프로 옮기고, 접으면 누른 칸으로 돌려준다.
 * `opened`는 주소가 가리키는 그래프의 키다. 그리기 전이면(목록을 읽는 중) 그려질 때까지 기다린다.
 */
export function useOpenedPlace(opened: string | null) {
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const held = useRef<{ placeId: string; top: number } | null>(null);
  const settle = useRef<() => void>(undefined);
  useEffect(() => () => settle.current?.(), []);
  const hold = useCallback((placeId: string) => {
    const top = document.getElementById(placeId)?.getBoundingClientRect().top;
    held.current = top === undefined ? null : { placeId, top };
  }, []);

  useLayoutEffect(() => {
    const before = shown.current;
    if (!root.current || before === opened) return;
    const big = opened === null ? undefined : find(root.current, 'open', opened);
    if (opened !== null && !big) return;
    shown.current = opened;
    settle.current?.();
    const press = held.current;
    held.current = null;
    const scroller = root.current.closest<HTMLElement>('[data-scroll-y]');
    const place = press && document.getElementById(press.placeId);
    if (scroller && place) scroller.scrollTop += place.getBoundingClientRect().top - press.top;
    const target = big ?? (before === null ? undefined : find(root.current, 'cell', before));
    if (!target) return;
    // 뒤로 가기로 접었을 때는 사라진 그래프에 포커스가 있었을 때만 옮긴다. 주소로 바로 열었으면 옮기지 않는다.
    if (press || (before !== null && document.activeElement === document.body)) (big?.querySelector<HTMLElement>('[data-plot]') ?? target).focus({ preventScroll: true });
    if (!big || opened === null) { target.scrollIntoView({ block: 'nearest' }); return; }
    reveal(big);
    const board = root.current;
    settle.current = whileLoading(board, () => { const now = find(board, 'open', opened); if (now) reveal(now); });
  });
  return { root, hold };
}
