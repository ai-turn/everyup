import { formatTimeTick } from './chartTheme';
import { edgeAnchor, gapNote, thresholdLabel, type ChartEvent, type ChartRule } from './chartMarks';

/**
 * 플롯 위 HTML 이름표(SVG 선보다 위). 사건(마지막 기준 초과)은 플롯 위 여백 줄에 — 그래서 기준 이름표(플롯 안)와 겹치지 않는다.
 * 기준 이름표는 선 바로 위(맨 위 근처면 선 아래), 수집 공백 이름표는 공백 한가운데다. 기준 이름표는 공백 이름표의 반대편에서 시작한다.
 * `rules`의 기준값과 `yMax`는 화면 단위다(niceYAxis의 도메인 끝).
 */
export function ChartAnnotations({ inset, from, to, yMax, rules, unit, format, gaps, event }: {
  inset: { left: number; right: number; top: number; bottom: number };
  from: number; to: number; yMax: number; rules: ChartRule[]; unit: string; format?: (n: number) => string;
  gaps: [number, number][]; event?: ChartEvent;
}) {
  const note = gapNote(gaps, [from, to]);
  const flip = note !== null && note.pct < 50;
  return <div aria-hidden="true" className="pointer-events-none absolute type-caption tabular-nums" style={{ ...inset, top: 0 }}>
    {event && <div className={`absolute top-0 truncate whitespace-nowrap px-1 pt-1 ${event.className}`}
      style={edgeAnchor((100 * (event.time - from)) / (to - from))}>{formatTimeTick(event.time)} {event.label}</div>}
    <div className="absolute inset-x-0 bottom-0" style={{ top: inset.top }}>
      {rules.map((rule, i) => {
        const pct = Math.max(0, Math.min(100, (100 * rule.threshold) / (yMax || 1)));
        return <span key={rule.id} className="absolute max-w-[60%] truncate whitespace-nowrap rounded bg-surface px-1 text-text-muted"
          style={{ ...(pct > 85 ? { top: `${100 - pct}%` } : { bottom: `${pct}%` }), [(i % 2 === 1) !== flip ? 'right' : 'left']: 0 }}>
          {thresholdLabel(rule, unit, format)}
        </span>;
      })}
      {note && <span className="absolute top-1/2 -translate-y-1/2 truncate whitespace-nowrap rounded bg-surface px-1 text-text-muted" style={edgeAnchor(note.pct)}>{note.text}</span>}
    </div>
  </div>;
}
