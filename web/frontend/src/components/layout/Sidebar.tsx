import { Fragment, useState, type ReactNode } from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { env } from '../../config/env';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { useBreakpoint } from '../../hooks/useMediaQuery';
import { BrandMark } from './BrandMark';
import { DemoScenarioSwitcher } from './DemoScenarioSwitcher';
import { DemoHelpLinks } from './DemoHelpLinks';
import { KBD, OPEN_PALETTE_EVENT } from './CommandPalette';
import { NAV_SECTIONS, sectionFor, visibleChildren } from './navSections';
import { SERVERS_PATH } from '../../features/servers/serverPaths';
import { STATE_LABEL } from '../../features/servers/serverStatus';
import { useServers } from '../../features/servers/useServers';
import { useServerStates } from '../../features/servers/useServerStates';
import { initial, roleLabel } from '../../features/users/userDisplay';
import { NoValue } from '../common/NoValue';
import { StatusShape } from '../common/StatusShape';
import type { StatusTone } from '../common/statusTone';
import { Truncate } from '../common/Tooltip';
import { ChevronRight, Search } from 'lucide-react';

// 현재 위치: 한 단 올라온 면(DESIGN.md §1.8·§3.4). 강조색을 쓰지 않는다. 강제 색상 모드는 바탕과 그림자를 지우므로 Highlight 윤곽선을 남긴다
// (포커스가 오면 포커스 링이 그 자리를 대신한다: utilities가 base의 :focus-visible 링을 덮지 않게 not-focus-visible로 건다).
const CURRENT = 'surface-raised text-text forced-colors:not-focus-visible:outline-1 forced-colors:not-focus-visible:-outline-offset-1 forced-colors:not-focus-visible:outline-[Highlight]';
const REST = 'text-text-muted hover:bg-hover-fill hover:text-text active:bg-surface-active';

/** 블록(메뉴, 서버 상태, 데모, 계정): 위아래 16px·좌우 12px, 블록 사이는 1px 선이다. */
const BLOCK = 'px-3 py-4';
const BLOCK_TITLE = 'mb-label px-2.5 type-caption text-text-faint';

/** 줄 오른쪽 끝의 서버 수. 아직 모르면 비우고, 조회에 실패했으면 `-`다. */
function ServerCount({ count }: { count: number | null | undefined }) {
  if (count === undefined) return null;
  return (
    <span className="shrink-0 type-caption tabular-nums text-text-faint">
      {/* 링크 안이라 Tab 지점을 겹치지 않는다(focusable={false}). */}
      {count === null ? <NoValue reason="확인 불가" focusable={false} /> : <>{count.toLocaleString()}<span className="sr-only">대</span></>}
    </span>
  );
}

interface NavItemProps {
  to: string;
  /** 20px 칸 가운데에 서는 아이콘이나 상태 모양 */
  icon: ReactNode;
  label: string;
  active?: boolean;
  /** 오른쪽 끝의 값 */
  value?: ReactNode;
  onClick?: () => void;
  /** 줄 오른쪽 끝의 버튼(하위 항목 펼치기). 링크 안에 버튼을 넣을 수 없어서 줄이 둘을 나란히 담는다 */
  trailing?: ReactNode;
}

