import type { ReactNode } from 'react';
import { useIsAdmin } from '../../contexts/AuthContext';
import { ViewerLockContext } from './controlSize';

// 누구에게 요청할지까지 말한다(서버의 READ_ONLY 오류 문구와 같은 말).
const READ_ONLY_REASON = '읽기 전용 계정으로는 변경할 수 없습니다. 관리자에게 요청하세요.';

/**
 * 상세 머리말의 주 조작(수정, 일시 중지, 서버 설정)처럼 "없으면 고장으로 보이는" 자리에만 쓴다. 읽기 전용 계정에게는 그대로 보이되
 * 꺼지고, 올리거나 Tab으로 닿으면 이유가 보인다(목업 "읽기 전용 화면" B안). 추가 버튼·행 메뉴는 숨긴다(AdminOnly, OverflowMenu).
 * 안의 `Button`·`IconButton`(또는 `ViewerLockContext`를 읽는 조작)이 스스로 `aria-disabled`가 된다: 버튼 자신이 Tab 지점이자 이름이고
 * 이유는 그 버튼의 툴팁이다. 예전에는 fieldset으로 끄고 이름 없는 span을 Tab 지점으로 두어, 낭독기가 이름 없는 칸에 멈췄다.
 */
export function ViewerLock({ children }: { children: ReactNode }) {
  const reason = useIsAdmin() ? undefined : READ_ONLY_REASON;
  return <ViewerLockContext.Provider value={reason}>{children}</ViewerLockContext.Provider>;
}
