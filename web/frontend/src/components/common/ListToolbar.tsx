import { useId, useState, type ReactNode } from 'react';
import { ListFilter } from 'lucide-react';
import { Button } from './Button';

interface ListToolbarProps {
  search: ReactNode;
  children?: ReactNode;
  inline?: boolean;
  /**
   * 좁은 폭(@xl 미만)에서 선택 상자를 검색 옆 `필터` 버튼 아래로 접는다(감사 로그와 같다, DESIGN.md §4.12).
   * 값은 기본값이 아닌 필터 수다: 접혀 있어도 걸러진 목록임을 안다. 접은 선택 상자는 `w-full @xl:w-36`처럼 좁은 폭에서 칸을 채운다.
   */
  foldActiveCount?: number;
}

export function ListToolbar({ search, children, inline = false, foldActiveCount }: ListToolbarProps) {
  const fold = foldActiveCount !== undefined && !inline;
  const [open, setOpen] = useState(false);
  const foldId = useId();
  return (
    // 툴바 → 목록 24px(group)은 부모(page-stack)가 갖는다(DESIGN.md §3.7 부모가 간격을 정한다).
    // 가로 배치는 툴바가 놓인 폭(@container)으로 정한다: 밀기 패널·사이드바가 폭을 나눠 쓴다. 검색창은 320px까지 늘고 224px까지 줄어,
    // 고정 320px일 때 필터 칩 하나만 다음 줄로 떨어지던 것을 막는다. 필터의 기준 폭은 제 내용(flex-auto)이다: 0이면 검색창이 먼저 320px을
    // 차지해 768px에서 셋째 선택 상자가 다음 줄로 떨어졌다. 224px로 줄여도 모자라면 필터 묶음이 통째로 다음 줄에 선다.
    <div className="@container">
    <div className={`flex ${fold ? 'gap-label @xl:gap-lead' : 'gap-lead'} ${inline ? 'items-start' : 'flex-col @xl:flex-row @xl:flex-wrap @xl:items-start'}`}>
      <div className={inline ? 'min-w-0 flex-1 @xl:max-w-80' : 'w-full min-w-0 @xl:w-auto @xl:min-w-56 @xl:max-w-80 @xl:flex-[99_1_0%]'}>
        {fold ? (
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">{search}</div>
            <Button variant="secondary" className="shrink-0 aria-expanded:bg-surface-hover @xl:hidden" aria-expanded={open} aria-controls={foldId} onClick={() => setOpen((value) => !value)}>
              <ListFilter />필터{foldActiveCount > 0 && <span className="tabular-nums text-text-muted">{foldActiveCount}<span className="sr-only">개 적용</span></span>}
            </Button>
          </div>
        ) : search}
      </div>
      {children && (
        <div id={fold ? foldId : undefined} className={fold
          ? `${open ? 'grid' : 'hidden'} min-w-0 grid-cols-2 gap-2 @xl:flex @xl:flex-auto @xl:flex-wrap @xl:items-center @xl:gap-lead`
          : `flex min-w-0 flex-wrap items-center gap-lead ${inline ? 'ml-auto shrink-0' : '@xl:flex-auto'}`}>
          {children}
        </div>
      )}
    </div>
    </div>
  );
}
