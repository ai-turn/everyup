import { useContext } from 'react';
import { ControlDefaultsContext } from './controlSize';
import { StatusShape } from './StatusShape';
import type { StatusTone } from './statusTone';
import { Tooltip } from './Tooltip';
import { SELECTED_CELL } from './selectedCell';
import { type LucideIcon } from 'lucide-react';

// Single-track segmented control for mutually-exclusive pick-one selectors
// (time ranges, date presets, category filters). It deliberately uses a
// labelled button group instead of ARIA tabs: changing a value does not
// necessarily reveal a separate tabpanel, and callers should not inherit the
// keyboard contract of a document-tab interface by accident.
//
// Track = sunken base with an inset edge line (radius 10), active segment = SELECTED_CELL (selectedCell.ts):
// a raised surface plus an inset edge line (control-border under prefers-contrast: more), and Highlight in forced colors (DESIGN.md §4.1).

interface SegmentedOption<T extends string> {
  label: string;
  value: T;
  /** 아이콘을 쓰면 label은 접근성 이름과 툴팁으로 유지한다. */
  icon?: LucideIcon;
  /** 선택지 대상의 상태 점. 점의 접근 가능한 이름은 toneLabel이다(§5.2).
   *  정상이 아니면 toneLabel을 글자로도 보인다(터치 화면에는 툴팁이 없다). 정상은 점과 툴팁만 둔다(§5.1, 색을 덜 쓴다). */
  tone?: StatusTone;
  toneLabel?: string;
  disabledReason?: string;
}

// 트랙을 포함한 바깥 높이가 같은 행의 Button·입력과 같아야 한다(DESIGN.md §4.1): sm 32 = Button sm,
// md 40(sm 이상) = Button md. 모바일(sm 미만)은 두 크기 모두 선택 버튼이 44px(터치 영역)이다. 트랙의 패딩·테두리가
// 높이를 더하면 48px로 옆 버튼보다 4px 커지므로, 모바일 트랙은 패딩·테두리 대신 높이를 차지하지 않는 안쪽 1px 외곽선을 쓴다.
// 경계는 안쪽 그림자(edge)이고, 강제 색상 모드는 그림자를 지우므로 투명 외곽선을 함께 둔다(시스템 색으로 그려진다).
// 모바일 트랙은 안쪽 여백이 0이라 선택 칸의 모서리도 트랙과 같은 10px이고, sm 이상은 2px 안쪽이라 8px이다(안쪽 = 바깥 − 간격, §3.2).
const SIZES = {
  sm: 'h-11 px-3 type-label sm:h-7 sm:type-label-sm',
  md: 'h-11 px-3 type-label sm:h-9',
} as const;

const ICON_SIZES = {
  sm: 'h-11 w-11 sm:h-7 sm:w-7',
  md: 'h-11 w-11 sm:h-9 sm:w-9',
} as const;

const TRACK = 'selection-track bg-sunken shadow-[inset_0_0_0_1px_var(--edge)] outline-1 -outline-offset-1 outline-transparent sm:p-0.5';

export function SegmentedControl<T extends string>({
  options, value, onChange, size, ariaLabel, fill = false,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** 정하지 않으면 자리가 정한다: `AppHeader` 안(ControlDefaultsContext)은 sm, 본문은 md. */
  size?: keyof typeof SIZES;
  ariaLabel?: string;
  /** 너비를 채우고 선택지를 같은 폭으로 나눈다(사이드바 테마 선택). */
  fill?: boolean;
}) {
  const defaults = useContext(ControlDefaultsContext);
  const resolved = size ?? defaults.size ?? 'md';
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`${fill ? 'grid w-full grid-flow-col auto-cols-fr' : 'inline-flex max-w-full flex-wrap'} items-center gap-0.5 rounded-control ${TRACK}`}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Tooltip key={o.value} content={o.disabledReason ?? (o.icon ? o.label : o.tone === 'healthy' ? o.toneLabel : undefined)}><button
            aria-label={o.icon ? o.label : undefined}
            type="button"
            aria-pressed={active}
            aria-disabled={Boolean(o.disabledReason) || undefined}
            onClick={() => { if (!o.disabledReason) onChange(o.value); }}
            className={`inline-flex min-w-0 max-w-full items-center justify-center gap-1.5 tabular-nums ${o.icon ? ICON_SIZES[resolved] : fill ? SIZES[resolved].replace('px-3', 'px-1') : SIZES[resolved]} rounded-control sm:rounded-lg transition-[color,background-color,box-shadow] aria-disabled:cursor-not-allowed aria-disabled:text-text-faint ${
            active ? `cursor-default ${SELECTED_CELL}` : 'text-text-muted not-aria-disabled:hover:text-text not-aria-disabled:active:bg-surface-active'
            }`}
          >
            {o.icon ? <o.icon /> : <span className="truncate">{o.label}</span>}
            {o.tone && <span role="img" aria-label={o.toneLabel} className="inline-flex shrink-0"><StatusShape tone={o.tone} size={8} /></span>}
            {o.tone && o.tone !== 'healthy' && <span aria-hidden="true" className="shrink-0 type-caption text-text-muted">{o.toneLabel}</span>}
          </button></Tooltip>
        );
      })}
    </div>
  );
}
