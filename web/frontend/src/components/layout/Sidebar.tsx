import { Fragment, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { env } from '../../config/env';
import { BrandMark } from './BrandMark';
import { DemoScenarioSwitcher } from './DemoScenarioSwitcher';
import { DemoHelpLinks } from './DemoHelpLinks';
import { KBD, OPEN_PALETTE_EVENT } from './CommandPalette';
import { NAV_SECTIONS, sectionFor, visibleChildren } from './navSections';
import { initial, roleLabel } from '../../features/users/userDisplay';
import { StatusShape } from '../common/StatusShape';
import { Truncate } from '../common/Tooltip';
import { ChevronRight, type LucideIcon, Search } from 'lucide-react';

// 현재 위치: 옅은 강조 바탕 + 1px 강조색 안쪽 윤곽선(DESIGN.md §3.4). 틴트만으로는 현재 위치가 말해지지 않고, 고대비 모드에서는 바탕이 지워져 윤곽선만 남는다.
// 키보드 포커스가 오면 포커스 링이 윤곽선 자리를 대신한다(utilities가 base의 :focus-visible 링을 덮지 않게 not-focus-visible로 건다).
const CURRENT = 'bg-accent-bg text-accent not-focus-visible:outline-1 not-focus-visible:-outline-offset-1 not-focus-visible:outline-accent';
const REST = 'text-text-muted hover:bg-surface-hover hover:text-text active:bg-surface-active';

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

// G안 사이드바 항목: 36px 줄(항목 사이 gap-nav 4px, DESIGN.md §3.4), 20px 아이콘(내비게이션 단계, DESIGN.md §4.1 아이콘), 현재 위치는 CURRENT.
function NavItem({ to, icon: Icon, label, active, badge, onClick, trailing }: NavItemProps) {
  const tone = active ? CURRENT : REST;
  const link = (
    <Link
      to={to}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex h-9 items-center gap-2 rounded-md px-2.5 type-label transition-colors ${trailing ? 'min-w-0 flex-1' : tone}`}
    >
      <Icon size={20} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {/* 링크 이름은 "개요 장애 1건". 바탕 없이 장애 모양 + 숫자다: 옅은 틴트를 현재 위치(accent-bg)·hover 바탕 위에 겹치면 4.5:1이 안 되고,
          숫자만 빨강이면 뜻이 색으로만 전해진다(DESIGN.md §3.4). */}
      {badge != null && badge > 0 && (
        <span className="flex shrink-0 items-center gap-1 px-1 type-label-sm tabular-nums text-crit-text">
          <StatusShape tone="error" size={8} />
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
      className={`flex h-8 items-center rounded-md px-2.5 type-control transition-colors ${active ? CURRENT : REST}`}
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
    // 위 여백 8px: 로고 줄(36px)의 가운데가 상단 바(AppHeader 52px)의 가운데와 같은 높이다.
    <aside className="hidden w-58 shrink-0 flex-col gap-heading border-r border-border bg-bg-subtle px-3 pt-2 pb-4 lg:flex">
      <Link to="/" className="flex h-9 items-center rounded-md px-2.5">
        <BrandMark />
      </Link>

      {/* 입력란처럼 생긴 버튼이라 모양은 입력란과 같은 field다(쉴 때 border-strong, hover control-border). 아이콘은 nav 아이콘과 같은 세로선(22px)에 선다. */}
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))}
        aria-label={`검색 (${mac ? '⌘K' : 'Ctrl K'})`}
        className="field flex h-8 shrink-0 items-center gap-2 rounded-lg ps-2.5 pe-1.5 text-text-faint hover:text-text-muted active:bg-surface-hover"
      >
        <Search />
        <span className="flex-1 text-left type-caption">검색</span>
        <kbd aria-hidden="true" className={KBD}>{mac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      {/* 스크롤 영역은 포커스 링도 자른다. p-1에 첫·마지막 항목의 링이 들어가고, -m-1이 그만큼 당겨 블록 사이 간격은 heading 그대로다.
          항목은 줄어들지 않는다(*:shrink-0): 낮은 화면에서는 항목이 눌리기 전에 nav가 스크롤한다. */}
      <nav data-scroll-y className="-m-1 flex min-h-0 flex-1 flex-col gap-nav overflow-y-auto p-1 *:shrink-0" aria-label="주 메뉴">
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
                    // 줄이 이미 hover 바탕을 갖는다. 그 위(현재 위치의 강조 틴트 포함)에 모서리가 다른 사각형을 또 얹지 않고 글자색만 바꾼다.
                    className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-faint transition-colors hover:text-text"
                  >
                    <ChevronRight size={16} className={`transition-transform duration-150 ease-out ${subnavOpen ? 'rotate-90' : ''}`} />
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

      {/* 데모 상자는 nav 아래에 둔다. 위에 두면 메뉴가 그만큼 밀려 내려갔다. 글자는 nav 글자와 같은 세로선에서 시작한다. */}
      {env.isDemoMode && (
        <div data-demo-chrome className="shrink-0 space-y-intra rounded-lg border border-border bg-surface px-2.5 py-3">
          {/* 라벨 → 선택 상자 → 링크 순서다. 라벨과 링크를 한 줄에 두면 186px 폭에서 둘 다 두 줄로 꺾였다. */}
          <p className="type-label-sm text-text">Live Demo</p>
          <DemoScenarioSwitcher bare size="sm" />
          <DemoHelpLinks compact />
        </div>
      )}

      {/* 아바타는 환경 설정의 계정 줄과 같은 모양(둥근 중립색)이다. 20px이라 이름이 nav 글자와 같은 세로선(50px)에서 시작한다. */}
      {user && (
        <div className="flex min-h-10 shrink-0 items-center gap-2 border-t border-border px-2.5 pt-2">
          <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-hover type-caption text-text-muted">
            {initial(user.name || user.username)}
          </span>
          <span className="min-w-0 flex-1">
            <Truncate text={user.name || user.username} className="type-label text-text" />
            <span className="block type-caption-stack text-text-faint">{roleLabel(user.role)}</span>
          </span>
        </div>
      )}
    </aside>
  );
}
