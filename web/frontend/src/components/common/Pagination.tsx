import { ChevronLeft, ChevronRight } from 'lucide-react';
import { SELECTED_CELL } from './selectedCell';
// Page controls only — the "N건 중 x–y" summary stays with the caller, whose
// wording and i18n namespace differ per page.

interface PaginationProps {
  /** 1-based. */
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  previousLabel?: string;
  nextLabel?: string;
  /** 페이지 이동 랜드마크의 이름. 한 화면에 둘 이상이면 서로 다르게 준다. */
  ariaLabel?: string;
}

// Pages to render: first, last, current±1, with null for ellipsis gaps.
function pageItems(current: number, totalPages: number): (number | null)[] {
  const pages = new Set([1, totalPages, current - 1, current, current + 1]);
  const sorted = [...pages].filter(p => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const items: (number | null)[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) items.push(null);
    items.push(p);
    prev = p;
  }
  return items;
}

// 모바일은 44px 터치 타깃, sm 이상은 촘촘하게.
// 첫 쪽과 마지막 쪽에서는 disabled 대신 aria-disabled를 쓴다. 막 누른 버튼이 disabled가 되면 브라우저가 포커스를 본문으로 떨어뜨린다.
// 비활성은 흐린 글자뿐이고 hover·누름이 없다(DESIGN.md §4.1 비활성). 모서리는 버튼과 같은 rounded-control(10px)이다.
const STEP = 'flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-control border border-border text-sm';

const stepClass = (off: boolean) => `${STEP} ${off ? 'cursor-not-allowed text-text-faint' : 'text-text-muted hover:bg-surface-hover active:bg-surface-active'}`;

export function Pagination({
  page,
  totalPages,
  onChange,
  previousLabel = '이전',
  nextLabel = '다음',
  ariaLabel = '페이지 이동',
}: PaginationProps) {
  return (
    <nav aria-label={ariaLabel} className="flex items-center gap-1">
      <button type="button" onClick={() => page > 1 && onChange(page - 1)} aria-disabled={page <= 1} className={stepClass(page <= 1)} aria-label={previousLabel}>
        <ChevronLeft />
      </button>
      {pageItems(page, totalPages).map((p, i) =>
        p === null ? (
          <span key={`gap-${i}`} className="px-1 text-sm text-text-faint">…</span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            aria-current={p === page ? 'page' : undefined}
            // 현재 페이지는 세그먼트 선택 칸과 같은 모양이다(채움 + 3:1 안쪽 선, 강제 색상에서는 Highlight). 채움만으로는 hover와 같았다.
            className={`flex h-11 min-w-11 sm:h-8 sm:min-w-8 items-center justify-center rounded-control px-1 type-label-sm ${
              p === page
                ? `cursor-default ${SELECTED_CELL}`
                : 'border border-border text-text-muted hover:bg-surface-hover active:bg-surface-active'
            }`}
          >
            {p}
          </button>
        ),
      )}
      <button type="button" onClick={() => page < totalPages && onChange(page + 1)} aria-disabled={page >= totalPages} className={stepClass(page >= totalPages)} aria-label={nextLabel}>
        <ChevronRight />
      </button>
    </nav>
  );
}
