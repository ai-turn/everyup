// 알림 규칙·채널 폼의 공통 레이아웃 프리미티브.
//
// AlertRuleForm과 ChannelForm이 각자 같은 정의를 두고 있었다 — FormStep은 바이트 단위로
// 동일했고 Field는 ChannelForm 쪽만 error를 지원했다. 상위집합인 쪽을 정본으로 삼는다.
//
// alerts 밖에서 쓰는 곳이 생기면 그때 components/common으로 올린다.

import { cloneElement, Fragment, isValidElement, useId, type ReactNode } from 'react';
import { Button } from '../../../components/common';
import { ChevronRight, Plus } from 'lucide-react';
import { STEP_NUMBER } from './alertStyles';

/** 번호가 붙은 폼 단계. 카드 없이 제목 + 간격으로 나눈다(DESIGN.md §3.1). */
export function FormStep({ n, title, subtitle, children, heading: Heading = 'h3' }: {
    n: number; title: string; subtitle?: string; children: ReactNode;
    /** 제목의 단계. 밀기 패널(제목 h2) 안이면 h3, 페이지(제목 h1) 바로 아래면 h2다. */
    heading?: 'h2' | 'h3';
}) {
    return (
        <div>
            {/* 번호는 제목 첫 줄에 맞춘다(items-start). 가운데 맞춤이면 부제가 있는 단계에서 원이 두 줄의 가운데로 내려갔다. */}
            <div className="flex items-start gap-3 mb-heading">
                {/* 단계 번호는 순서일 뿐이라 강조색을 싣지 않는다(설정 가이드의 번호와 같은 모양). */}
                <span className={STEP_NUMBER}>{n}</span>
                <div>
                    {/* 단계 제목은 그 안의 칸 이름(type-label)보다 한 단계 무겁다. */}
                    <Heading className="type-card-title text-text">{title}</Heading>
                    {subtitle && <p className="mt-intra type-body text-text-muted">{subtitle}</p>}
                </div>
            </div>
            {/* 필드 → 필드 16px(DESIGN.md §6 폼 리듬). 대화 상자의 space-y-4와 같은 값이다. */}
            <div className="space-y-heading">{children}</div>
        </div>
    );
}

/** 라벨 + 입력 + 에러/힌트 한 묶음. error가 있으면 hint는 숨긴다.
 *
 * `htmlFor`를 주면 `<label>`로, 없으면 `<span>`으로 렌더한다.
 * 자식이 단일 입력이 아니라 버튼 그리드(카테고리·심각도·채널타입)인 경우가 있어
 * 무조건 `<label>`을 쓰면 안 된다 — `<button>`은 labelable이라 라벨 클릭이 첫 버튼을
 * 눌러버리고, 연결할 컨트롤이 없는 `<label>`은 스크린리더에 아무것도 주지 못한다.
 * 그런 자리는 `<span>` 캡션이 맞고, 그룹 자체에 `role="group"` + `aria-label`을 단다. */
export function Field({ label, hint, required, children, error, htmlFor }: {
    label: string; hint?: string | null; required?: boolean; error?: string;
    children: ReactNode; htmlFor?: string;
}) {
    const LabelTag = htmlFor ? 'label' : 'span';
    const fallbackId = useId();
    const { control, errorId, hintId } = describeControl(children, htmlFor ?? fallbackId, htmlFor, error, hint, required);
    return (
        <div>
            {/* 라벨 → 컨트롤 8px, 컨트롤 → 도움말·오류 4px(같은 자리라 오류가 떠도 아래 글이 움직이지 않는다). DESIGN.md §6 */}
            <div data-gap-after="label" className="mb-label flex items-center gap-1">
                <LabelTag
                    {...(htmlFor ? { htmlFor } : {})}
                    className="type-label text-text-muted"
                >
                    {label}
                </LabelTag>
                {/* 필수 표시는 오류 전부터 장애 빨강을 깔지 않는다(DESIGN.md §6). 화면 낭독기에는 입력의 aria-required가 말한다. */}
                {required && <span className="text-text-muted type-caption" aria-hidden="true">*</span>}
            </div>
            {control}
            {error && <p id={errorId} data-gap="intra" className="mt-intra type-body text-crit-text">{error}</p>}
            {hint && !error && <p id={hintId} data-gap="intra" className="mt-intra type-body text-text-muted">{hint}</p>}
        </div>
    );
}