// 사이드바 항목: 36px 줄, 20px 칸의 18px 아이콘 → 글자 8px(DESIGN.md §3.4). 메뉴와 서버 상태가 같이 쓴다.
function NavItem({ to, icon, label, active = false, value, onClick, trailing }: NavItemProps) {
  const tone = active ? CURRENT : REST;
  const link = (
    <Link
      to={to}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex h-9 items-center gap-2 rounded-control px-2.5 type-label transition-colors ${trailing ? 'min-w-0 flex-1' : tone}`}
    >
      <span className="flex w-5 shrink-0 justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {value}
    </Link>
  );
  if (!trailing) return link;
  // 바탕·글자색은 줄이 갖는다. 링크와 버튼 어느 쪽에 올려도 줄 전체가 함께 밝아진다.
  return <div className={`flex items-center rounded-control transition-colors ${tone}`}>{link}{trailing}</div>;
}

// 볼 것이 먼저, 대기는 마지막이다.
const STATES: StatusTone[] = ['error', 'warn', 'healthy', 'idle'];

/** 상태별 서버 수. 누르면 그 상태로 거른 서버 목록이다. 0대여도 줄을 지킨다(줄 수가 바뀌면 사이드바가 흔들린다). */
function ServerStateNav({ states }: { states: ReturnType<typeof useServerStates> }) {
  return (
    <nav aria-labelledby="sidebar-server-states" className={BLOCK}>
      <p id="sidebar-server-states" className={BLOCK_TITLE}>서버 상태</p>
      <div className="flex flex-col gap-nav">
        {STATES.map((state) => (
          <NavItem key={state} to={`${SERVERS_PATH}?status=${state}`} icon={<StatusShape tone={state} />} label={STATE_LABEL[state]}
            value={<ServerCount count={states && states.filter((candidate) => candidate === state).length} />} />
        ))}
      </div>
    </nav>
  );
}

/** 서버 데이터를 읽는 화면(개요, 서버 목록·상세, 앱, 모니터)은 useServers가 상태를 알린다. 나머지 화면에서만 사이드바가 직접 조회한다. */
const pageLoadsServers = (pathname: string) =>
  pathname === '/' || (/^\/servers(\/|$)/.test(pathname) && !matchPath('/servers/:serverId/containers/:key', pathname));

function ServerStatesLoader() {
  const { poll } = useServers({ logSummary: false, includeDocker: true });
  useAutoRefresh(poll, 30_000);
  return null;
}

// 하위 항목(환경 설정 아래): 32px 줄, 아이콘 없이 400 글자. 왼쪽 헤어라인이 부모 아이콘의 가운데에 서고 글자는 부모 라벨과 맞는다.
function SubNavItem({ to, label, active }: { to: string; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={`flex h-8 items-center rounded-control px-2.5 type-control transition-colors ${active ? CURRENT : REST}`}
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

export function Sidebar() {
  const { user, isAdmin } = useAuth();

  // 활성 항목 = 첫 크럼과 같은 섹션(담김 관계, DESIGN.md §3.4) — 컨테이너·앱 상세는 서버다.
  // 하위 페이지에 있으면 하위 항목만 현재 위치다(섹션 항목은 첫 화면에서만).
  const { pathname } = useLocation();
  const current = sectionFor(pathname);
  const states = useServerStates();
  // lg 미만에서는 사이드바가 보이지 않으므로(CSS) 조회도 하지 않는다.
  const desktop = useBreakpoint('lg');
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
    // 위 여백 16px: 로고 줄(32px)의 가운데가 상단 줄(AppHeader 64px)의 가운데와 같은 높이다.
    <aside className="hidden w-66 shrink-0 flex-col border-r border-border bg-bg-subtle lg:flex">
      {desktop && !pageLoadsServers(pathname) && <ServerStatesLoader />}
      <div className="flex shrink-0 flex-col gap-heading border-b border-border px-3 py-4">
        <Link to="/" className="flex h-8 items-center rounded-control px-2.5">
          <BrandMark />
        </Link>
        {/* 누르면 명령 팔레트가 열리는 버튼이다. 아이콘은 nav 아이콘과 같은 세로선에 선다(테두리 1px + 9px). */}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))}
          aria-label={`검색 (${mac ? '⌘K' : 'Ctrl K'})`}
          className="flex h-9 items-center gap-2 rounded-control border border-edge bg-card ps-2.25 pe-2 text-text-muted transition-colors hover:bg-raised hover:text-text active:bg-surface-active"
        >
          <span className="flex w-5 shrink-0 justify-center"><Search /></span>
          <span className="flex-1 text-left type-control">검색</span>
          <kbd aria-hidden="true" className={KBD}>{mac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
      </div>

      {/* 메뉴와 서버 상태만 스크롤하고 로고·검색·데모·계정은 제자리에 있다. 블록 안쪽 여백(12·16px)이 포커스 링 자리다. */}
      <div data-scroll-y className="scroll-fade-y min-h-0 flex-1 overflow-y-auto">
        <nav className={`border-b border-border ${BLOCK}`} aria-label="주 메뉴">
          <p className={BLOCK_TITLE}>메뉴</p>
          <div className="flex flex-col gap-nav">
            {NAV_SECTIONS.map((section) => {
              const children = visibleChildren(section, isAdmin);
              const child = children.find((c) => pathname === c.to || pathname.startsWith(`${c.to}/`));
              const subnavId = `subnav-${section.to.slice(1)}`;
              return (
                <Fragment key={section.to}>
                  <NavItem
                    to={section.to}
                    icon={<section.icon size={18} />}
                    label={section.label}
                    active={current?.to === section.to && !child}
                    value={section.to === SERVERS_PATH ? <ServerCount count={states && states.length} /> : undefined}
                    // 라벨을 누르면 설정 홈으로 가면서 하위 항목도 펼친다.
                    onClick={children.length > 0 ? () => chooseSubnav(true) : undefined}
                    trailing={children.length > 0 && (
                      <button
                        type="button"
                        onClick={() => chooseSubnav(!subnavOpen)}
                        aria-expanded={subnavOpen}
                        aria-controls={subnavId}
                        aria-label={`${section.label} 하위 메뉴`}
                        // 줄이 이미 hover 바탕을 갖는다. 그 위(현재 위치의 올라온 면 포함)에 모서리가 다른 사각형을 또 얹지 않고 글자색만 바꾼다.
                        className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-faint transition-colors hover:text-text"
                      >
                        <ChevronRight size={14} className={`transition-transform duration-150 ease-out ${subnavOpen ? 'rotate-90' : ''}`} />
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
          </div>
        </nav>
        <ServerStateNav states={states} />
      </div>

      {/* 데모 블록은 nav 아래에 둔다. 위에 두면 메뉴가 그만큼 밀려 내려갔다. 글자는 nav 글자와 같은 세로선에서 시작한다. */}
      {env.isDemoMode && (
        <div data-demo-chrome className="shrink-0 space-y-intra border-t border-border px-5.5 py-4">
          {/* 라벨 → 선택 상자 → 링크 순서다. 라벨과 링크를 한 줄에 두면 186px 폭에서 둘 다 두 줄로 꺾였다. */}
          <p className="type-label-sm text-text">Live Demo</p>
          <DemoScenarioSwitcher bare size="sm" />
          <DemoHelpLinks compact />
        </div>
      )}

      {/* 아바타는 환경 설정의 계정 줄과 같은 모양(둥근 중립색)이다. 20px이라 이름이 nav 글자와 같은 세로선(50px)에서 시작한다. */}
      {user && (
        <div className="flex shrink-0 items-center gap-2 border-t border-border px-5.5 py-4">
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
