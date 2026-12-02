import { useEffect, useRef } from 'react';
import type { BlockerFunction } from 'react-router-dom';
import { LeaveGuardDialog } from '../components/common/LeaveGuardDialog';

/**
 * 저장하지 않은 입력이 있는 동안 화면을 떠나려 하면 확인한다(DESIGN.md §6 "저장하지 않은 입력").
 * 앱 안의 이동(링크, navigate, 브라우저 뒤로·앞으로)은 확인 대화 상자로, 새로 고침·탭 닫기는 브라우저의 beforeunload로 막는다.
 * 주소(경로나 쿼리)가 그대로인 이동은 막지 않는다. `allow`가 true를 돌려주는 이동도 지나간다.
 *
 * 저장에 성공한 뒤 곧바로 이동하거나 사용자가 직접 닫을 때는 이동 전에 `release()`를 부른다. 같은 틱의 이동은 아직 dirty인
 * 렌더를 보기 때문이다. 다시 깨끗해지면(`dirty=false`) 풀림도 되돌아간다.
 */
export function useLeaveGuard(dirty: boolean, allow?: BlockerFunction) {
  const released = useRef(false);
  useEffect(() => { if (!dirty) released.current = false; }, [dirty]);
  return {
    // 라우터는 막는 함수를 하나만 쓴다(마지막에 등록한 것). 그래서 입력이 남은 동안에만 등록한다.
    dialog: dirty ? <LeaveGuardDialog released={released} allow={allow} /> : null,
    release: () => { released.current = true; },
  };
}
