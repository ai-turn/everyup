import { ReactNode, useContext, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './IconButton';
import { useOverlay, SCRIM_PANEL } from '../../hooks/useOverlay';
import { DismissGuardContext, type DismissGuard } from '../../hooks/useLeaveGuard';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { PanelSlotContext } from '../../contexts/PanelSlotContext';
import { X } from 'lucide-react';

interface FormSidePanelProps {
    open: boolean;
    title: string;
    /** 닫기 버튼. 묻지 않고 바로 닫는다. */
    onClose: () => void;
    /**
     * 스크림 클릭·Escape. 바뀐 입력이 있으면 먼저 물어야 한다(DESIGN.md §6). 안쪽 폼의 useLeaveGuard는 알아서 걸리므로,
     * 폼의 가드가 패널 바깥(패널을 그리는 컴포넌트)에 있을 때만 `() => leave.dismiss(close)`를 넘긴다.
     */
    onDismiss?: () => void;
    /** Bottom action bar (cancel/submit) — submit targets the form via form="…". */
    footer: ReactNode;
    children: ReactNode;
    /**
     * overlay(기본): 스크림 위에 뜨는 모달 패널. 집중해서 채우는 여러 단계 폼(알림 규칙).
     * push: 본문 옆에 서서 본문을 밀어 줄이는 비모달 패널. 폼을 채우는 동안 목록이 반응하는 것을 봐야 할 때(서버 추가).
     * 언제 무엇을 쓰는지는 DESIGN.md §7.
     */
    mode?: 'overlay' | 'push';
}

export function FormSidePanel({ mode = 'overlay', ...props }: FormSidePanelProps) {
    return mode === 'push' ? <PushPanel {...props} /> : <OverlayPanel {...props} />;
}

/** 스크림·Escape로 닫는 함수와, 안쪽 폼이 확인을 걸어 둘 자리. */
function useDismiss(onClose: () => void, onDismiss?: () => void) {
    const guardRef = useRef<DismissGuard>(null);
    const dismiss = onDismiss ?? (() => (guardRef.current ? guardRef.current(onClose) : onClose()));
    return { guardRef, dismiss };
}

function PanelChrome({ titleId, title, onClose, footer, children, guardRef }: Omit<FormSidePanelProps, 'open' | 'mode' | 'onDismiss'> & { titleId: string; guardRef: RefObject<DismissGuard | null> }) {
    return (
        <DismissGuardContext.Provider value={guardRef}>
            <div className="flex-none flex items-center gap-3 px-5 h-16 border-b border-border">
                <h2 id={titleId} className="flex-1 min-w-0 truncate type-card-title text-text">{title}</h2>
                <IconButton icon={X} label="닫기" tone="quiet" onClick={onClose} />
            </div>

            <div data-scroll-y className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>

            <div className="flex-none flex items-center justify-end gap-2 px-5 py-3 border-t border-border">
                {footer}
            </div>
        </DismissGuardContext.Provider>
    );
}

/** 밀기 패널의 폭(560px)과 여닫는 시간. 본문은 flex로 그만큼 줄어든다. */
const PUSH_MS = 220;

// 밀기 패널: MainLayout의 본문 옆 자리(PanelSlotContext)에 portal로 그린다. lg 이상에서는 폭이 0 → 560px로 220ms 동안 바뀌며
// 본문을 밀고, 본문은 계속 쓸 수 있다(스크롤, 필터, 행 읽기). 그래서 비모달이다: Tab을 가두지 않고, Escape는 포커스가 패널 안에
// 있을 때만 닫는다. 열면 첫 컨트롤로 포커스가 들어오고 닫으면 연 버튼으로 돌아간다. lg 미만은 기존 전면 시트(모달)다.
function PushPanel({ open, title, onClose, onDismiss, footer, children }: Omit<FormSidePanelProps, 'mode'>) {
    const slot = useContext(PanelSlotContext);
    const panelRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const desktop = useMediaQuery('(min-width: 64rem)');
    // 닫을 때도 폭이 줄어드는 동안은 그린다.
    const [rendered, setRendered] = useState(open);
    if (open && !rendered) setRendered(true);
    useEffect(() => {
        if (open || !rendered) return;
        const timer = window.setTimeout(() => setRendered(false), desktop ? PUSH_MS : 0);
        return () => window.clearTimeout(timer);
    }, [open, rendered, desktop]);
    const { guardRef, dismiss } = useDismiss(onClose, onDismiss);
    useOverlay(open, dismiss, panelRef, { modal: !desktop });

    if (!rendered || !slot) return null;

    return createPortal(
        <div
            ref={panelRef}
            // react-doctor-disable-next-line prefer-html-dialog
            role="dialog"
            aria-modal={desktop ? undefined : true}
            aria-labelledby={titleId}
            tabIndex={-1}
            inert={!open || undefined}
            className={`fixed inset-0 z-overlay flex flex-col bg-surface max-lg:animate-slide-in-right lg:static lg:z-auto lg:flex-none lg:overflow-hidden lg:transition-[width] lg:duration-220 lg:ease-[cubic-bezier(.25,.46,.45,.94)] motion-reduce:transition-none ${
                open ? 'lg:w-140 lg:border-l lg:border-border lg:starting:w-0' : 'lg:w-0'
            }`}
        >
            {/* 안쪽은 폭을 고정한다. 바깥 폭이 바뀌는 동안 글자가 다시 접히지 않는다. */}
            <div className="flex min-h-0 flex-1 flex-col lg:w-140">
                <PanelChrome titleId={titleId} title={title} onClose={onClose} footer={footer} guardRef={guardRef}>{children}</PanelChrome>
            </div>
        </div>,
        slot,
    );
}

// 로그/API의 TracePanel과 같은 우측 슬라이드 오버레이 — 폼 전용으로 하단 액션 바가 고정된다.
// 키보드: useOverlay가 첫 컨트롤로 포커스를 옮기고, Tab을 패널 안에 가두고, Escape로 닫고, 닫으면 연 버튼으로 돌려준다.
// 스크림 클릭은 마우스용 지름길이고 키보드 대응은 Escape다.
function OverlayPanel({ open, title, onClose, onDismiss, footer, children }: Omit<FormSidePanelProps, 'mode'>) {
    const panelRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const { guardRef, dismiss } = useDismiss(onClose, onDismiss);
    useOverlay(open, dismiss, panelRef);

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-overlay">
            <div className={`absolute inset-0 ${SCRIM_PANEL}`} aria-hidden="true" onClick={dismiss} />
            <div
                ref={panelRef}
                // 네이티브 <dialog>의 showModal()은 패널을 top layer로 올려 오른쪽 위 토스트(저장 실패 안내)를
                // 불투명한 패널 뒤로 숨긴다. 포커스 가두기·Escape·포커스 복귀는 useOverlay가 한다.
                // react-doctor-disable-next-line prefer-html-dialog
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className="fixed inset-y-0 right-0 w-full sm:w-[560px] lg:w-[820px] xl:w-[980px] bg-surface border-l border-border shadow-lg flex flex-col animate-slide-in-right"
            >
                <PanelChrome titleId={titleId} title={title} onClose={onClose} footer={footer} guardRef={guardRef}>{children}</PanelChrome>
            </div>
        </div>
    );
}
