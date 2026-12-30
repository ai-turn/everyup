/** 같은 화면의 떨어진 구역으로 내려가고 포커스도 옮긴다. 대상에는 `tabIndex={-1}`과 `scroll-mt-5`를 둔다. */
export function goToSection(target: HTMLElement | null | undefined) {
  target?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  target?.focus({ preventScroll: true });
}
