import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { matchPath, Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { SERVER_CAPABILITIES } from '../../features/servers/serverPaths';
import { TimeZoom } from '../charts/TimeZoom';
import { Header } from './Header';
import { AppHeader } from './AppHeader';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { Footer } from './Footer';
import { DemoBanner } from './DemoBanner';
import { BottomNavMobile } from './BottomNav.mobile';
import { BreadcrumbProvider } from '../../contexts/BreadcrumbContext';
import { PanelSlotContext } from '../../contexts/PanelSlotContext';
import { useRevealOpened } from '../../hooks/useRevealOpened';
import { useFailureCount } from '../../hooks/useFailureCount';
import { useLocationCrumbs } from './useLocationCrumbs';

// 주소에 있는 서버 상세의 탭 이름(DESIGN.md §3.4 브라우저 탭 제목). 개요 탭은 서버 이름만이다.
const SERVER_TABS = new Map<string, string>([...SERVER_CAPABILITIES.map(({ key, label }) => [key, label] as const), ['containers', '컨테이너'], ['databases', 'DB']]);
function serverTab(pathname: string): string | undefined {
  return SERVER_TABS.get(matchPath('/servers/:serverId/:tab', pathname)?.params.tab ?? '');
}

/** 같은 화면의 다른 단면(서버 상세의 탭, 목록 위에 연 `/new` 패널)은 같은 값이다. 이 값이 바뀔 때만 본문을 맨 위로 올린다. */
function screenOf(pathname: string): string {
  const path = pathname.replace(/\/new$/, '');
  return serverTab(path) ? path.slice(0, path.lastIndexOf('/')) : path;
}

// 브라우저 탭 제목 = 현재 위치(크럼의 마지막) · EveryUp. 장애가 있으면 어느 화면에서든 앞에 "(N) 장애"를 붙인다 —
// 탭을 뒤에 두고 쓰는 도구라 다른 메뉴로 옮겨도 보여야 한다(UI/UX 점검 A3, 이전에는 개요에서만 붙었다).
// 서버 상세의 탭과 서버 추가 패널은 그 이름을 앞에 붙인다(`로그 · edge-host-01 · EveryUp`, `서버 추가 · 서버 · EveryUp`).
function DocumentTitle({ failureCount }: { failureCount: number }) {
  const crumbs = useLocationCrumbs();
  const { pathname } = useLocation();
  const location = crumbs[crumbs.length - 1]?.label;
  const view = pathname === '/servers/new' ? '서버 추가' : serverTab(pathname);
  useEffect(() => {
    const previous = document.title;
    document.title = [failureCount > 0 ? `(${failureCount}) 장애` : null, view, location, 'EveryUp'].filter(Boolean).join(' · ');
    return () => { document.title = previous; };
  }, [failureCount, location, view]);
  return null;
}

/** 되살린 위치를 붙잡는 시간. 이보다 늦게 온 데이터는 화면을 옮기지 않는다. */
const HOLD_MS = 5_000;
/** 사용자가 화면을 잡았다는 신호. 스크롤 막대를 끄는 것도 pointerdown이다. */
const TAKEOVER = ['wheel', 'pointerdown', 'keydown'] as const;

/**
 * 데이터가 늦게 와 본문이 자라는 동안 `top`을 지킨다. 처음에는 짧아서 끝까지만 내려가고, 닿은 뒤에도 위쪽 데이터가 늦게 오면 브라우저의
 * 스크롤 앵커가 위치를 옮기므로 닿았다고 멈추지 않는다. 사용자가 조작하거나 HOLD_MS가 지나면 `onEnd`를 부르고 그만둔다.
 */
function holdScroll(element: HTMLElement, top: number, onEnd: () => void) {
  const observer = new ResizeObserver(() => { element.scrollTop = top; });
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    TAKEOVER.forEach((type) => window.removeEventListener(type, stop, true));
    onEnd();
  };
  const timer = setTimeout(stop, HOLD_MS);
  TAKEOVER.forEach((type) => window.addEventListener(type, stop, { capture: true, passive: true }));
  element.scrollTop = top;
  if (element.firstElementChild) observer.observe(element.firstElementChild);
  return stop;
}

