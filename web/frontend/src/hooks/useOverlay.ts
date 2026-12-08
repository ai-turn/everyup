import { useEffect, useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { restoreFocus } from './useModalDialog';

/* 오버레이 배경(scrim) — 역할별 2단.
 *
 * 농도가 Material Design 3(32%)이나 shadcn(80%)과 다른 이유는 **blur를 같이 걸기 때문**이다.
 * scrim만 쓰는 시스템은 배경을 읽지 못하게 하려고 60~80%가 필요하지만, backdrop-blur가
 * 판독을 이미 막으므로 scrim은 명도만 낮추면 된다 — 그 구간이 30~40%다.
 *
 * 색은 테마마다 tokens.css의 --scrim이다(다크 계열은 더 짙다). 패널은 그보다 옅게 쓴다. */

/** 배경만 패널이 미끄러져 들어오는 시간(220ms) 동안 옅게 들어온다. 배경을 칠한 상자가 패널을 품기도 하므로
 *  불투명도가 아니라 바탕색과 흐림만 바꾼다(패널 글자는 처음부터 또렷하다). */
const SCRIM_FADE = 'transition-[background-color,backdrop-filter] duration-220 ease-out starting:bg-transparent starting:backdrop-blur-none';

/** 모달·다이얼로그 — 배경과 무관한 작업이라 맥락을 끊는다. */
export const SCRIM_MODAL = `bg-scrim backdrop-blur-sm ${SCRIM_FADE}`;

/** 사이드패널·팔레트 — 배경 목록을 보면서 상세를 확인하는 맥락이라 옅게. */
export const SCRIM_PANEL = `bg-scrim/70 backdrop-blur-sm ${SCRIM_FADE}`;

/** 네이티브 `<dialog>`의 ::backdrop용 — SCRIM_MODAL과 같은 값이다.
 *  유틸리티마다 `backdrop:` 접두가 필요하고 Tailwind JIT는 런타임 조합을 못 읽어서
 *  문자열을 따로 둔다. 값을 바꿀 때 위와 함께 고칠 것. */
export const SCRIM_MODAL_DIALOG = 'backdrop:bg-scrim backdrop:backdrop-blur-sm';

/** 네이티브 `<dialog>`인 명령 팔레트의 ::backdrop용 — SCRIM_PANEL과 같은 농도다. */
export const SCRIM_PANEL_DIALOG = 'backdrop:bg-scrim/70 backdrop:backdrop-blur-sm';

// 배경 클릭으로 닫기: 누르기(pointerdown)와 클릭이 모두 배경일 때만 닫는다. 클릭 이벤트는 누른 곳과 뗀 곳의 공통 조상에서 나므로,
// 창 안에서 글자를 끌어 선택하다 바깥에서 떼면 배경(=<dialog> 자신, 또는 패널을 감싼 바깥 상자)이 클릭된 것으로 보였다.
// 포인터는 한 번에 하나만 누르므로 마지막으로 배경에서 누른 요소 하나만 기억한다.
let pressedBackdrop: EventTarget | null = null;
/** `<dialog>`나 패널 바깥 상자에 펼쳐 넣는다: `<dialog {...backdropDismiss(dismiss)}>`. */
export function backdropDismiss(dismiss: () => void) {
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      pressedBackdrop = event.target === event.currentTarget ? event.currentTarget : null;
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      const pressed = pressedBackdrop === event.currentTarget;
      pressedBackdrop = null;
      if (pressed && event.target === event.currentTarget) dismiss();
    },
  };
}

// 오버레이(모달·사이드패널·팔레트)의 ESC 닫기.
// 이전엔 FormSidePanel/TracePanel/CommandPalette가 각자 같은 effect를 복사해 두고
// ApiKeyModal·InstrumentationOverrideModal은 아예 빠져 있었다.
//
// ponytail: 스크롤 잠금은 넣지 않았다. 이 앱은 body가 아니라 MainLayout 내부 컨테이너가
// 스크롤하는 구조라 body overflow를 잠가도 효과가 없고, 실제 스크롤 누출은 재현되지 않았다.
// 누출이 확인되면 그때 잠글 대상(내부 스크롤러)을 정해서 추가할 것.
/**
 * Gives non-native overlays the minimum modal keyboard behaviour: Escape,
 * focus entry, focus trapping, and returning focus to the trigger. Native
 * dialogs already provide this, but using the hook there is harmless.
 */
export function useOverlay(
  open: boolean,
  onClose: () => void,
  overlayRef?: RefObject<HTMLElement | null>,
  /**
   * false면 비모달이다(밀기 패널, DESIGN.md §7): 옆 본문을 계속 쓰므로 Tab을 가두지 않고,
   * Escape는 포커스가 이 층 안에 있을 때만 닫는다. 포커스 진입과 복귀는 같다.
   */
  { modal = true }: { modal?: boolean } = {},
) {
  // 부르는 쪽은 그릴 때마다 새 onClose를 넘기고, 밀기 패널은 폭에 따라 modal이 바뀐다. 둘을 deps에 두면
  // 입력할 때마다 effect가 다시 돌며 포커스를 첫 칸으로 끌어갔다(설명 칸에 친 글자가 이름 칸에 들어감). ref로 읽는다.
  const onCloseRef = useRef(onClose);
  const modalRef = useRef(modal);
  useEffect(() => { onCloseRef.current = onClose; modalRef.current = modal; });

  // 포커스 진입은 열 때 한 번, 복귀는 닫을 때 한 번이다.
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    const focusFirst = () => {
      const overlay = overlayRef?.current;
      if (!overlay) return;
      // 폼은 닫기 버튼이 아니라 첫 입력에서 시작하도록 `data-autofocus`로 고를 수 있다.
      const first = overlay.querySelector<HTMLElement>('[data-autofocus]') ?? overlay.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      (first ?? overlay).focus();
    };
    const focusTimer = window.setTimeout(focusFirst, 0);

    const onKey = (e: KeyboardEvent) => {
      // 안쪽 층(열린 Select, 툴팁, 그 위의 대화 상자)이 이미 처리한 키다. Escape로 목록만 닫으려다 패널까지 닫혔다.
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (!modalRef.current && !(e.target instanceof Node && overlayRef?.current?.contains(e.target))) return;
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (!modalRef.current || e.key !== 'Tab' || !overlayRef?.current) return;

      const focusable = Array.from(overlayRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => !element.hasAttribute('hidden'));
      if (focusable.length === 0) {
        e.preventDefault();
        overlayRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      restoreFocus(previouslyFocused);
    };
  }, [open, overlayRef]);
}
