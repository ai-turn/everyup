import { createContext } from 'react';

/** 탭 줄 오른쪽 끝의 조작 자리(TabRow의 slotRef). 패널이 TabAction으로 여기에 그린다. 컴포넌트 파일은 컴포넌트만 export한다. */
export const TabSlotContext = createContext<HTMLElement | null>(null);
