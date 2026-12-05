import { useEffect, useRef, type ComponentProps } from 'react';
import { Toaster, useToasterStore } from 'react-hot-toast';
import { useMediaQuery } from '../../hooks/useMediaQuery';

// popover의 기본 모양(가운데, 테두리, 바탕)을 지운다. 크기 0이고 넘침을 보이게 두어 안의 fixed 토스트가 화면 기준으로 선다.
const POPOVER_RESET = { inset: 0, margin: 0, width: 0, height: 0, overflow: 'visible', border: 0, padding: 0, background: 'transparent' } as const;

/**
 * 토스트는 겹침 순서의 맨 위다(DESIGN.md §7). 네이티브 모달 <dialog>는 z-index와 상관없이 브라우저의 맨 위 층(top layer)에
 * 그려져, 그 안에서 저장에 실패해도 오류 토스트가 대화 상자와 배경 뒤에 숨었다. 그래서 토스트 묶음을 popover로 같은 맨 위 층에
 * 올리고, 새 토스트가 뜰 때마다 다시 열어 그 사이 열린 대화 상자보다 위에 둔다(맨 위 층은 연 순서대로 쌓인다).
 * ponytail: 토스트가 떠 있는 동안 새로 연 대화 상자는 그 토스트를 덮는다. 다음 토스트부터 다시 위로 온다.
 */
export function ToastLayer(props: ComponentProps<typeof Toaster>) {
  const layer = useRef<HTMLDivElement>(null);
  // 자리는 주 조작이 없는 곳이다(DESIGN.md §7 토스트). 주 액션은 언제나 오른쪽 끝(머리말, 대화 상자·패널 바닥, 고정 제출 바)이라
  // 넓은 화면은 본문 왼쪽 아래(사이드바 w-58 다음), 하단 내비가 있는 lg 미만은 위 가운데다. 오른쪽 위는 머리말의 주 버튼을 덮었다.
  const wide = useMediaQuery('(min-width: 1024px)');
  const { toasts } = useToasterStore();
  const shown = toasts.filter((toast) => toast.visible).map((toast) => toast.id).join();
  // 늘 열어 둔다. 닫힌 popover(display: none) 안에서 뜬 토스트는 높이를 0으로 재서 보이지 않는다(react-hot-toast는 잰 높이가 있어야 그린다).
  useEffect(() => {
    const element = layer.current;
    if (!element || typeof element.showPopover !== 'function') return;
    if (element.matches(':popover-open')) element.hidePopover();
    element.showPopover();
  }, [shown]);

  return (
    <div ref={layer} popover="manual" className="z-toast" style={POPOVER_RESET}>
      <Toaster position={wide ? 'bottom-left' : 'top-center'} containerClassName="lg:!left-[calc(14.5rem+1rem)]" {...props} />
    </div>
  );
}
