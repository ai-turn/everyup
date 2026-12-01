import { createContext } from 'react';

/**
 * MainLayout의 본문 옆 자리. 밀기 패널(`FormSidePanel mode="push"`)이 여기에 portal로 그려져 본문과 나란히 선다(DESIGN.md §7).
 * 자리는 `display: contents`라 패널이 본문 줄의 flex 항목이 된다. MainLayout 밖(로그인 등)에서는 null이다.
 */
export const PanelSlotContext = createContext<HTMLElement | null>(null);
