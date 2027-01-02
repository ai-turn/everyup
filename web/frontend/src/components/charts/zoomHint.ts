// 값 상자의 안내는 한 번 해 볼 때까지만 보인다. 저장할 수 없는 브라우저에서는 계속 보인다.
const once = (key: string) => ({
  mark: () => { try { localStorage.setItem(key, '1'); } catch { /* 안내가 남을 뿐이다 */ } },
  done: () => { try { return localStorage.getItem(key) !== null; } catch { return false; } },
});
const zoomed = once('everyup-chart-zoomed');
const pressed = once('everyup-chart-pressed');
export const markZoomed = zoomed.mark;
export const markPressed = pressed.mark;
/** 아직 해 보지 않은 것만 알린다. `pressable`은 누르면 시각을 고정하는 그래프다. */
export const plotHint = (pressable: boolean) => pressable && !pressed.done()
  ? (zoomed.done() ? '누르면 시각이 고정됩니다' : '누르면 시각이 고정되고, 끌면 확대됩니다')
  : zoomed.done() ? undefined : '끌면 확대됩니다';

/** 끌어서 확대할 수 있는 플롯 상자(`<div {...plotWindow(domain)}>`). 화면이 주소의 시간을 따르는 그래프에만 쓴다. */
export const plotWindow = ([from, to]: readonly [number, number]) => ({ 'data-plot': `${from},${to}` });
