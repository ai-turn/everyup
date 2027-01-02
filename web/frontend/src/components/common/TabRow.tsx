import { useContext, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { useBreakpoint } from '../../hooks/useMediaQuery';
import { TabSlotContext } from './tabSlot';
import { TimeRangePicker } from './TimeRangePicker';
import type { GlobalTimeRange } from './timeRange';

/**
 * 탭 줄(DESIGN.md §4.6): 왼쪽에 탭, 오른쪽 끝에 열린 탭의 조작(기간, 추가). 서버·앱·컨테이너 페이지가 같이 쓴다.
 * 한 줄에 들어가지 않으면 조작이 탭 아래 오른쪽으로 내려가고, 비어 있으면 높이가 없다.
 */
export function TabRow({ tabs, label, slotRef, children }: {
  tabs: ReactNode;
  /** 조작 자리의 이름. */
  label: string;
  /** 패널이 TabAction으로 조작을 그리는 화면. */
  slotRef?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 max-w-full">{tabs}</div>
      <div ref={slotRef} role="group" aria-label={label} className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2 empty:hidden max-sm:w-full">{children}</div>
    </div>
  );
}

/** 패널의 조작을 탭 줄의 오른쪽 끝에 그린다. 자리가 아직 없으면 그리지 않는다. */
export function TabAction({ children }: { children: ReactNode }) {
  const slot = useContext(TabSlotContext);
  return slot ? createPortal(children, slot) : null;
}

/** 서버 상세의 기간 고르기(DESIGN.md §4.16). 넓은 화면은 탭 줄의 오른쪽 끝, 좁은 화면(lg 미만)은 부른 자리다. */
export function TabRangePicker(props: { value?: GlobalTimeRange; long?: boolean }) {
  const desktop = useBreakpoint('lg');
  return desktop ? <TabAction><TimeRangePicker {...props} size="sm" /></TabAction> : <TimeRangePicker {...props} />;
}
