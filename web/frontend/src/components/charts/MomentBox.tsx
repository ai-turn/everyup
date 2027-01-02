import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { IconButton } from '../common';
import { CardBoundBox } from './CardBoundBox';
import { SeriesSwatch } from './ChartElements';
import type { PlotInset } from './timeCursor';

/**
 * 그래프에서 고정한 시각의 상자(DESIGN.md §4.2): 시각, 그 시각의 값, 그 시각의 데이터로 가는 링크.
 * 닫기, Esc, 상자 밖 누르기로 풀린다. 같은 그래프의 다른 시점을 누르면 그 자리로 옮겨 간다.
 */
export function MomentBox({ inset, at, below, plot, title, values, empty, note, links, focus, onRelease }: {
  inset: PlotInset; /** 플롯 안의 자리(0~1). */ at: number; /** 상자를 그림 아래에 둔다. */ below?: boolean; plot: RefObject<HTMLElement | null>; title: string;
  values: { key: string; label: string; color: string; dash?: string; text?: string }[];
  /** 값이 하나도 없을 때의 말. */
  empty: string;
  note?: ReactNode;
  links: { label: string; to: string }[];
  /** 키보드로 고정했다. 첫 링크로 포커스를 옮긴다. */
  focus: boolean;
  /** `refocus`면 그래프로 포커스를 돌려준다. */
  onRelease: (refocus: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    if (focus) (el.querySelector<HTMLElement>('a') ?? el.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    // 그래프가 화면 끝에 걸쳐 있어도 상자는 다 보인다.
    el.scrollIntoView({ block: 'nearest' });
  }, [focus]);
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !plot.current?.contains(target)) onRelease(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onRelease(Boolean(box.current?.contains(document.activeElement)));
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [plot, onRelease]);

  const known = values.filter(({ text }) => text !== undefined);
  return <div className="pointer-events-none absolute z-raised" style={inset}>
    <div className={`absolute ${below ? 'top-full mt-1' : 'top-1'} w-0`} style={{ left: `${100 * at}%` }}>
      <CardBoundBox x={0}>
        <div ref={box} role="group" aria-label={`${title}의 값`} data-moment className="pointer-events-auto w-60 max-w-full rounded-lg surface-float">
          <div className="flex items-center justify-between gap-2 pt-1 pr-1 pl-3">
            <span className="type-caption tabular-nums text-text-muted">{title}</span>
            <IconButton icon={X} label="닫기" tone="quiet" size="sm" onClick={() => onRelease(true)} />
          </div>
          <dl className="space-y-intra px-3 pb-2 type-body">
            {known.map(item => <div key={item.key} className="flex items-baseline justify-between gap-3">
              <dt className="inline-flex min-w-0 items-center gap-2 text-text-muted">{values.length > 1 && <SeriesSwatch color={item.color} dash={item.dash} />}<span className="min-w-0 truncate">{item.label}</span></dt>
              <dd className="shrink-0 type-label tabular-nums text-text">{item.text}</dd>
            </div>)}
            {!known.length && <div><dt className="sr-only">값</dt><dd className="text-text-muted">{empty}</dd></div>}
          </dl>
          {note && <div className="px-3 pb-2 type-caption-stack text-text-muted">{note}</div>}
          {links.length > 0 && <ul className="border-t border-border p-1 type-body">
            {links.map(link => <li key={link.to}><Link to={link.to} className="flex min-h-11 items-center justify-between gap-2 rounded-md px-2 text-text transition-colors hover:bg-hover-fill active:bg-press-fill sm:min-h-8">{link.label}<ArrowRight aria-hidden="true" className="size-4 text-text-muted" /></Link></li>)}
          </ul>}
        </div>
      </CardBoundBox>
    </div>
  </div>;
}
