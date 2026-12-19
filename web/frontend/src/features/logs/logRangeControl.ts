import { createContext } from 'react';
import type { GlobalTimeRange } from '../../components/common';

/**
 * 서버 로그 탭은 기간을 범위 줄이 아니라 로그 필터 줄의 `실시간` 바로 앞에 둔다(레벨 · 검색 · 기간 · 실시간). 시간 조작이 두 줄로 갈라졌었다.
 * 앱·컨테이너 상세는 기간이 상단 줄에 있어 주지 않는다. 사이의 AppTabPanel을 거치지 않으려고 context다.
 */
export const LogRangeControl = createContext<((range: GlobalTimeRange) => void) | null>(null);
