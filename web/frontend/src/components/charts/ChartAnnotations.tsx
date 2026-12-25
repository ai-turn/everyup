import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Tooltip as Hint } from '../common/Tooltip';
import { formatTimeTick } from './chartTheme';
import { edgeAnchor, type ChartEvent } from './chartMarks';
import { LABEL_H, placeLabels, type EndLabel, type LabelTone, type Box, type LineLabel, type Point, type SpanLabel } from './chartLabels';

const TONE: Record<LabelTone, string> = { crit: 'text-crit-text', attn: 'text-attn-text', strong: 'text-text', muted: 'text-text-muted' };

/** 요소의 크기(px). 처음 그릴 때는 0이라 이름표를 그리지 않는다(자리를 잴 수 없다). */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize((prev) => prev.width === el.clientWidth && prev.height === el.clientHeight ? prev : { width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** 이름표 한 칸 — 12/500, 높이 20px. 띠 안의 이름표는 띠 색이 비치게 바탕을 두지 않고, 나머지는 차트가 놓인 면(카드·대화 상자)의 바탕으로 격자·선을 가린다. */
function chip(box: Box, label: { text: string; tone?: LabelTone; band?: boolean }) {
  return {
    'data-chart-label': '',
    className: `absolute inline-flex items-center truncate whitespace-nowrap rounded-sm px-1 type-label-sm tabular-nums ${label.band ? '' : 'bg-chart-surface'} ${TONE[label.tone ?? 'muted']}`,
    style: { left: box.left, top: box.top, maxWidth: box.width + 1, height: LABEL_H } satisfies CSSProperties,
  };
}

/**
 * 차트에 겹친 표시의 이름표 — 범례 칩 대신 표시 위에 이름을 단다(DESIGN.md §4.2 "겹친 표시에는 이름표").
 * 플롯 위에 겹치는 HTML 층이라 `inset`은 플롯의 네 여백(px)이다. 자리 계산은 `placeLabels`(곡선·다른 이름표를 피한다).
 * `curves`는 이름표가 덮지 말아야 할 선(데이터 점), `areas`는 아래가 다 찬 것(쌓은 막대의 윗선)이다. `event`(마지막 기준 초과)는 플롯 위 여백 줄에 둔다.
 */
export function ChartAnnotations({ inset, x, y, curves = [], areas, lines, spans, ends, event }: {
  inset: { left: number; right: number; top: number; bottom: number };
  x: [number, number]; y: [number, number]; curves?: Point[][]; areas?: Point[][];
  lines?: LineLabel[]; spans?: SpanLabel[]; ends?: EndLabel[]; event?: ChartEvent;
}) {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const placed = width > 0 && height > 0 ? placeLabels({ width, height, x, y, curves, areas, lines, spans, ends, overflowTop: inset.top }) : null;
  return <div className="pointer-events-none absolute" style={{ ...inset, top: 0 }}>
    {event && <div aria-hidden="true" className={`absolute top-0 truncate whitespace-nowrap px-1 pt-1 type-caption tabular-nums ${event.className}`}
      style={edgeAnchor((100 * (event.time - x[0])) / (x[1] - x[0]))}>{formatTimeTick(event.time)} {event.label}</div>}
    <div ref={ref} data-chart-annotations className="absolute inset-x-0 bottom-0" style={{ top: inset.top }}>
      {placed && [...placed.spans, ...placed.lines].map((box) => <span key={box.label.id} {...chip(box, box.label)}>{box.label.text}</span>)}
      {/* 선 끝 이름표: 글자 앞에 그 선의 색·파선 견본(12px)을 둔다. 이름표가 다른 선 옆에 놓여도 선 모양으로 짝이 맞는다. */}
      {placed?.ends.map(({ label, ...box }) => <span key={label.id} {...chip(box, label)}>
        {label.swatch && <svg aria-hidden="true" width="12" height="2" className="mr-1 shrink-0"><line x1="0" y1="1" x2="12" y2="1" stroke={label.swatch.color} strokeWidth="2" strokeDasharray={label.swatch.dash} /></svg>}
        <span className="truncate">{label.text}</span>
      </span>)}
    </div>
  </div>;
}

/**
 * 플롯 위 줄에 다는 시각 이름표(요청 추이의 업타임 장애·배포·재시작). 막대가 플롯 맨 위까지 차서 그림 안에 두면 막대를 덮는다.
 * 겹치면 다음 줄로 내려 줄 높이가 는다. `to`가 있으면 링크(누르면 원인 페이지), `hint`는 hover·포커스 설명이다.
 */
export function ChartSpanRow({ left, right, x, spans }: { left: number; right: number; x: [number, number]; spans: SpanLabel[] }) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const placed = width > 0 ? placeLabels({ width, height: 0, x, y: [0, 1], curves: [], spans }) : null;
  return (
    <div className="relative" style={{ marginLeft: left, marginRight: right, height: (placed?.rows ?? 1) * (LABEL_H + 2) }}>
      <div ref={ref} data-chart-annotations className="absolute inset-0">
        {placed?.spans.map(({ label, ...box }) => {
          const props = chip(box, label);
          const node = label.to
            ? <Link key={label.id} to={label.to} {...props} className={`${props.className} pointer-events-auto link-underline`}>{label.text}</Link>
            : <span key={label.id} {...props}>{label.text}</span>;
          return label.hint ? <Hint key={label.id} content={label.hint}>{node}</Hint> : node;
        })}
      </div>
    </div>
  );
}
