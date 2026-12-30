import React from 'react';
import { createPortal } from 'react-dom';
import { useBreakpoint } from '../../hooks/useMediaQuery';
import { useHeaderActionSlot } from '../../contexts/BreadcrumbContext';
import { ContainerName } from './ContainerName';
import { ControlDefaultsContext } from './controlSize';

interface PageHeaderProps {
    title: string;
    /** 컨테이너의 제목: 프로젝트를 흐리게 그린다(ContainerName). */
    container?: boolean;
    subtitle?: string;
    /** 제목이 가리키는 대상의 메타데이터. 헤더 띠 안, 설명 아래. 상세 화면은 `DetailMeta`를 쓴다. */
    meta?: React.ReactNode;
    /** 넓은 화면에서 제목·메타데이터 우측에 놓을 대상 제어와 요약. */
    aside?: React.ReactNode;
    /**
     * 상세 화면의 대상 조작(새로고침, 설정, 편집, 파괴). 제목 줄 오른쪽에 두고 제목과 세로 가운데를 맞춘다.
     * 조작만 담은 줄을 머리말 아래에 따로 두지 않는다(DESIGN.md §4.1 액션 앵커) — 본문 위에 빈 줄이 하나 더 생겼다.
     */
    actions?: React.ReactNode;
    children?: React.ReactNode;
    /** 조작을 제목과 같은 줄에 둔다(상세·전체 로그). 메뉴 첫 화면(`menu`)은 늘 그렇다. */
    compactActions?: boolean;
    /**
     * 메뉴 첫 화면(DESIGN.md §3.4, G안). 제목 줄은 h1 + 개수 + 오른쪽 주 액션(children) 한 줄이다. 갱신 상태(meta)는
     * 데스크톱에서 `AppHeader` 오른쪽으로 옮긴다. 모바일은 `AppHeader`가 없어 제목 아래에 그린다.
     */
    menu?: boolean;
    /**
     * 제목 뒤의 개수(`사용자 4명`). 한 목록이 화면의 전부이고 그 수를 말하는 곳이 따로 없는 화면만 준다(서버는 상태 탭이 개수를 말한다).
     * 검색·필터·페이지 나누기 전의 목록 전체 개수다. `null`은 아직 모르는 개수다: 숫자 자리만 비운다.
     */
    count?: number | null;
    /** 개수의 단위(사용자 `명`, 그 밖 `개`). 숫자에 붙여 쓴다(DESIGN.md §3.4). */
    countUnit?: '명' | '개';
    /** 제목 옆의 흐린 짧은 요약(채널 수정 화면의 채널 이름). 제목 이름에는 들어가지 않는다. */
    titleNote?: string;
}

// 제목 줄의 주 액션은 primary(`서버 추가`, 강조색 채움)다. 넓은 화면에서는 32px.
const DESKTOP_HEADER = { size: 'sm' } as const;
const MOBILE_MENU = {} as const;

