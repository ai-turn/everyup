import { createContext } from 'react';

/**
 * 앱·컨테이너 페이지의 데스크톱 로그 탭은 기간을 필터 줄의 `실시간` 바로 앞에 둔다.
 * 휴대폰에서는 기존 범위 줄에 기간을 둔다. 사이의 탭 패널을 거치지 않으려고 context다.
 */
export const LogRangeControl = createContext(false);
