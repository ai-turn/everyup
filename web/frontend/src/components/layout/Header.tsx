import { Link, useLocation } from 'react-router-dom';
import logo from '../../assets/logo.webp';
import { useIsMobile } from '../../hooks/useMediaQuery';
import { OPEN_PALETTE_EVENT } from './CommandPalette';
import { Bell, Search, Settings } from 'lucide-react';

export function Header() {
    const isMobile = useIsMobile();
    const location = useLocation();

    const isAlertsActive = location.pathname.startsWith('/alerts');
    const isSettingsActive = location.pathname.startsWith('/settings');

    const iconLinkCls = (active: boolean) =>
        `w-11 h-11 flex items-center justify-center rounded-lg transition-colors ${
            active
                ? 'text-text bg-accent-bg'
                : 'text-text-muted hover:bg-surface-hover hover:text-text'
        }`;

    return (
        <header className="h-14 lg:h-16 border-b border-border bg-surface shrink-0 transition-colors duration-200 z-nav relative">
          <div className="h-full max-w-320 mx-auto flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            {/* Left: Logo */}
            <Link to="/" className="flex items-center gap-2 group shrink-0 z-raised">
                <div className="flex items-center justify-center h-12 w-12 overflow-hidden">
                    <img src={logo} alt="" className="h-full w-full object-contain" />
                </div>
                <div className="flex flex-col">
                    <span className="text-lg font-bold text-text tracking-tight leading-none group-hover:text-text transition-colors">EveryUp</span>
                </div>
            </Link>

            {/* Right: Actions */}
            <div className="flex items-center gap-2 lg:gap-3 z-raised shrink-0">
                <button
                    type="button"
                    onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))}
                    aria-label="검색"
                    className="flex h-11 w-11 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text"
                >
                    <Search />
                </button>
                {/* Icon buttons */}
                <div className="flex items-center gap-1">
                    {!isMobile && (
                        <>
                            <Link to="/alerts?tab=history" aria-label="알림 발송 이력" className={iconLinkCls(isAlertsActive)}>
                                <Bell />
                            </Link>
                            <Link to="/settings" aria-label="환경 설정" className={iconLinkCls(isSettingsActive)}>
                                <Settings />
                            </Link>
                        </>
                    )}
                </div>
            </div>
          </div>
        </header>
    );
}
