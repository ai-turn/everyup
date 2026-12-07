import { useContext, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './IconButton';
import { useOverlay, SCRIM_PANEL } from '../../hooks/useOverlay';
import { DismissGuardContext, type DismissGuard } from '../../hooks/useLeaveGuard';
import { useBreakpoint } from '../../hooks/useMediaQuery';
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

// 화면 가장자리에 닿는 패널의 안전 영역(노치, 홈 표시줄). 간격 토큰이 아니라 기기 값이라 style로 준다(env()는 데스크톱에서 0).
// ponytail: index.css에 safe-area 유틸리티가 생기면 그것으로 바꾼다.
const SAFE_SHEET = { paddingTop: 'env(safe-area-inset-top, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)', paddingLeft: 'env(safe-area-inset-left, 0px)' };
const SAFE_FOOTER = { paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' };

/** 본문 스크롤 아래에 더 있는가. 있으면 본문 아래 가장자리를 흐려 더 내릴 수 있음을 알린다(패널 바닥줄의 선만으로는 끝처럼 보였다). */
function useMoreBelow(ref: RefObject<HTMLElement | null>) {
    const [more, setMore] = useState(false);
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const check = () => setMore(element.scrollTop + element.clientHeight < element.scrollHeight - 1);
        check();
        element.addEventListener('scroll', check, { passive: true });
        const observer = new ResizeObserver(check);
        observer.observe(element);
        if (element.firstElementChild) observer.observe(element.firstElementChild);
        return () => {
            element.removeEventListener('scroll', check);
            observer.disconnect();
        };
    }, [ref]);
    return more;
}

/**
 * 모달 패널이 열린 동안 본문(`#main-content`)을 inert로 둔다. aria-modal만으로는 일부 화면 낭독기가 뒤의 목록을 계속 읽었다.
 * 셸 전체를 막지 않는다: 명령 팔레트는 패널 위에서 열려 고를 수 있어야 하고(DESIGN.md §7 겹침 순서), 토스트도 눌려야 한다.
 */
function useInertMain(active: boolean) {
    useEffect(() => {
        const main = document.getElementById('main-content');
        if (!active || !main || main.inert) return;
        main.inert = true;
        return () => { main.inert = false; };
    }, [active]);
}

/** 스크림·Escape로 닫는 함수와, 안쪽 폼이 확인을 걸어 둘 자리. */
function useDismiss(onClose: () => void, onDismiss?: () => void) {
    const guardRef = useRef<DismissGuard>(null);
    const dismiss = onDismiss ?? (() => (guardRef.current ? guardRef.current(onClose) : onClose()));
    return { guardRef, dismiss };
}

function PanelChrome({ titleId, title, onClose, footer, children, guardRef, push = false }: Omit<FormSidePanelProps, 'open' | 'mode' | 'onDismiss'> & { titleId: string; guardRef: RefObject<DismissGuard | null>; push?: boolean }) {
    const bodyRef = useRef<HTMLDivElement>(null);
    const more = useMoreBelow(bodyRef);
    return (
        <DismissGuardContext.Provider value={guardRef}>
            {/* 밀기 패널의 머리 줄은 옆 상단 바(AppHeader)와 같은 52px이라 두 줄의 아래 선이 이어진다. */}
            <div className={`flex-none flex items-center gap-3 px-5 border-b border-border ${push ? 'h-16 xl:h-13' : 'h-16'}`}>
                <h2 id={titleId} className="flex-1 min-w-0 truncate type-card-title text-text">{title}</h2>
                {/* 아이콘의 X가 글자 열의 오른쪽 끝(20px)에 서도록 버튼의 안쪽 여백만큼 당긴다. */}
                <IconButton icon={X} label="닫기" tone="quiet" onClick={onClose} className="-mr-3" />
            </div>

            <div ref={bodyRef} data-scroll-y data-more={more || undefined}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 data-more:[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]">
                {/* 밀기 패널이 전면 시트가 되면 넓은 태블릿에서 한 줄이 끝없이 길어진다. 패널 폭(560px)까지만 쓴다. */}
                <div className={push ? 'max-w-140' : undefined}>{children}</div>
            </div>

            {/* 휴대폰 홈 표시줄(safe area) 위에 버튼을 둔다. 데스크톱에서는 0이다. */}
            <div className="flex-none flex items-center justify-end gap-2 px-5 pt-3 border-t border-border" style={SAFE_FOOTER}>
                {footer}
            </div>
        </DismissGuardContext.Provider>
    );
}

