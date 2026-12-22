import { Link } from 'react-router-dom';
import { PageHeader } from '../../components/common';
import { NAV_SECTIONS, visibleChildren, type NavSection, type NavTarget } from '../../components/layout/navSections';
import { useIsAdmin } from '../../contexts/AuthContext';
import { ALL_LOGS_PATH } from '../../features/servers/serverPaths';
import { ChevronRight, ScrollText } from 'lucide-react';

// 모바일 셸(Header + BottomNavMobile)에서 사이드바를 대신한다 — 하단 내비에 없는 섹션은 전부 여기 나온다.
// 앱 로그는 사이드바에 없는 서버 섹션의 화면이라(설계 6.6) 모바일에서는 여기서 들어간다.
// 섹션의 하위 페이지(환경 설정의 점검 시간·사용자 등)는 사이드바처럼 카드 아래에 들여 쓴다.
const LINKS: (NavTarget & Pick<NavSection, 'children'>)[] = [
  { to: ALL_LOGS_PATH, label: '앱 로그', icon: ScrollText },
  ...NAV_SECTIONS.filter((section) => section.mobile === 'more'),
];

export function MorePage() {
  const isAdmin = useIsAdmin();

  return (
    <div>
      <PageHeader title="더보기" />
      {/* list-bleed: 줄의 hover 바탕만 바깥으로 펼치고 글자는 본문 글자선(h1)에 맞춘다. 묶음 사이(16px)는 줄 안 간격보다 넓어 묶음이 갈린다. */}
      {/* 한 열, 최대 560px다. 두 열이면 넓은 화면에서 왼쪽 열은 `앱 로그` 한 줄, 오른쪽 열은 다섯 줄이라 높이가 크게 어긋났다(2026-12-18). */}
      <div className="list-bleed grid max-w-140 grid-cols-1 gap-y-heading">
        {LINKS.map((link) => {
          const children = visibleChildren(link, isAdmin);
          return (
            <div key={link.to}>
              <Link to={link.to} className="flex items-center gap-3 rounded-md px-3 py-3 transition-colors hover:bg-surface-hover active:bg-surface-active">
                <link.icon size={18} className="text-text" />
                <h2 className="min-w-0 type-card-title text-text">{link.label}</h2>
                <ChevronRight className="ml-auto text-text-faint" />
              </Link>
              {/* 44px 줄(손가락 영역), 글자는 섹션 제목과 맞춘다(px-3 + 아이콘 18 + gap-3 = 42px). */}
              {children.length > 0 && (
                <ul aria-label={`${link.label} 하위 메뉴`}>
                  {children.map((c) => (
                    <li key={c.to}>
                      <Link to={c.to} className="flex h-11 items-center justify-between rounded-md pr-3 pl-10.5 type-control text-text-muted transition-colors hover:bg-surface-hover hover:text-text active:bg-surface-active">
                        {c.label}
                        <ChevronRight className="text-text-faint" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
