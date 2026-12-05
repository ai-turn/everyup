import { Fragment, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { env } from '../../config/env';
import logo from '../../assets/logo.webp';
import { DemoScenarioSwitcher } from './DemoScenarioSwitcher';
import { DemoHelpLinks } from './DemoHelpLinks';
import { OPEN_PALETTE_EVENT } from './CommandPalette';
import { NAV_SECTIONS, sectionFor, visibleChildren } from './navSections';
import { roleLabel } from '../../features/users/userDisplay';
import { ChevronRight, type LucideIcon, Search } from 'lucide-react';

interface NavItemProps {
  to: string;
  icon: LucideIcon;
  label: string;
  active: boolean;
  badge?: number;
  onClick?: () => void;
  /** 줄 오른쪽 끝의 버튼(하위 항목 펼치기). 링크 안에 버튼을 넣을 수 없어서 줄이 둘을 나란히 담는다 */
  trailing?: ReactNode;
}

// G안 사이드바 항목: 36px 줄(항목 사이 gap-nav 4px, DESIGN.md §3.4), 20px 아이콘(내비게이션 단계, DESIGN.md §4.1 아이콘), 현재 위치는 강조색 글자 + 옅은 강조 바탕.
function NavItem({ to, icon: Icon, label, active, badge, onClick, trailing }: NavItemProps) {
  const tone = active ? 'bg-accent-bg text-accent' : 'text-text-muted hover:bg-surface-hover hover:text-text';
  const link = (
    <Link
      to={to}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex h-9 items-center gap-2 rounded-md px-2.5 type-label transition-colors ${trailing ? 'min-w-0 flex-1' : tone}`}
    >
      <Icon size={20} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {/* 링크 이름은 "개요 장애 1건". 바탕 없이 숫자만 둔다: 옅은 틴트를 현재 위치(accent-bg)·hover 바탕 위에 겹치면 4.5:1이 안 된다. */}
      {badge != null && badge > 0 && (
        <span className="shrink-0 px-1 type-label-sm tabular-nums text-crit-text">
          <span className="sr-only">장애 </span>{badge}<span className="sr-only">건</span>
        </span>
      )}
    </Link>
  );
  if (!trailing) return link;
  // 바탕·글자색은 줄이 갖는다. 링크와 버튼 어느 쪽에 올려도 줄 전체가 함께 밝아진다.
  return <div className={`flex items-center rounded-md transition-colors ${tone}`}>{link}{trailing}</div>;
}

// 하위 항목(환경 설정 아래): 32px 줄, 아이콘 없이 400 글자. 왼쪽 헤어라인이 부모 아이콘의 가운데에 서고 글자는 부모 라벨과 맞는다.
function SubNavItem({ to, label, active }: { to: string; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`flex h-8 items-center rounded-md px-2.5 type-control transition-colors ${
        active ? 'bg-accent-bg text-accent' : 'text-text-muted hover:bg-surface-hover hover:text-text'
      }`}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </Link>
  );
}

// 하위 항목을 펼쳐 둘지: 사용자가 마지막으로 고른 값을 브라우저에 남긴다. 저장소를 못 쓰면 접힌 채로 시작한다.
const SUBNAV_KEY = 'everyup:sidebar-subnav-open';
function readSubnavOpen(): boolean {
  try { return localStorage.getItem(SUBNAV_KEY) === '1'; } catch { return false; }
}
function writeSubnavOpen(open: boolean) {
  try { localStorage.setItem(SUBNAV_KEY, open ? '1' : '0'); } catch { /* 이 탭 안에서는 그대로 동작한다 */ }
}

/** failureCount: 개요 항목의 장애 배지. MainLayout이 탭 제목과 같은 값을 넘긴다(useFailureCount). */
export function Sidebar({ failureCount }: { failureCount: number }) {
  const { user, isAdmin } = useAuth();

  // 활성 항목 = 첫 크럼과 같은 섹션(담김 관계, DESIGN.md §3.4) — 컨테이너·앱 상세는 서버다.
  // 하위 페이지에 있으면 하위 항목만 현재 위치다(섹션 항목은 첫 화면에서만).
  const { pathname } = useLocation();
  const current = sectionFor(pathname);
  const mac = navigator.platform.toLowerCase().includes('mac');

  // ponytail: 하위 항목이 있는 섹션은 환경 설정 하나라 펼침 상태도 하나다. 둘이 되면 섹션별로 나눈다.
  const onSubPage = NAV_SECTIONS.some((section) => section.children?.some((c) => pathname === c.to || pathname.startsWith(`${c.to}/`)));
  const [subnavOpen, setSubnavOpen] = useState(() => onSubPage || readSubnavOpen());
  // 하위 페이지로 들어오면 현재 위치가 보이게 펼친다. 사용자가 고른 값이 아니라서 저장하지 않고, 거기서 다시 접을 수 있다.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    if (onSubPage) setSubnavOpen(true);
  }
  const chooseSubnav = (open: boolean) => {
    setSubnavOpen(open);
    writeSubnavOpen(open);
  };

  return (
    <aside className="hidden w-58 shrink-0 flex-col gap-heading border-r border-border bg-bg-subtle px-3 pt-3.5 pb-4 lg:flex">
      <Link to="/" className="flex h-9 items-center gap-2 rounded-md px-2.5 text-text">
        <img src={logo} alt="" className="h-6 w-6 rounded object-contain" />
        <span className="type-card-title">EveryUp</span>
      </Link>

      {env.isDemoMode && (
        <div data-demo-chrome className="space-y-intra rounded-md border border-border bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="type-label-sm text-text">Live Demo</p>
            <DemoHelpLinks compact />
          </div>
          <DemoScenarioSwitcher bare size="sm" />
        </div>
      )}

      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))}
        aria-label={`검색 또는 이동 (${mac ? '⌘K' : 'Ctrl K'})`}
        className="flex h-8 shrink-0 items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-text-faint transition-colors hover:border-border-strong hover:text-text-muted"
      >
        <Search />
        <span className="flex-1 text-left type-caption">검색 또는 이동</span>
        <kbd className="rounded border border-border-strong px-1 font-sans type-caption">{mac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      {/* 스크롤 영역은 포커스 링도 자른다. p-1에 첫·마지막 항목의 링이 들어가고, -m-1이 그만큼 당겨 블록 사이 간격은 heading 그대로다. */}
      <nav data-scroll-y className="-m-1 flex min-h-0 flex-1 flex-col gap-nav overflow-y-auto p-1" aria-label="주 메뉴">
        {NAV_SECTIONS.map((section) => {
          const children = visibleChildren(section, isAdmin);
          const child = children.find((c) => pathname === c.to || pathname.startsWith(`${c.to}/`));
          const subnavId = `subnav-${section.to.slice(1)}`;
          return (
            <Fragment key={section.to}>
              <NavItem
                // 개요는 장애 목록으로 바로 내린다 — 배지가 가리키는 곳이다.
                to={section.to === '/' ? '/#attention' : section.to}
                icon={section.icon}
                label={section.label}
                active={current?.to === section.to && !child}
                badge={section.to === '/' ? failureCount : undefined}
                // 라벨을 누르면 설정 홈으로 가면서 하위 항목도 펼친다.
                onClick={children.length > 0 ? () => chooseSubnav(true) : undefined}
                trailing={children.length > 0 && (
                  <button
                    type="button"
                    onClick={() => chooseSubnav(!subnavOpen)}
                    aria-expanded={subnavOpen}
                    aria-controls={subnavId}
                    aria-label={`${section.label} 하위 메뉴`}
                    className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-faint transition-colors hover:bg-surface-hover hover:text-text"
                  >
                    <ChevronRight size={16} className={`transition-transform duration-150 ${subnavOpen ? 'rotate-90' : ''}`} />
                  </button>
                )}
              />
              {/* 기본은 접혀 있다(DESIGN.md §3.4). 높이는 grid 행 0fr↔1fr로 움직이고, 접히면 invisible이 링크를 탭 순서와 접근성 트리에서 뺀다
                  (접을 때만 visibility도 전환해 접히는 동안 보이고, 펼칠 때는 바로 보여 곧장 Tab으로 들어갈 수 있다). 모션 최소화 설정에서는 index.css의 전역 규칙이 전환을 없앤다.
                  -mx-1 px-1과 -my-1 py-1은 overflow-hidden 안에서 하위 항목의 포커스 링이 들어갈 자리다. */}
              {children.length > 0 && (
                <div
                  id={subnavId}
                  className={`-my-1 grid duration-150 ease-out ${subnavOpen ? 'grid-rows-[1fr] transition-[grid-template-rows]' : 'invisible grid-rows-[0fr] transition-[grid-template-rows,visibility]'}`}
                >
                  <div className="-mx-1 min-h-0 overflow-hidden px-1">
                    <div className="py-1">
                      <div className="ml-5 flex flex-col gap-nav border-l border-border pl-1.5">
                        {children.map((c) => <SubNavItem key={c.to} to={c.to} label={c.label} active={c === child} />)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </Fragment>
          );
        })}
      </nav>

      {user && (
        <div className="flex h-10 shrink-0 items-center gap-2 border-t border-border px-2.5 pt-2">
          <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent-bg type-label-sm text-accent">
            {(user.name || user.username).slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate type-label-sm text-text">{user.name || user.username}</span>
            <span className="block type-caption text-text-faint">{roleLabel(user.role)}</span>
          </span>
        </div>
      )}
    </aside>
  );
}