export function PageHeader({ title, container = false, subtitle, meta, aside, actions, children, compactActions = false, menu = false, count, countUnit = '개', titleNote }: PageHeaderProps) {
    const desktop = useBreakpoint('lg');
    const slot = useHeaderActionSlot();
    const headerSlot = menu && desktop ? slot : null;
    const inlineChildren = !children ? undefined
        // 제목 줄의 조작(메뉴 첫 화면, compactActions)은 넓은 화면에서 32px로 제목 줄 높이와 같다.
        : menu || compactActions ? <ControlDefaultsContext.Provider value={desktop ? DESKTOP_HEADER : MOBILE_MENU}>{children}</ControlDefaultsContext.Provider> : children;
    // meta 안의 조작(개요의 새로고침)도 children과 같이 모바일에서 테두리 버튼이 기본이다.
    const inlineMeta = headerSlot || !meta ? undefined
        : menu ? <ControlDefaultsContext.Provider value={MOBILE_MENU}>{meta}</ControlDefaultsContext.Provider> : meta;

    const inlineRow = compactActions || menu;
    // 제목은 말줄임하지 않는다: 긴 서버 이름이 320px에서 `staging-…`로 잘려 키보드·터치로는 되찾을 길이 없었다(2026-12-05 점검).
    const titleClass = 'min-w-0 wrap-anywhere type-page-title text-text';
    // 개수는 제목 옆의 흐린 `4명`이다. 단위가 없던 `사용자 4`는 무엇의 수인지 읽히지 않았다(2026-12-18). 접근성 이름은 `사용자 4명`.
    const heading = count === undefined || count === null ? (container ? <ContainerName name={title} wrap /> : title)
        : <>{title} <span className="type-body tracking-normal tabular-nums text-text-faint">{count.toLocaleString()}{countUnit}</span></>;

    return (
        <>
            {headerSlot && meta && createPortal(<ControlDefaultsContext.Provider value={DESKTOP_HEADER}>{meta}</ControlDefaultsContext.Provider>, headerSlot)}
            <div className={`mb-6 ${aside ? 'flex flex-col gap-item xl:flex-row xl:items-start xl:gap-group' : ''}`}>
                {/* 제목·부제 → 아래 메타 줄 8px(label). */}
                <div className="min-w-0 flex-1 space-y-label">
                <div>
                    {/* 제목 줄에 조작이 있으면 줄 높이를 제목 높이(36px)로 두고 가운데를 맞춘다: 조작의 유무나 자리와 상관없이 제목이 같은 자리에 선다. aside는 넓은 화면에서
                        제목 옆 위쪽에 붙으므로 같은 높이의 줄을 두어 첫 조작 줄과 가운데가 맞게 한다(32px 제목 + 40px 조작은 4px 어긋났다). */}
                    {/* 메뉴 첫 화면(모바일)은 조작이 제목 줄 오른쪽이고, 자리가 없으면 다음 줄 오른쪽으로 접힌다(DESIGN.md §3.4). */}
                    <div className={menu ? 'flex flex-wrap items-center justify-between gap-x-3 gap-y-2'
                        : compactActions ? 'flex items-start justify-between gap-3'
                        : actions ? 'flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-2'
                        : aside ? 'xl:flex xl:min-h-10 xl:items-center' : ''}>
                        {/* 제목 옆 요약은 제목과 같은 기준선에 선다(가운데 맞춤이면 13px 글자가 24px 제목보다 4px 위에 떴다). */}
                        {titleNote
                            ? <div className={`flex min-w-0 flex-wrap items-baseline gap-x-3 ${inlineRow ? 'mr-auto' : ''}`}>
                                <h1 className={titleClass}>{heading}</h1>
                                <span className="type-body tabular-nums text-text-faint">{titleNote}</span>
                            </div>
                            : <h1 className={titleClass}>{heading}</h1>}
                        {/* compactActions는 제목이 여러 줄이어도 조작을 첫 줄 가운데에 둔다: 제목 줄 높이(36px) 상자 안에서 가운데를 맞춘다.
                            터치 화면의 44px 버튼은 그 상자 위아래로 4px씩 나온다. */}
                        {inlineRow && inlineChildren && <div className={`ml-auto flex shrink-0 items-center gap-2 ${compactActions && !menu ? 'h-9' : ''}`}>{inlineChildren}</div>}
                        {/* 상세의 조작은 넓은 화면에서 32px(G안 테두리 버튼). */}
                        {actions && <div className="ml-auto flex flex-wrap items-center justify-end gap-2"><ControlDefaultsContext.Provider value={desktop ? DESKTOP_HEADER : MOBILE_MENU}>{actions}</ControlDefaultsContext.Provider></div>}
                    </div>
                    {(subtitle || (!inlineRow && inlineChildren)) && (
                        // 부제와 오른쪽 조작은 위쪽을 맞춘다. 가운데 맞춤이면 부제가 버튼 높이만큼 내려가 제목 → 부제 간격이 4px보다 벌어졌다.
                        <div className="mt-intra flex flex-col gap-heading md:flex-row md:items-start">
                            {subtitle && <p className="min-w-0 type-body text-text-muted max-w-2xl">{subtitle}</p>}
                            {!inlineRow && inlineChildren && (
                                <div className="flex w-full flex-col gap-label sm:flex-row sm:flex-wrap sm:items-center md:ml-auto md:w-auto md:shrink-0 md:justify-end">
                                    {inlineChildren}
                                </div>
                            )}
                        </div>
                    )}
                </div>
                    {inlineMeta}
                </div>
                {aside && <div className="min-w-0 space-y-heading xl:max-w-[max(24rem,calc(100%_-_36rem))] xl:shrink-0">{aside}</div>}
            </div>
        </>
    );
}

/**
 * 넓은 화면 상단 줄 오른쪽 자리(AppHeader)에 그린다. 좁은 화면이나 자리가 아직 없으면 그리지 않는다.
 * 그 자리의 조작은 메뉴 첫 화면처럼 32px이다. 포털은 그려지는 곳이 아니라 만든 곳의 크기 문맥을 받아서,
 * 서버·대상 상세의 새로고침만 40px로 그려졌다(2026-12-18 데스크톱 점검).
 */
export function HeaderSlot({ children }: { children: React.ReactNode }) {
    const desktop = useBreakpoint('lg');
    const slot = useHeaderActionSlot();
    return desktop && slot ? createPortal(<ControlDefaultsContext.Provider value={DESKTOP_HEADER}>{children}</ControlDefaultsContext.Provider>, slot) : null;
}
