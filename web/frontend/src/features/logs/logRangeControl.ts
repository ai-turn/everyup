import { createContext } from 'react';

/**
 * 앱·컨테이너 페이지의 태블릿(sm 이상 lg 미만) 로그 탭은 기간을 필터 줄의 `실시간` 바로 앞에 둔다.
 * 넓은 화면은 탭 줄의 오른쪽 끝, 휴대폰은 머리말이다. 사이의 탭 패널을 거치지 않으려고 context다.
 */
export const LogRangeControl = createContext(false);