// 밀기 패널: MainLayout의 본문 옆 자리(PanelSlotContext)에 portal로 그린다. xl(80rem) 이상에서는 폭 560px으로 바로 서서 본문을 밀고,
// 본문은 계속 쓸 수 있다(스크롤, 필터, 행 읽기). 그래서 비모달이다: Tab을 가두지 않고, Escape는 포커스가 패널 안에 있을 때만 닫는다.
// 열면 첫 컨트롤로 포커스가 들어오고 닫으면 연 버튼으로 돌아간다. xl 미만은 전면 시트(모달)다: lg(1024~1279px)에서 밀면 사이드바와
// 패널 사이에 목록이 232px만 남아 잘렸다. 폭을 0 → 560px로 늘리는 전환은 두지 않는다. 표가 매 프레임 다시 접혔다(DESIGN.md §7).
function PushPanel({ open, title, onClose, onDismiss, footer, children }: Omit<FormSidePanelProps, 'mode'>) {
    const slot = useContext(PanelSlotContext);
    const panelRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const pushes = useBreakpoint('xl');
    // 본문의 inert를 포커스 복귀(useOverlay)보다 먼저 푼다: 닫을 때 정리는 선언 순서로 돌아, 거꾸로면 연 버튼이 아직 inert라 포커스가 사라졌다.
    useInertMain(open && !pushes);
    const { guardRef, dismiss } = useDismiss(onClose, onDismiss);
    useOverlay(open, dismiss, panelRef, { modal: !pushes });

    if (!open || !slot) return null;

    return createPortal(
        <div
            ref={panelRef}
            // react-doctor-disable-next-line prefer-html-dialog
            role="dialog"
            aria-modal={pushes ? undefined : true}
            aria-labelledby={titleId}
            tabIndex={-1}
            // 전면 시트는 노치·홈 표시줄을 피한다(index.html의 viewport-fit=cover). 밀기 패널은 본문 옆이라 필요 없다.
            style={pushes ? undefined : SAFE_SHEET}
            className="fixed inset-0 z-overlay flex flex-col bg-surface xl:static xl:z-auto xl:w-140 xl:flex-none xl:border-l xl:border-border"
        >
            <PanelChrome titleId={titleId} title={title} onClose={onClose} footer={footer} guardRef={guardRef} push>{children}</PanelChrome>
        </div>,
        slot,
    );
}

// 로그/API의 TracePanel과 같은 우측 슬라이드 오버레이 — 폼 전용으로 하단 액션 바가 고정된다.
// 키보드: useOverlay가 첫 컨트롤로 포커스를 옮기고, Tab을 패널 안에 가두고, Escape로 닫고, 닫으면 연 버튼으로 돌려준다.
// 스크림 클릭은 마우스용 지름길이고 키보드 대응은 Escape다. 본문(page-stack) 안에서 그리면 그 간격 규칙을 물려받아 body로 옮긴다.
function OverlayPanel({ open, title, onClose, onDismiss, footer, children }: Omit<FormSidePanelProps, 'mode'>) {
    const panelRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    useInertMain(open);
    const { guardRef, dismiss } = useDismiss(onClose, onDismiss);
    useOverlay(open, dismiss, panelRef);

    if (!open) return null;

    return createPortal(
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
                style={SAFE_SHEET}
                className="fixed inset-y-0 right-0 w-full sm:w-[560px] lg:w-[820px] xl:w-[980px] bg-surface border-l border-border shadow-lg flex flex-col animate-slide-in-right"
            >
                <PanelChrome titleId={titleId} title={title} onClose={onClose} footer={footer} guardRef={guardRef}>{children}</PanelChrome>
            </div>
        </div>,
        document.body,
    );
}
