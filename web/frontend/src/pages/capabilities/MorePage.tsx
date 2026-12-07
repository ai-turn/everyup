import { Link } from 'react-router-dom';
import { PageHeader } from '../../components/common';
import { NAV_SECTIONS, visibleChildren, type NavSection, type NavTarget } from '../../components/layout/navSections';
import { useIsAdmin } from '../../contexts/AuthContext';
import { ALL_LOGS_PATH } from '../../features/servers/serverPaths';
import { ChevronRight, ScrollText } from 'lucide-react';

// 모바일 셸(Header + BottomNavMobile)에서 사이드바를 대신한다 — 하단 내비에 없는 섹션은 전부 여기 나온다.
// 전체 로그는 사이드바에 없는 서버 섹션의 화면이라(설계 6.6) 모바일에서는 여기서 들어간다.
// 섹션의 하위 페이지(환경 설정의 점검 시간·사용자 등)는 사이드바처럼 카드 아래에 들여 쓴다.
const LINKS: (NavTarget & Pick<NavSection, 'description' | 'children'>)[] = [
  { to: ALL_LOGS_PATH, label: '전체 로그', icon: ScrollText, description: '모든 서버의 로그 요약과 패턴을 봅니다.' },
  ...NAV_SECTIONS.filter((section) => section.mobile === 'more'),
];

export function MorePage() {
  const isAdmin = useIsAdmin();

  return (
    <div>
      <PageHeader title="더보기" />
      {/* list-bleed: 줄의 hover 바탕만 바깥으로 펼치고 글자는 본문 글자선(h1)에 맞춘다. 묶음 사이(16px)는 줄 안 간격보다 넓어 묶음이 갈린다. */}
      <div className="list-bleed grid grid-cols-1 gap-x-tile gap-y-heading sm:grid-cols-2">
        {LINKS.map((link) => {
          const children = visibleChildren(link, isAdmin);
          return (
            <div key={link.to}>
              <Link to={link.to} className="flex items-center gap-3 rounded-md px-3 py-3 transition-colors hover:bg-surface-hover active:bg-surface-active">
                <link.icon size={20} className="text-text" />
                <div className="min-w-0">
                  <h2 className="type-card-title text-text">{link.label}</h2>
                  {link.description && <p className="mt-intra type-body text-pretty text-text-muted">{link.description}</p>}
                </div>
                <ChevronRight className="ml-auto text-text-faint" />
              </Link>
              {/* 44px 줄(손가락 영역), 글자는 섹션 제목과 맞춘다(px-3 + 아이콘 20 + gap-3 = 44px). */}
              {children.length > 0 && (
                <ul aria-label={`${link.label} 하위 메뉴`}>
                  {children.map((c) => (
                    <li key={c.to}>
                      <Link to={c.to} className="flex h-11 items-center justify-between rounded-md pr-3 pl-11 type-control text-text-muted transition-colors hover:bg-surface-hover hover:text-text active:bg-surface-active">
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
