import { ReactNode, useId, useRef } from 'react';
import { IconButton } from '../../../components/common';
import { useOverlay, SCRIM_PANEL } from '../../../hooks/useOverlay';
import { X } from 'lucide-react';

interface FormSidePanelProps {
    open: boolean;
    title: string;
    onClose: () => void;
    /** Bottom action bar (cancel/submit) — submit targets the form via form="…". */
    footer: ReactNode;
    children: ReactNode;
}

// 로그/API의 TracePanel과 같은 우측 슬라이드 오버레이 — 폼 전용으로 하단 액션 바가 고정된다.
// 키보드: useOverlay가 첫 컨트롤로 포커스를 옮기고, Tab을 패널 안에 가두고, Escape로 닫고, 닫으면 연 버튼으로 돌려준다.
// 스크림 클릭은 마우스용 지름길이고 키보드 대응은 Escape다.
export function FormSidePanel({ open, title, onClose, footer, children }: FormSidePanelProps) {
    const panelRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    useOverlay(open, onClose, panelRef);

    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50">
            <div className={`absolute inset-0 ${SCRIM_PANEL}`} aria-hidden="true" onClick={onClose} />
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
                <div className="flex-none flex items-center gap-3 px-5 h-16 border-b border-border">
                    <h2 id={titleId} className="flex-1 min-w-0 truncate type-card-title text-text">{title}</h2>
                    <IconButton icon={X} label="닫기" tone="quiet" onClick={onClose} />
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

                <div className="flex-none flex items-center justify-end gap-2 px-5 py-3 border-t border-border">
                    {footer}
                </div>
            </div>
        </div>
    );
}
