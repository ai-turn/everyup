import { createContext } from 'react';

/**
 * 크기·variant를 정하지 않은 Button·ButtonLink·ListViewToggle의 기본값. `PageHeader`(메뉴 첫 화면, `compactActions`,
 * 상세의 `actions`)와 `DetailMeta`가 채운다:
 * - 넓은 화면(lg 이상)의 제목 줄·상단 바 조작: sm(32px). 제목 줄 높이(32px)와 같아 버튼이 줄을 키우지 않는다.
 * - 좁은 화면의 조작: 비워 둔다(터치 높이 md 44px 유지).
 * variant는 지금 아무 곳도 채우지 않는다. 빈 상태(EmptyState)의 버튼·다이얼로그는 이 Context 밖이다.
 */
export const ControlDefaultsContext = createContext<{ size?: 'sm' | 'md'; variant?: 'secondary' }>({});

/**
 * 감싼 `ViewerLock`이 잠갔으면 그 이유(읽기 전용 계정). `Button`·`IconButton`이 읽어 `aria-disabled`가 되고 툴팁으로 이유를 보인다.
 * 컴포넌트 파일은 컴포넌트만 export해야 fast refresh가 동작해서 여기에 둔다.
 */
export const ViewerLockContext = createContext<string | undefined>(undefined);
