import { useEffect, type RefObject } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router-dom';
import type { LeaveCopy } from '../../hooks/useLeaveGuard';
import { ConfirmDialog } from './ConfirmDialog';

/** 입력이 남은 동안만 그려지는 가드(useLeaveGuard가 그린다). 막힌 이동을 확인하고, 새로 고침·탭 닫기는 beforeunload로 막는다. */
export function LeaveGuardDialog({ released, allow, copy }: { released: RefObject<boolean>; allow?: BlockerFunction; copy?: LeaveCopy }) {
  const blocker = useBlocker((args) => {
    const { currentLocation: from, nextLocation: to } = args;
    if (released.current || (from.pathname === to.pathname && from.search === to.search)) return false;
    return !allow?.(args);
  });
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  return (
    <ConfirmDialog isOpen={blocker.state === 'blocked'} onClose={() => blocker.reset?.()} onConfirm={() => blocker.proceed?.()}
      title="입력한 내용을 버릴까요?" message="이 화면을 떠나면 지금 입력한 내용이 사라집니다."
      confirmLabel="버리고 이동" cancelLabel="계속 입력" {...copy} />
  );
}
