import { useContext, useId, useState, type FormEvent } from 'react';
import { autoUpdate, flip, FloatingFocusManager, FloatingPortal, offset, shift, size as fit, useClick, useDismiss, useFloating, useInteractions, useRole } from '@floating-ui/react';
import { CalendarDays, ChevronLeft, ChevronRight, Undo2 } from 'lucide-react';
import { useBreakpoint } from '../../hooks/useMediaQuery';
import { useTimeRange } from '../../hooks/useTimeRange';
import { fromLocalInput, toLocalInput } from '../../utils/incidentFormat';
import { Button } from './Button';
import { ControlDefaultsContext } from './controlSize';
import { IconButton } from './IconButton';
import { Input } from './Input';
import { SegmentedControl } from './SegmentedControl';
import { segmentClass } from './selectedCell';
import { MIN_RANGE, isPast, pastRange, rangeLength, rangeName, shiftRange, windowOf, yesterday, type GlobalTimeRange } from './timeRange';
import { Tooltip } from './Tooltip';

const BUTTONS = [{ label: '1시간', value: '1h' }, { label: '6시간', value: '6h' }, { label: '24시간', value: '24h' }, { label: '7일', value: '7d' }];

/**
 * 기간 고르기(DESIGN.md §4.16): `되돌리기` `‹` `[1시간 | 6시간 | 24시간 | 7일 | 달력]` `›`. 고른 시간은 주소에 남는다(useTimeRange).
 * 휴대폰에서는 `‹` `[달력]` `›`만 두어 앱 선택기와 한 줄에 들어가고, 버튼의 기간은 달력의 목록에 있다.
 */
export function TimeRangePicker({ value, size, long }: {
  /** 주소에 시간이 없을 때 화면이 보는 시간(장애에 맞춘 기간). 없으면 최근 6시간이다. */
  value?: GlobalTimeRange;
  /** 탭 줄의 오른쪽 끝(TabRow)에서는 sm. 정하지 않으면 자리가 정한다. */
  size?: 'sm' | 'md';
  /** 1년까지 남는 서버 자원을 보는 화면. 달력에 `최근 30일`부터 `최근 1년`을 더한다. */
  long?: boolean;
}) {
  const { range, past, setRange, undo } = useTimeRange(value);
  const length = rangeLength(range);
  const wide = useBreakpoint('sm');
  return (
    <div className="flex min-w-0 max-w-full items-center justify-end">
      {past && <Button variant="quiet" size={size} collapseLabel className="shrink-0 sm:px-2.5!" onClick={undo}><Undo2 />되돌리기</Button>}
      <IconButton icon={ChevronLeft} label={`이전 ${length}`} tone="quiet" size={size} className="w-8! shrink-0" onClick={() => setRange(shiftRange(range, -1))} />
      <SegmentedControl options={wide ? BUTTONS : []} value={range} onChange={setRange} size={size} ariaLabel="기간"
        trailing={<Calendar range={range} onChange={setRange} size={size} long={long} />} />
      <IconButton icon={ChevronRight} label={`다음 ${length}`} tone="quiet" size={size} className="w-8! shrink-0 aria-disabled:text-text-muted/45!" aria-disabled={!past}
        title={past ? undefined : '지금까지 보고 있습니다'} onClick={() => setRange(shiftRange(range, 1))} />
    </div>
  );
}

interface CalendarProps { range: GlobalTimeRange; onChange: (range: GlobalTimeRange) => void; size?: 'sm' | 'md'; long?: boolean }