/**
 * 오류·도움말·필수 여부를 컨트롤에 잇는다. 오류·도움말 id는 htmlFor가 없어도 늘 만든다.
 * - htmlFor가 있으면 같은 id를 가진 자식 하나(입력, Select, 또는 id를 받아 넘기는 감싸개)에 잇는다.
 * - htmlFor가 없으면 자식이 묶음(`role="group"`·`radiogroup`)일 때 그 묶음에 잇는다(채널 유형, 대상 체크 목록, 요일).
 * 자식이 이미 가진 aria-describedby는 지우지 않고 뒤에 붙이고, 값이 없는 키는 넘기지 않는다: undefined를 넘기면
 * 자식의 aria-invalid(Input의 invalid)를 덮어써 지웠다.
 */
function describeControl(children: ReactNode, idBase: string, htmlFor?: string, error?: string, hint?: string | null, required?: boolean) {
    const errorId = error ? `${idBase}-error` : undefined;
    const hintId = hint && !error ? `${idBase}-hint` : undefined;
    if (!isValidElement<Record<string, unknown>>(children) || children.type === Fragment) return { control: children, errorId, hintId };
    const { id, role } = children.props;
    const isGroup = typeof role === 'string' && role.endsWith('group');
    if (htmlFor ? id !== htmlFor : !isGroup) return { control: children, errorId, hintId };
    const own = children.props['aria-describedby'];
    const describedBy = [typeof own === 'string' ? own : undefined, errorId ?? hintId].filter(Boolean).join(' ');
    const extra: Record<string, unknown> = {};
    if (describedBy) extra['aria-describedby'] = describedBy;
    if (error) extra['aria-invalid'] = true;
    if (required && (!isGroup || role === 'radiogroup')) extra['aria-required'] = true;
    return { control: cloneElement(children, extra), errorId, hintId };
}

/** 폼 제출 바. 순서·라벨은 DESIGN.md §7 — [취소][주 액션], 생성=추가 / 편집=저장. */
export function FormActions({ formId, isEdit, isSubmitting, disabled, onCancel }: {
    formId: string; isEdit: boolean; isSubmitting: boolean; disabled?: boolean; onCancel: () => void;
}) {
    return (
        <div className="flex items-center gap-2 shrink-0">
            <Button type="button" variant="secondary" onClick={onCancel}>
                취소
            </Button>
            <Button type="submit" form={formId} disabled={disabled} loading={isSubmitting}>
                {!isEdit && <Plus />}
                {isEdit ? '저장' : '추가'}
            </Button>
        </div>
    );
}

/**
 * 자주 바꾸지 않는 설정을 접어 둔다(DESIGN.md "자주 바꾸지 않는 설정은 접는다"). 요약에 지금 값을 보이고, 안에 오류가 있으면 펼친다.
 * 알림 채널 폼(비밀 헤더·연결 보안)과 알림 규칙 폼(반복 알림)이 쓴다.
 */
export function Advanced({ title, summary, hasError, children }: { title: string; summary: string; hasError: boolean; children: ReactNode }) {
    return (
        <details open={hasError || undefined} className="group">
            {/* 브라우저 기본 표식 대신 Lucide 꺾쇠 하나로 연다/닫는다를 말한다(설정 가이드와 같은 아이콘). */}
            <summary className="flex cursor-pointer list-none items-center gap-1.5 type-label text-text [&::-webkit-details-marker]:hidden">
                <ChevronRight className="shrink-0 text-text-muted transition-transform group-open:rotate-90" />
                {title}
                {summary && <span className="ml-2 type-caption text-text-muted">{summary}</span>}
            </summary>
            <div className="mt-4 space-y-heading">{children}</div>
        </details>
    );
}
