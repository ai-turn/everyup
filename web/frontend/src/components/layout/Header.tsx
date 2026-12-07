import { Link } from 'react-router-dom';
import { BrandMark } from './BrandMark';
import { OPEN_PALETTE_EVENT } from './CommandPalette';
import { Search } from 'lucide-react';

// lg 미만의 상단 줄: 로고와 검색만 둔다. 알림·환경 설정은 하단 내비(알림, 더보기)가 맡는다 — 768~1023px에서 같은 목적지가 위아래 두 번 나왔다.
export function Header() {
    return (
        <header className="h-14 border-b border-border bg-surface shrink-0 z-nav relative">
          <div className="h-full flex items-center justify-between gap-4 px-4 sm:px-6">
            <Link to="/" className="flex h-11 shrink-0 items-center rounded-md">
                <BrandMark />
            </Link>
            <button
                type="button"
                onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))}
                aria-label="검색"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-hover hover:text-text active:bg-surface-active"
            >
                <Search />
            </button>
          </div>
        </header>
    );
}
