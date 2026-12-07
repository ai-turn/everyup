import type { ReactNode } from 'react';

interface ListToolbarProps {
  search: ReactNode;
  children?: ReactNode;
  inline?: boolean;
}

export function ListToolbar({ search, children, inline = false }: ListToolbarProps) {
  return (
    // 툴바 → 목록 24px(group)은 부모(page-stack)가 갖는다(DESIGN.md §3.7 부모가 간격을 정한다).
    // 가로 배치는 툴바가 놓인 폭(@container)으로 정한다: 밀기 패널·사이드바가 폭을 나눠 쓴다. 검색창은 320px까지 늘고 224px까지 줄어,
    // 고정 320px일 때 필터 칩 하나만 다음 줄로 떨어지던 것을 막는다.
    <div className="@container">
    <div className={`flex gap-lead ${inline ? 'items-start' : 'flex-col @xl:flex-row @xl:flex-wrap @xl:items-start'}`}>
      <div className={inline ? 'min-w-0 flex-1 @xl:max-w-80' : 'w-full min-w-0 @xl:w-auto @xl:min-w-56 @xl:max-w-80 @xl:flex-1'}>{search}</div>
      {children && <div className={`flex min-w-0 flex-wrap items-center gap-lead ${inline ? 'ml-auto shrink-0' : 'flex-1'}`}>{children}</div>}
    </div>
    </div>
  );
}
