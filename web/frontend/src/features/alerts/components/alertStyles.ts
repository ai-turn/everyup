// 알림 폼의 모양 상수. 컴포넌트 파일은 컴포넌트만 export해야 fast refresh가 동작해서 따로 둔다.
import { SELECTED_CELL } from '../../../components/common/selectedCell';

/** 단계·설정 순서 번호. 폼 단계와 설정 가이드가 같은 모양을 쓴다. */
export const STEP_NUMBER = 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-hover type-caption tabular-nums text-text';

/**
 * 고르는 카드·칩의 높이는 입력·선택 상자와 같은 한 단계(넓은 화면 40px, 터치 44px)다. 카테고리 46·지표 38·심각도 42px로 제각각이던 것을
 * 여기 한 곳에서 맞춘다(2026-12-18 데스크톱 점검). 글자가 줄을 바꾸는 채널 이름은 min-h라 늘어난다.
 */
const CHOICE_SIZE = 'flex items-center gap-2 min-h-11 sm:min-h-10 px-3 py-1.5';

/**
 * 고르는 카드·칩(채널 유형, 규칙 카테고리·지표·심각도, 채널 토글)의 한 가지 모양. 테두리는 안쪽 선이라 고르기 전후에 크기가 같고 글자가 움직이지 않는다.
 * 선택은 올라온 면 + 3:1 선(SELECTED_CELL, 강조색이 아니다, DESIGN.md §1.4)과 `aria-pressed`(또는 라디오의 checked)가 함께 말한다.
 * 강제 색상 모드에서는 SELECTED_CELL의 Highlight가 남는다.
 */
export const choiceClass = (selected: boolean) => `${CHOICE_SIZE} forced-colors:border rounded-control transition-colors ${selected
    ? SELECTED_CELL
    : 'inset-ring inset-ring-border text-text-muted hover:inset-ring-border-strong hover:text-text'}`;
