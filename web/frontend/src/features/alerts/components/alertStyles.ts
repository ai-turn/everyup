// 알림 폼의 모양 상수. 컴포넌트 파일은 컴포넌트만 export해야 fast refresh가 동작해서 따로 둔다.

/** 단계·설정 순서 번호. 폼 단계와 설정 가이드가 같은 모양을 쓴다. */
export const STEP_NUMBER = 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-hover type-caption tabular-nums text-text';

/**
 * 고르는 카드·칩(채널 유형, 규칙 카테고리·지표·심각도, 채널 토글)의 한 가지 모양. 테두리 두께는 고르기 전후가 같아 글자가 움직이지 않고,
 * 선택은 강조색 테두리와 틴트, `aria-pressed`(또는 라디오의 checked)가 함께 말한다. 강제 색상 모드에서는 Highlight 테두리가 남는다.
 */
export const choiceClass = (selected: boolean) => `border rounded-lg transition-colors ${selected
    ? 'border-accent bg-accent-bg text-text forced-colors:border-[Highlight]'
    : 'border-border text-text-muted hover:border-border-strong hover:text-text'}`;

/** 표 머리 칸(DESIGN.md §4.5, ResourceTable과 같다). 규칙·이력·채널 표가 각자 `py-3 text-text-muted`를 조합해 공용 표와 달랐다. */
export const HEAD_CELL = 'px-4 pt-2.5 pb-2 text-left type-label-sm text-text-faint';
/** 숫자·시간·작업 열의 머리 칸. 정렬을 덧붙이지 않고 따로 둔다(text-left와 text-right가 한 칸에 겹치지 않게). */
export const HEAD_CELL_END = 'px-4 pt-2.5 pb-2 text-right type-label-sm text-text-faint';
