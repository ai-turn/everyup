import { Link, useLocation } from 'react-router-dom';
import { MORE_TARGET, NAV_SECTIONS, sectionFor } from './navSections';

const navItems = [...NAV_SECTIONS.filter((section) => section.mobile === 'bottom'), MORE_TARGET];
// 더보기 탭은 더보기 화면과, 더보기에서 들어가는 섹션(상세 화면 포함) 전부에서 활성이다.
const moreTargets = new Set([MORE_TARGET.to, ...NAV_SECTIONS.filter((section) => section.mobile === 'more').map((section) => section.to)]);

// 가로로 눕힌 휴대폰의 노치·둥근 모서리. 고정 위치라 셸(MainLayout)의 safe-sheet가 닿지 않는다.
const SIDE_INSETS = { paddingLeft: 'max(0.25rem, env(safe-area-inset-left, 0px))', paddingRight: 'max(0.25rem, env(safe-area-inset-right, 0px))' };

export function BottomNavMobile() {
  const current = sectionFor(useLocation().pathname)?.to;

  function isActive(href: string) {
    return href === MORE_TARGET.to ? moreTargets.has(current ?? '') : current === href;
  }

  return (
    // 항목을 화면 가장자리에서 4px 띄운다. 포커스 링(2px + 2px)이 화면 밖으로 잘리지 않게. 항목의 높이는 56px로 44px보다 높다.
    // 높이와 아래 여백은 홈 표시줄만큼 늘어난다(pb-safe-1 = 4px + 홈 표시줄).
    <nav aria-label="하단 메뉴" className="fixed inset-x-0 bottom-0 z-nav flex h-[calc(4rem+env(safe-area-inset-bottom,0px))] items-stretch border-t border-border bg-surface pt-1 pb-safe-1 lg:hidden" style={SIDE_INSETS}>
      {navItems.map((item) => (
        <Link key={item.to} to={item.to} aria-current={isActive(item.to) ? 'page' : undefined} className={`relative flex flex-1 flex-col items-center justify-center gap-intra rounded-lg transition-colors active:bg-surface-hover ${isActive(item.to) ? 'text-text' : 'text-text-muted'}`}>
          <item.icon size={20} />
          <span className="whitespace-nowrap type-control">{item.label}</span>
          {/* 현재 위치 점은 아이콘 위 빈자리에 둔다(아이콘에 붙으면 안 읽은 알림 배지로 읽혔다). 고대비 모드에서는 글자색으로 칠한다. */}
          {isActive(item.to) && <span aria-hidden="true" className="absolute top-0.5 h-1 w-1 rounded-full bg-accent forced-colors:bg-[CanvasText]" />}
        </Link>
      ))}
    </nav>
  );
}