function Calendar({ range, onChange, size, long }: CalendarProps) {
  const [open, setOpen] = useState(false);
  const { refs: { setReference, setFloating }, floatingStyles, context, elements } = useFloating({
    open, onOpenChange: setOpen, placement: 'bottom-end', whileElementsMounted: autoUpdate, middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 }),
      // 낮은 화면에서는 목록이 화면 밖으로 나가지 않고 안에서 스크롤된다.
      fit({ padding: 8, apply: ({ availableHeight, elements: { floating } }) => { floating.style.maxHeight = `${availableHeight}px`; } })],
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([useClick(context), useDismiss(context), useRole(context, { role: 'dialog' })]);
  const defaults = useContext(ControlDefaultsContext);
  const resolved = size ?? defaults.size ?? 'md';
  const wide = useBreakpoint('sm');
  const chosen = !wide || !BUTTONS.some((button) => button.value === range);
  const name = chosen ? rangeName(range) : undefined;
  return (
    <>
      <Tooltip content={open ? undefined : '다른 시간 고르기'}>
        <button ref={setReference} type="button" aria-pressed={chosen} aria-label={name ? `${name}, 다른 시간 고르기` : '다른 시간 고르기'}
          className={`${segmentClass(resolved, chosen, !name)} ${open ? 'bg-text/10! bg-none! text-text' : ''} cursor-pointer!`} {...getReferenceProps()}>
          <CalendarDays className="shrink-0" />{name && <span className="truncate">{name}</span>}
        </button>
      </Tooltip>
      {open && (
        <FloatingPortal root={elements.domReference?.closest('dialog') ?? undefined}>
          <FloatingFocusManager context={context} modal={false} initialFocus={0}>
            <div ref={setFloating} style={floatingStyles} aria-label="기간 고르기" data-scroll-y className="overflow-y-auto z-popover max-w-[calc(100vw-1rem)] rounded-[14px] surface-float" {...getFloatingProps()}>
              <Choices range={range} long={long} onChoose={(next) => { setOpen(false); onChange(next); }} />
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}

const PRESETS = ['15m', '30m', '3h', '12h', 'today'];
const PHONE_PRESETS = ['15m', '30m', '1h', '3h', '6h', '12h', '24h', '7d', 'today'];
const LONG = ['30d', '90d', '365d'];

function Choices({ range, long, onChoose }: { range: GlobalTimeRange; long?: boolean; onChoose: (range: GlobalTimeRange) => void }) {
  const id = useId();
  const [now] = useState(() => Date.now());
  const [viewed] = useState(() => windowOf(range, now));
  const [from, setFrom] = useState(() => toLocalInput(new Date(viewed[0]).toISOString()));
  const [to, setTo] = useState(() => toLocalInput(new Date(viewed[1]).toISOString()));
  const [error, setError] = useState<{ on: 'from' | 'to'; text: string } | null>(null);

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const [start, end] = [Date.parse(fromLocalInput(from) ?? ''), Date.parse(fromLocalInput(to) ?? '')];
    const wrong = Number.isNaN(start) ? { on: 'from' as const, text: '시작 날짜와 시각을 입력하세요' }
      : Number.isNaN(end) ? { on: 'to' as const, text: '끝 날짜와 시각을 입력하세요' }
        : end <= start ? { on: 'to' as const, text: '끝은 시작보다 늦어야 합니다' }
          : start >= Date.now() ? { on: 'from' as const, text: '시작은 지금보다 앞이어야 합니다' }
            : end - start < MIN_RANGE ? { on: 'to' as const, text: '5분 이상을 골라야 합니다' } : null;
    setError(wrong);
    if (wrong) document.getElementById(`${id}-${wrong.on}`)?.focus();
    else onChoose(pastRange(start, Math.max(start + MIN_RANGE, Math.min(end, Date.now()))));
  };

  const wide = useBreakpoint('sm');
  const presets = [...(wide ? PRESETS : PHONE_PRESETS), yesterday(now), ...(long ? LONG : [])];
  const field = (on: 'from' | 'to', label: string, value: string, set: (value: string) => void) => (
    <div className="space-y-label">
      <label htmlFor={`${id}-${on}`} className="block type-label text-text-muted">{label}</label>
      <Input id={`${id}-${on}`} type="datetime-local" className="tabular-nums" value={value} max="9999-12-31T23:59" invalid={error?.on === on}
        aria-describedby={error?.on === on ? `${id}-error` : undefined} onChange={(event) => { set(event.target.value); setError(null); }} />
      {error?.on === on && <p id={`${id}-error`} role="alert" className="type-caption text-crit-text">{error.text}</p>}
    </div>
  );
  return (
    <div className="flex max-sm:flex-col">
      <ul className="grid shrink-0 content-start border-border p-2 max-sm:grid-cols-2 max-sm:border-b sm:w-[136px] sm:border-r">
        {presets.map((preset) => (
          <li key={preset}>
            <button type="button" aria-pressed={preset === range} onClick={() => onChoose(preset)}
              className={`min-h-11 w-full cursor-pointer rounded-lg px-3 text-left type-control transition-colors sm:min-h-9 ${isPast(preset) ? '' : 'tabular-nums'} ${preset === range ? 'bg-text/10 text-text' : 'text-text hover:bg-hover-fill active:bg-press-fill'}`}>
              {rangeName(preset, now)}
            </button>
          </li>
        ))}
      </ul>
      <form noValidate onSubmit={apply} className="space-y-heading p-4 sm:w-[272px]">
        {field('from', '시작', from, setFrom)}
        {field('to', '끝', to, setTo)}
        <div className="flex justify-end"><Button type="submit">적용</Button></div>
      </form>
    </div>
  );
}
