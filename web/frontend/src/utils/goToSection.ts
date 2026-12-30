/** 떨어진 구역으로 내려가고 포커스도 옮긴다. 대상에는 `tabIndex={-1}`과 `scroll-mt-5`를 둔다. 링크로 막 연 화면은 `instant`로 바로 그 자리에서 시작한다. */
export function goToSection(target: HTMLElement | null | undefined, instant = false) {
  target?.scrollIntoView({ behavior: instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  target?.focus({ preventScroll: true });
}
