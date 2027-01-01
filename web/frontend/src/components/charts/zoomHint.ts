// `끌면 확대됩니다`는 한 번 끌어 볼 때까지만 보인다. 저장할 수 없는 브라우저에서는 계속 보인다.
const KEY = 'everyup-chart-zoomed';
export const markZoomed = () => { try { localStorage.setItem(KEY, '1'); } catch { /* 안내가 남을 뿐이다 */ } };
export const hasZoomed = () => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } };

/** 끌어서 확대할 수 있는 플롯 상자(`<div {...plotWindow(domain)}>`). 화면이 주소의 시간을 따르는 그래프에만 쓴다. */
export const plotWindow = ([from, to]: readonly [number, number]) => ({ 'data-plot': `${from},${to}` });
