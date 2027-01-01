import { useEffect, useRef } from 'react';
import { lengthLabel, pastRange, zoomRange } from '../common/timeRange';
import { useTimeRange } from '../../hooks/useTimeRange';
import { formatClock, formatDateTimeRange } from '../../utils/incidentFormat';
import { markZoomed } from './zoomHint';

const PLOT = '[data-plot*=","]';
/** 이만큼(px) 움직여야 끈 것이다. 그보다 짧으면 누른 것이라 구간 고르기가 그대로 동작한다. */
const SLOP = 5;

interface Plot { el: HTMLElement; left: number; top: number; width: number; height: number; window: [number, number] }

/** 플롯 상자의 자리(요소 기준 px)와 시간. recharts가 그림을 자르는 사각형이 플롯의 자리다. */
function measure(el: HTMLElement): Plot | null {
  const svg = el.querySelector('.recharts-wrapper > svg');
  const clip = svg?.querySelector('clipPath rect');
  if (!svg || !clip) return null;
  const [outer, inner] = [el.getBoundingClientRect(), svg.getBoundingClientRect()];
  const at = (name: string) => Number(clip.getAttribute(name));
  const [from, to] = el.dataset.plot!.split(',').map(Number);
  return { el, left: inner.left - outer.left + at('x'), top: inner.top - outer.top + at('y'), width: at('width'), height: at('height'), window: [from, to] };
}

/**
 * 그래프를 끌어서 확대한다(DESIGN.md §4.16). `data-plot="시작,끝"`(`plotWindow`)이 있는 모든 그래프에서 동작하고, 셸에 하나만 둔다.
 * 끄는 동안 띠를 DOM에 직접 그린다: React와 recharts는 다시 그리지 않아 띠가 마우스를 바로 따라온다.
 * 손가락은 스크롤이 먼저라 마우스와 펜에서만 된다. 키보드는 달력(TimeRangePicker)에서 같은 일을 한다.
 */
export function TimeZoom() {
  const { setRange } = useTimeRange();
  const apply = useRef(setRange);
  useEffect(() => { apply.current = setRange; });

  useEffect(() => {
    let drag: { plot: Plot; x: number; start: number; now: number; pointer: number; bands: { plot: Plot; band: HTMLElement }[]; label?: HTMLElement } | null = null;
    const root = document.documentElement;

    const timeAt = ({ el, left, width, window: [from, to] }: Plot, x: number) => {
      const fraction = (x - el.getBoundingClientRect().left - left) / width;
      return from + Math.min(1, Math.max(0, fraction)) * (to - from);
    };

    const begin = () => {
      const { plot, pointer } = drag!;
      // 포인터를 문서가 잡으면 그래프는 움직임을 받지 않는다. 값 상자가 사라지고, 끄는 동안 그래프를 다시 그리지 않는다.
      root.setPointerCapture(pointer);
      root.dataset.zooming = '';
      getSelection()?.removeAllRanges();
      const scope = plot.el.closest('dialog') ?? document;
      const others = [...scope.querySelectorAll<HTMLElement>(PLOT)].filter((el) => el !== plot.el && el.offsetParent).flatMap((el) => measure(el) ?? []);
      drag!.bands = [plot, ...others].map((each) => {
        const band = document.createElement('div');
        band.className = `pointer-events-none absolute z-raised ${each === plot ? 'bg-text/10 shadow-[inset_0_0_0_1px_var(--control-border)]' : 'bg-text/6'}`;
        band.dataset.zoomBand = each === plot ? 'main' : '';
        band.style.top = `${each.top}px`;
        band.style.height = `${each.height}px`;
        each.el.append(band);
        return { plot: each, band };
      });
      const label = document.createElement('div');
      label.className = 'pointer-events-none absolute z-raised whitespace-nowrap rounded-lg surface-float px-2.5 py-1.5 type-label tabular-nums text-text';
      label.style.top = `${plot.top + 8}px`;
      plot.el.append(label);
      drag!.label = label;
    };

    const draw = () => {
      const { plot, start, now, bands, label } = drag!;
      const [a, b] = [Math.min(start, now), Math.max(start, now)];
      for (const { plot: { left, width, window: [from, to] }, band } of bands) {
        const x = (t: number) => left + Math.min(1, Math.max(0, (t - from) / (to - from))) * width;
        band.style.left = `${x(a)}px`;
        band.style.width = `${x(b) - x(a)}px`;
      }
      const [from, to] = zoomRange(a, b, plot.window);
      const sameDay = new Date(plot.window[0]).toDateString() === new Date(plot.window[1]).toDateString() || plot.window[1] - plot.window[0] <= 86_400_000;
      label!.textContent = `${sameDay ? `${formatClock(from)} ~ ${formatClock(to)}` : formatDateTimeRange(from, to)} · ${lengthLabel(to - from)}`;
      // 띠 오른쪽에 두고, 자리가 없으면 왼쪽, 그래도 없으면 플롯 안에 맞춘다.
      const edge = (t: number) => plot.left + ((t - plot.window[0]) / (plot.window[1] - plot.window[0])) * plot.width;
      const width = label!.offsetWidth;
      const right = edge(b) + 8;
      const end = plot.left + plot.width - width;
      label!.style.left = `${right <= end ? right : Math.max(plot.left, edge(a) - 8 - width)}px`;
    };

    const stop = () => {
      drag?.bands.forEach(({ band }) => band.remove());
      drag?.label?.remove();
      delete root.dataset.zooming;
      drag = null;
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType === 'touch' || !(event.target instanceof Element) || event.target.closest('a, button')) return;
      const el = event.target.closest<HTMLElement>(PLOT);
      const plot = el && measure(el);
      if (!plot) return;
      const x = event.clientX - el.getBoundingClientRect().left - plot.left;
      if (x < 0 || x > plot.width) return;
      const start = timeAt(plot, event.clientX);
      drag = { plot, x: event.clientX, start, now: start, pointer: event.pointerId, bands: [] };
    };
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointer) return;
      if (!drag.label) {
        if (Math.abs(event.clientX - drag.x) < SLOP) return;
        begin();
      }
      drag.now = timeAt(drag.plot, event.clientX);
      draw();
    };
    // 끈 뒤에 오는 click은 구간 고르기가 아니다.
    const swallow = (event: MouseEvent) => { event.stopPropagation(); event.preventDefault(); };
    const onUp = () => {
      if (!drag?.label) { drag = null; return; }
      const { start, now, plot } = drag;
      stop();
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', swallow, true));
      markZoomed();
      apply.current(pastRange(...zoomRange(start, now, plot.window)));
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag?.label) return;
      // 상세 보기(대화 상자) 안에서 끌다가 취소해도 대화 상자는 남는다.
      event.preventDefault();
      event.stopImmediatePropagation();
      stop();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', onKey, true);
    return () => {
      stop();
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
  return null;
}
