import { createContext, useContext, useEffect, useRef, useState, type RefObject } from 'react';
import type { BlockerFunction } from 'react-router-dom';
import { LeaveGuardDialog } from '../components/common/LeaveGuardDialog';
import { ConfirmDialog } from '../components/common/ConfirmDialog';

/** 바뀐 입력이 있을 때 닫기를 물어볼 함수. 없으면 바로 닫는다. */
export type DismissGuard = (close: () => void) => void;
/**
 * 폼을 품은 층(FormSidePanel)이 내려 준다. 안쪽 폼의 useLeaveGuard가 여기에 자신을 걸어 두면,
 * 층은 스크림 클릭·Escape 때 그 폼에 먼저 묻는다. 폼이 층 바깥(같은 컴포넌트)에 있으면 `leave.dismiss`를 직접 쓴다.
 */
export const DismissGuardContext = createContext<RefObject<DismissGuard | null> | null>(null);

/** 같은 화면의 같은 탭 안에서 쿼리만 바뀌는 이동(기간, 필터). 탭 본문에 있는 폼은 그대로 남으므로 묻지 않는다(`allow`에 넘긴다). */
export const withinTab: BlockerFunction = ({ currentLocation: from, nextLocation: to }) =>
  from.pathname === to.pathname && new URLSearchParams(from.search).get('tab') === new URLSearchParams(to.search).get('tab');

/** 확인 창에서 화면마다 다른 문구. 넘기지 않으면 입력 폼의 말이다. 제목과 확정 버튼은 어디서나 같다. */
export interface LeaveCopy { message: string; cancelLabel: string }

/**
 * 저장하지 않은 입력이 있는 동안 화면을 떠나려 하면 확인한다(DESIGN.md §6 "저장하지 않은 입력").
 * 앱 안의 이동(링크, navigate, 브라우저 뒤로·앞으로)은 확인 대화 상자로, 새로 고침·탭 닫기는 브라우저의 beforeunload로 막는다.
 * 주소(경로나 쿼리)가 그대로인 이동은 막지 않는다. `allow`가 true를 돌려주는 이동도 지나간다.
 *
 * 층(패널·대화 상자)을 머리의 ×·Escape·스크림 클릭으로 닫을 때도 묻는다(`dismiss`). 세 길은 결과가 같아야 한다:
 * ×만 바로 닫으면 같은 패널이 닫는 길에 따라 입력을 잃었다. 바닥의 `취소`는 저장하지 않는다는 뜻이 이름에 있어 묻지 않는다.
 *
 * 저장에 성공한 뒤 곧바로 이동하거나 사용자가 직접 닫을 때는 이동 전에 `release()`를 부른다. 같은 틱의 이동은 아직 dirty인
 * 렌더를 보기 때문이다. 다시 깨끗해지면(`dirty=false`) 풀림도 되돌아간다.
 */
export function useLeaveGuard(dirty: boolean, allow?: BlockerFunction, copy?: LeaveCopy) {
  const released = useRef(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  useEffect(() => { if (!dirty) released.current = false; }, [dirty]);

  const dismiss = (close: () => void) => {
    if (!dirty) close();
    else setPending(() => close);
  };
  const guardRef = useContext(DismissGuardContext);
  const dismissRef = useRef(dismiss);
  useEffect(() => { dismissRef.current = dismiss; });
  useEffect(() => {
    if (!guardRef) return;
    const ask = (close: () => void) => dismissRef.current(close);
    guardRef.current = ask;
    return () => { if (guardRef.current === ask) guardRef.current = null; };
  }, [guardRef]);

  return {
    dialog: (
      <>
        {/* 라우터는 막는 함수를 하나만 쓴다(마지막에 등록한 것). 그래서 입력이 남은 동안에만 등록한다. */}
        {dirty && <LeaveGuardDialog released={released} allow={allow} copy={copy} />}
        <ConfirmDialog isOpen={pending !== null} onClose={() => setPending(null)}
          onConfirm={() => { released.current = true; setPending(null); pending?.(); }}
          title="저장하지 않고 닫을까요?" message="입력한 내용이 사라집니다."
          confirmLabel="저장하지 않고 닫기" cancelLabel="계속 작성" {...copy} />
      </>
    ),
    release: () => { released.current = true; },
    dismiss,
  };
}