// 본문은 셸의 스크롤러 하나라 화면이 바뀌어도 스크롤 위치가 그대로 남았다(긴 목록 아래에서 연 상세가 중간부터 보였다).
// 새 화면은 맨 위(주소에 #id가 있으면 그 요소), 뒤로·앞으로 가기는 그 기록에서 보던 위치로 돌아가 데이터가 올 때까지 지킨다(holdScroll).
// ponytail: 위치는 메모리에만 있다. 새로고침한 뒤의 뒤로 가기는 맨 위다. 필요하면 sessionStorage에 둔다.
function useScrollOnNavigate(main: React.RefObject<HTMLElement | null>) {
  const { pathname, hash, key } = useLocation();
  const navigationType = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const current = useRef(key);
  const screen = useRef(screenOf(pathname));
  const hold = useRef<{ top: number; stop: () => void } | null>(null);

  useEffect(() => {
    const element = main.current;
    if (!element) return;
    // 지키는 동안의 위치는 덜 내려간 자리일 수 있어 보던 위치를 덮어쓰지 않는다.
    const record = () => { if (!hold.current) positions.current.set(current.current, element.scrollTop); };
    element.addEventListener('scroll', record, { passive: true });
    return () => element.removeEventListener('scroll', record);
  }, [main]);

  // 스크롤 이벤트는 그리기 단계에 오므로, 기록 키는 레이아웃 단계에서 미리 바꿔 둔다(줄어든 새 화면의 위치가 지난 기록에 덮이지 않게).
  useLayoutEffect(() => {
    current.current = key;
    const element = main.current;
    if (!element) return;
    const next = screenOf(pathname);
    if (screen.current === next) {
      // 같은 화면에서 주소만 바뀌었다(필터, 탭). 스크롤하지 않고 떠나도 새 기록에 지금 위치가 남게 한다.
      positions.current.set(key, hold.current?.top ?? element.scrollTop);
      return;
    }
    screen.current = next;
    hold.current?.stop();
    const anchor = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    const top = navigationType === 'POP' ? positions.current.get(key) ?? 0 : 0;
    if (top > 0) hold.current = { top, stop: holdScroll(element, top, () => { hold.current = null; }) };
    else if (anchor && navigationType !== 'POP') anchor.scrollIntoView({ block: 'start' });
    else element.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 기록이 바뀔 때만 맞춘다. 주소·방식은 그때의 값을 읽는다.
  }, [key]);
}

