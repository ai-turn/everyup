// 알림 규칙·채널 폼의 공통 레이아웃 프리미티브.
//
// AlertRuleForm과 ChannelForm이 각자 같은 정의를 두고 있었다 — FormStep은 바이트 단위로
// 동일했고 Field는 ChannelForm 쪽만 error를 지원했다. 상위집합인 쪽을 정본으로 삼는다.
//
// alerts 밖에서 쓰는 곳이 생기면 그때 components/common으로 올린다.

import { cloneElement, isValidElement, type ReactNode } from 'react';
import { Button } from '../../../components/common';
import { Plus } from 'lucide-react';

/** 번호가 붙은 폼 단계. 카드 없이 제목 + 간격으로 나눈다(DESIGN.md §3.1). */
export function FormStep({ n, title, subtitle, children }: {
    n: number; title: string; subtitle?: string; children: ReactNode;
}) {
    return (
        <div>
            <div className="flex items-center gap-3 mb-heading">
                <span className="w-7 h-7 rounded-lg bg-accent-bg text-text flex items-center justify-center type-caption shrink-0">
                    {n}
                </span>
                <div>
                    <p className="type-label text-text">{title}</p>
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
    const { control, errorId, hintId } = describeControl(children, htmlFor, error, hint, required);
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
                {required && <span className="text-crit-text type-caption" aria-hidden="true">*</span>}
            </div>
            {control}
            {error && <p id={errorId} data-gap="intra" className="mt-intra type-body text-crit-text">{error}</p>}
            {hint && !error && <p id={hintId} data-gap="intra" className="mt-intra type-body text-text-muted">{hint}</p>}
        </div>
    );
}

/** 에러·힌트·필수 여부를 입력에 연결한다 — 자식이 htmlFor와 같은 id의 단일 컨트롤일 때만. */
function describeControl(children: ReactNode, htmlFor?: string, error?: string, hint?: string | null, required?: boolean) {
    const errorId = htmlFor && error ? `${htmlFor}-error` : undefined;
    const hintId = htmlFor && hint && !error ? `${htmlFor}-hint` : undefined;
    const control = htmlFor && isValidElement<Record<string, unknown>>(children) && children.props.id === htmlFor
        ? cloneElement(children, {
            'aria-describedby': errorId ?? hintId,
            'aria-invalid': error ? true : undefined,
            'aria-required': required || undefined,
        })
        : children;
    return { control, errorId, hintId };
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
        <details open={hasError || undefined}>
            <summary className="cursor-pointer type-label text-text">
                {title}
                {summary && <span className="ml-2 type-caption text-text-muted">{summary}</span>}
            </summary>
            <div className="mt-4 space-y-heading">{children}</div>
        </details>
    );
}
