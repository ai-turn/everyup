import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { AppHeader } from './AppHeader';
import { CommandPalette } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { Footer } from './Footer';
import { DemoBanner } from './DemoBanner';
import { BottomNavMobile } from './BottomNav.mobile';
import { BreadcrumbProvider } from '../../contexts/BreadcrumbContext';
import { PanelSlotContext } from '../../contexts/PanelSlotContext';
import { useFailureCount } from '../../hooks/useFailureCount';
import { useLocationCrumbs } from './useLocationCrumbs';

// 브라우저 탭 제목 = 현재 위치(크럼의 마지막) · EveryUp. 장애가 있으면 어느 화면에서든 앞에 "(N) 장애"를 붙인다 —
// 탭을 뒤에 두고 쓰는 도구라 다른 메뉴로 옮겨도 보여야 한다(UI/UX 점검 A3, 이전에는 개요에서만 붙었다).
function DocumentTitle({ failureCount }: { failureCount: number }) {
  const crumbs = useLocationCrumbs();
  const location = crumbs[crumbs.length - 1]?.label;
  useEffect(() => {
    const previous = document.title;
    document.title = [failureCount > 0 ? `(${failureCount}) 장애` : null, location, 'EveryUp'].filter(Boolean).join(' · ');
    return () => { document.title = previous; };
  }, [failureCount, location]);
  return null;
}

// 화면이 바뀌면 포커스를 본문으로 옮긴다. 사이드바 링크에 남겨 두면 낭독기는 화면이 바뀐 것을 모르고, 키보드는 본문까지 다시 Tab을 눌러야 했다.
// 화면이 이미 포커스를 둔 곳(본문 안: 경로로 바뀌는 서버 상세의 탭, 밀기 패널의 첫 칸, 대화 상자)은 그대로 둔다.
// 누른 본문 링크가 사라져 body로 떨어진 경우는 옮긴다.
function useFocusMainOnNavigate(panelSlot: HTMLElement | null) {
  const main = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  // 첫 화면은 옮기지 않는다. 플래그가 아니라 지난 경로와 비교한다: StrictMode는 effect를 두 번 돌려 플래그가 첫 화면에서 풀린다.
  const seen = useRef(pathname);
  useEffect(() => {
    if (seen.current === pathname) return;
    seen.current = pathname;
    const target = main.current;
    const active = document.activeElement;
    if (!target) return;
    if (active && active !== document.body && (target.contains(active) || panelSlot?.contains(active) || active.closest('dialog'))) return;
    target.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 경로가 바뀔 때만 옮긴다. 패널 자리는 그때의 값을 읽는다.
  }, [pathname]);
  return main;
}

export function MainLayout() {
  const failureCount = useFailureCount();
  const [panelSlot, setPanelSlot] = useState<HTMLElement | null>(null);
  const mainRef = useFocusMainOnNavigate(panelSlot);
  // AppHeader와 Outlet이 같은 트리에 있으므로 Provider도 여기서 닫는다 — 상세 페이지가
  // useBreadcrumb으로 올린 trail을 헤더가 읽는다.
  return (
    <BreadcrumbProvider>
    <PanelSlotContext.Provider value={panelSlot}>
    <DocumentTitle failureCount={failureCount} />
    <div className="flex flex-col h-dvh overflow-hidden bg-bg">
      {/* 본문 바로가기 (accessibility) */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-skip focus:px-4 focus:py-2 focus:bg-accent focus:text-accent-text focus:rounded-lg focus: focus:text-sm focus:shadow-lg"
      >
        본문 바로가기
      </a>

      <DemoBanner />

      {/* ⌘K / Ctrl+K server·target·page jumper */}
      <CommandPalette />

      {/* Content area: 좌측 Sidebar(lg+) + 우측 본문 */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Sidebar: lg 이상 데스크톱 전용 내비게이션 */}
        <Sidebar failureCount={failureCount} />

        {/* Right column: 모바일 Header + 본문 */}
        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          {/* Header: 모바일 전용 (lg 미만). 데스크톱은 Sidebar가 내비를 맡는다 */}
          <div className="lg:hidden">
            <Header />
          </div>

          {/* AppHeader: 데스크톱 전용 위치 표시(breadcrumb). 높이 52px(G안) */}
          <AppHeader />

          <div className="flex flex-1 overflow-hidden relative">
            {/* full-bleed content on the bg-main canvas, 24px padding (16px mobile) */}
            <main id="main-content" className="flex-1 flex flex-col overflow-hidden relative min-w-0 bg-bg">
              {/* 하단 내비·safe area는 pb-safe-bottom과 맞추고, 역방향 탐색의 상단 포커스 링도 보호한다. */}
              {/* 화면 이동 뒤 포커스가 오는 곳(tabIndex -1, Tab 순서에는 없다). 스크롤 영역이라 포커스를 받으면 방향키·Space로 바로 스크롤된다.
                  영역 전체를 감싸므로 링을 그리지 않는다. */}
              <div ref={mainRef} tabIndex={-1} data-scroll-y className="outline-none flex-1 overflow-y-auto scroll-pt-1 scroll-pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:scroll-p-1 motion-safe:scroll-smooth [scrollbar-gutter:stable]">
                <div className="flex flex-col min-h-full pb-safe-bottom lg:pb-0">
                  <div className="p-4 sm:px-6 sm:py-6 lg:px-8 lg:pt-7 lg:pb-10 page-stack flex-1 w-full max-w-290 mx-auto">
                    <Outlet />
                  </div>
                  <Footer />
                </div>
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