// 화면이 바뀌면 포커스를 본문으로 옮긴다. 사이드바 링크에 남겨 두면 낭독기는 화면이 바뀐 것을 모르고, 키보드는 본문까지 다시 Tab을 눌러야 했다.
// 화면이 이미 포커스를 둔 곳(본문 안: 경로로 바뀌는 서버 상세의 탭, 밀기 패널의 첫 칸, 대화 상자)은 그대로 둔다.
// 누른 본문 링크가 사라져 body로 떨어진 경우는 옮긴다. 주소의 쿼리만 바뀌었으면(탭을 여는 링크) 새로 열린 탭의 본문으로 옮긴다:
// 포커스를 둔 요소가 사라졌을 때만이라, 빈 곳을 누른 뒤의 이동은 건드리지 않는다.
function useFocusMainOnNavigate(panelSlot: HTMLElement | null) {
  const main = useRef<HTMLElement>(null);
  const { pathname, key } = useLocation();
  useScrollOnNavigate(main);
  const focused = useRef<Element | null>(null);
  useEffect(() => {
    const record = (event: FocusEvent) => { focused.current = event.target as Element; };
    document.addEventListener('focusin', record);
    return () => document.removeEventListener('focusin', record);
  }, []);
  // 첫 화면은 옮기지 않는다. 플래그가 아니라 지난 경로와 비교한다: StrictMode는 effect를 두 번 돌려 플래그가 첫 화면에서 풀린다.
  const seen = useRef(pathname);
  useEffect(() => {
    const samePath = seen.current === pathname;
    seen.current = pathname;
    const target = main.current;
    const active = document.activeElement;
    if (!target) return;
    if (samePath) {
      // 주소를 읽어 탭을 한 박자 늦게 바꾸는 화면(알림)도 있어 다음 프레임에 본다.
      const frame = requestAnimationFrame(() => {
        const now = document.activeElement;
        if (!focused.current || focused.current.isConnected || (now && now !== document.body)) return;
        const panel = target.querySelector<HTMLElement>('[role="tabpanel"]');
        if (panel) panel.tabIndex = -1;
        (panel ?? target).focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(frame);
    }
    if (active && active !== document.body && (target.contains(active) || panelSlot?.contains(active) || active.closest('dialog'))) return;
    target.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 기록이 바뀔 때만 옮긴다. 패널 자리는 그때의 값을 읽는다.
  }, [key]);
  return main;
}

export function MainLayout() {
  const failureCount = useFailureCount();
  const [panelSlot, setPanelSlot] = useState<HTMLElement | null>(null);
  const mainRef = useFocusMainOnNavigate(panelSlot);
  useRevealOpened();
  // AppHeader와 Outlet이 같은 트리에 있으므로 Provider도 여기서 닫는다 — 상세 페이지가
  // useBreadcrumb으로 올린 trail을 헤더가 읽는다.
  return (
    <BreadcrumbProvider>
    <PanelSlotContext.Provider value={panelSlot}>
    <DocumentTitle failureCount={failureCount} />
    {/* safe-sheet: 노치·둥근 모서리 쪽(위·좌우)의 안전 영역만큼 셸 전체를 들인다(index.html의 viewport-fit=cover). 데스크톱에서는 0이다. */}
    <div className="flex flex-col h-full overflow-hidden bg-bg safe-sheet">
      {/* 본문 바로가기: 대상은 본문 스크롤러(<main tabIndex=-1>)라 포커스가 본문 랜드마크로 옮겨 가고, 방향키로 바로 스크롤된다. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-skip focus:px-4 focus:py-2 focus:bg-accent focus:text-accent-text focus:rounded-lg focus:text-sm focus:shadow-float"
      >
        본문 바로가기
      </a>

      <DemoBanner />
      <TimeZoom />

      {/* ⌘K / Ctrl+K server·target·page jumper */}
      <CommandPalette />

      {/* Content area: 좌측 Sidebar(lg+) + 우측 본문 */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar: lg 이상 데스크톱 전용 내비게이션 */}
        <Sidebar />

        {/* Right column: 모바일 Header + 본문 */}
        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          {/* Header: 모바일 전용 (lg 미만). 데스크톱은 Sidebar가 내비를 맡는다 */}
          <div className="lg:hidden">
            <Header />
          </div>

          {/* AppHeader: 데스크톱 전용 위치 표시(breadcrumb). 높이 64px */}
          <AppHeader />

          <div className="flex flex-1 overflow-hidden relative">
            {/* full-bleed content on the bg-main canvas, 24px padding (16px mobile) */}
            {/* 본문 스크롤러가 곧 <main>이다. 화면 이동 뒤와 본문 바로가기의 포커스가 오는 곳(tabIndex -1, Tab 순서에는 없다)이라
                포커스를 받으면 본문 랜드마크로 낭독되고 방향키·Space로 바로 스크롤된다. 영역 전체를 감싸므로 링을 그리지 않는다.
                scroll-padding: 하단 내비·safe area(pb-safe-bottom과 같은 값)와 역방향 탐색의 상단 포커스 링을 비켜 둔다. 고정 저장 줄(data-sticky-submit)이
                있는 화면은 그 높이만큼 더 비켜, Tab으로 내려간 칸이 저장 줄 밑에 숨지 않는다.
                날짜 머리가 맨 위에 붙는 표(data-sticky-head)는 위도 그 띠(28px)만큼 비킨다.
                스크롤은 즉시 움직인다: Tab마다 부드러운 스크롤(약 370ms)이 따라와 포커스가 화면을 늦게 쫓아갔다. */}
            <main
              id="main-content"
              ref={mainRef}
              tabIndex={-1}
              data-scroll-y
              className="relative min-w-0 flex-1 overflow-y-auto bg-bg scroll-pt-1 scroll-pb-[calc(var(--bottom-nav)+1rem)] has-[[data-sticky-submit]]:scroll-pb-[calc(var(--bottom-nav)+5rem)] lg:scroll-p-1 has-[[data-sticky-head]]:scroll-pt-8 lg:has-[[data-sticky-head]]:scroll-pt-8 lg:has-[[data-sticky-submit]]:scroll-pb-18 [scrollbar-gutter:stable]"
            >
              <div className="group/page flex flex-col min-h-full pb-safe-bottom lg:pb-0">
                {/* 제목은 상단 띠(64px) 바로 아래 4px에서 시작한다(2026-12-22 시안, DESIGN.md §3.3). */}
                <div data-page-frame className="p-4 sm:px-6 sm:py-6 lg:px-8 lg:pt-1 lg:pb-10 page-stack flex-1 w-full page-frame mx-auto">
                  <Outlet />
                </div>
                <Footer />
              </div>
            </main>
          </div>
        </div>

        {/* 밀기 패널 자리(서버 추가). display: contents라 portal된 패널이 이 줄의 flex 항목으로 본문 오른쪽에 서서 본문을 줄인다. */}
        <div ref={setPanelSlot} className="contents" />
      </div>

      {/* Bottom Navigation: 모바일 전용 (lg 미만) */}
      <BottomNavMobile />
    </div>
    </PanelSlotContext.Provider>
    </BreadcrumbProvider>
  );
}
