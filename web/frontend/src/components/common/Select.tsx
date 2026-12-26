import { Children, isValidElement, useEffect, useId, useMemo, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FIELD_HEIGHT, FIELD_SHELL } from './Input';
import { ContainerName } from './ContainerName';
import { Tooltip } from './Tooltip';
import { Check, ChevronDown } from 'lucide-react';

interface SelectOption {
  value: string;
  label: string;
  /** 라벨 안의 컨테이너 이름(`<option data-container>`). 프로젝트를 흐리게 그린다. */
  container?: string;
  disabled: boolean;
  /** 감싼 <optgroup>의 label. 목록에서 묶음 제목으로 보인다. */
  group?: string;
}

function textFromNode(node: ReactNode): string {
  return Children.toArray(node).map((child) => typeof child === 'string' || typeof child === 'number' ? String(child) : '').join('');
}

function optionsFromChildren(children: ReactNode, group?: string): SelectOption[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const props = child.props as { value?: string | number; disabled?: boolean; label?: string; 'data-container'?: string; children?: ReactNode };
    if (child.type === 'optgroup') return optionsFromChildren(props.children, props.label);
    if (child.type !== 'option') return [];
    const label = textFromNode(props.children);
    return [{ value: String(props.value ?? label), label, container: props['data-container'], disabled: Boolean(props.disabled), group }];
  });
}

/** 이어지는 같은 묶음의 선택지를 모은다. 묶음이 없는 선택지(전체 등)는 group이 없다. */
function sectionsOf(options: SelectOption[]): { group?: string; options: SelectOption[] }[] {
  const sections: { group?: string; options: SelectOption[] }[] = [];
  for (const option of options) {
    const last = sections[sections.length - 1];
    if (last && last.group === option.group) last.options.push(option);
    else sections.push({ group: option.group, options: [option] });
  }
  return sections;
}

type SelectProps = Omit<ComponentPropsWithoutRef<'select'>, 'size'> & {
  wrapperClassName?: string;
  /** sm: 넓은 화면의 조밀한 자리(목록 필터 줄 등) 32px·12px, 터치 화면(sm 미만)은 md처럼 44px. 기본 md는 입력과 같은 높이(터치 44 / 그 외 40). */
  size?: 'sm' | 'md';
};

// FIELD_SHELL의 text-sm·sm:h-10은 className으로 덮이지 않는다(같은 속성은 CSS 순서로 승패가 갈린다) — 크기는 여기서 고른다.
// 꺾쇠 쪽(끝) 여백은 글자 쪽보다 2px 좁다(Button의 아이콘 쪽 여백과 같은 규칙): 16px 아이콘 상자 안의 빈 칸 때문에 같으면 넓어 보였다.
const TRIGGER_SIZE = {
  md: `${FIELD_SHELL} ${FIELD_HEIGHT} pe-2.5`,
  sm: 'field w-full rounded-control px-2.5 pe-2 h-11 sm:h-8 text-xs text-text',
} as const;

/** App-styled listbox that preserves native option and change-event semantics. */
/** 목록 최대 높이(px, 22rem)와 트리거와의 간격. 데스크톱 36px 줄 9.5개라 마지막 줄이 걸쳐 보인다. 화면 공간이 모자라면 그만큼 줄인다. */
const MENU_MAX_HEIGHT = 352;
const MENU_GAP = 4;

export function Select({
  children,
  className = '',
  wrapperClassName = 'w-full',
  size = 'md',
  value,
  defaultValue,
  onChange,
  disabled = false,
  id,
  name,
  required,
  title,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  'aria-required': ariaRequired,
  ...nativeProps
}: SelectProps) {
  const options = useMemo(() => optionsFromChildren(children), [children]);
  const controlledValue = value === undefined ? undefined : String(value);
  const [localValue, setLocalValue] = useState(() => String(defaultValue ?? options[0]?.value ?? ''));
  const [open, setOpen] = useState(false);
  // 열린 목록에서 지금 가리키는 선택지(aria-activedescendant). 포커스는 트리거에 남고 화살표는 이것만 옮긴다.
  // 키보드로 옮겼을 때만 포커스 링을 그린다. 포인터가 지나가며 가리킨 것은 hover와 같은 채움이다.
  const [active, setActive] = useState({ index: -1, keyboard: false });
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [position, setPosition] = useState<{ top?: number; bottom?: number; left: number; minWidth: number; maxWidth: number; maxHeight: number }>({ top: 0, left: 0, minWidth: 0, maxWidth: 0, maxHeight: MENU_MAX_HEIGHT });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const nativeRef = useRef<HTMLSelectElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const selectedValue = controlledValue ?? localValue;
  const selected = options.find((option) => option.value === selectedValue) ?? options[0];
  const autoId = useId();
  const menuId = id ? `${id}-menu` : `${autoId}-menu`;
  const optionId = (index: number) => `${menuId}-${index}`;

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      // 아래 공간이 모자라고 위가 더 넓으면 위로 연다. 모달 아래쪽의 선택 상자는 목록이 화면 밖으로 나갔다.
      const below = window.innerHeight - rect.bottom - MENU_GAP * 2;
      const above = rect.top - MENU_GAP * 2;
      const up = below < MENU_MAX_HEIGHT && above > below;
      setPosition(up
        ? { bottom: window.innerHeight - rect.top + MENU_GAP, left: rect.left, minWidth: rect.width, maxWidth: Math.max(rect.width, window.innerWidth - rect.left - 8), maxHeight: Math.min(MENU_MAX_HEIGHT, above) }
        : { top: rect.bottom + MENU_GAP, left: rect.left, minWidth: rect.width, maxWidth: Math.max(rect.width, window.innerWidth - rect.left - 8), maxHeight: Math.min(MENU_MAX_HEIGHT, below) });
    };
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('pointerdown', closeOnOutside, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('pointerdown', closeOnOutside, true);
    };
  }, [open]);

  // 키보드로 가리킨 선택지가 목록 밖이면 보이는 곳까지 목록을 민다.
  useEffect(() => {
    if (open && active.keyboard && active.index >= 0) document.getElementById(optionId(active.index))?.scrollIntoView({ block: 'nearest' });
  });

  const selectValue = (nextValue: string) => {
    if (disabled) return;
    setLocalValue(nextValue);
    setOpen(false);
    if (nativeRef.current && nativeRef.current.value !== nextValue) {
      nativeRef.current.value = nextValue;
      nativeRef.current.dispatchEvent(new Event('change', { bubbles: true }));
    }
    buttonRef.current?.focus();
  };

  /** from에서 dir 쪽으로 count번째의 고를 수 있는 선택지. 끝에서 돌지 않는다(APG). 더 갈 곳이 없으면 마지막으로 찾은 것. */
  const step = (from: number, dir: 1 | -1, count = 1) => {
    let found = from;
    for (let index = from + dir, left = count; index >= 0 && index < options.length && left > 0; index += dir) {
      if (options[index].disabled) continue;
      found = index;
      left -= 1;
    }
    return found;
  };

  // The listbox must land inside the <dialog> that holds the trigger: a native
  // modal dialog renders in the top layer, above anything portaled to the body.
  const openList = (index: number, keyboard: boolean) => {
    setPortalTarget(buttonRef.current?.closest('dialog') ?? null);
    setActive({ index: index >= 0 && !options[index]?.disabled ? index : step(-1, 1), keyboard });
    setOpen(true);
  };

  /** 글자를 치면 그 글자로 시작하는 다음 선택지로 간다. 0.5초 안에 이어 치면 이어진 글자로 찾는다. 없으면 -1. */
  const findByTyping = (key: string, from: number) => {
    const now = Date.now();
    const text = now - typed.current.at < 500 ? typed.current.text + key.toLowerCase() : key.toLowerCase();
    typed.current = { text, at: now };
    const start = from + (text.length > 1 ? 0 : 1);
    const order = options.map((_, offset) => (start + offset + options.length) % options.length);
    return order.find((index) => !options[index].disabled && options[index].label.toLowerCase().startsWith(text)) ?? -1;
  };

  // APG select-only combobox(https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/):
  // 닫힌 상자의 화살표·Enter·Space는 목록을 열기만 한다. 열린 목록의 화살표는 가리키는 선택지만 옮기고 Enter·Space가 고른다.
  // Escape와 Tab은 고르지 않고 닫는다. 예전에는 닫힌 상자에서 화살표가 곧바로 값을 바꿔 저장·이동이 일어났다(데모 시나리오 전환은 새로고침).
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const { key, altKey, ctrlKey, metaKey } = event;
    const printable = key.length === 1 && key !== ' ' && !ctrlKey && !metaKey && !altKey;
    const current = options.indexOf(selected);
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) openList(current, true);
      else if (key === 'Home') openList(step(-1, 1), true);
      else if (key === 'End') openList(step(options.length, -1), true);
      else if (printable) openList(findByTyping(key, current), true);
      else return;
      event.preventDefault();
      return;
    }
    const move = (index: number) => setActive({ index, keyboard: true });
    if (key === 'Tab') { setOpen(false); return; }
    if (key === 'Escape') {
      // 목록만 닫는다. 대화 상자·패널의 Escape 닫기(창의 keydown)까지 올라가지 않게 여기서 멈춘다.
      event.stopPropagation();
      setOpen(false);
    } else if (key === 'Enter' || key === ' ' || (key === 'ArrowUp' && altKey)) {
      if (active.index >= 0) selectValue(options[active.index].value);
      else setOpen(false);
    } else if (key === 'ArrowDown') move(step(active.index, 1));
    else if (key === 'ArrowUp') move(step(active.index, -1));
    else if (key === 'Home') move(step(-1, 1));
    else if (key === 'End') move(step(options.length, -1));
    else if (key === 'PageDown') move(step(active.index, 1, 10));
    else if (key === 'PageUp') move(step(active.index, -1, 10));
    else if (printable) { const found = findByTyping(key, active.index); if (found >= 0) move(found); }
    else return;
    event.preventDefault();
  };

  return (
    <span className={`relative block ${wrapperClassName}`}>
      <select ref={nativeRef} name={name} required={required} value={value} defaultValue={defaultValue} disabled={disabled} onChange={onChange} tabIndex={-1} aria-hidden="true" className="sr-only" {...nativeProps}>
        {children}
      </select>
      <Tooltip content={title}><button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        aria-required={ariaRequired}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-activedescendant={open && active.index >= 0 ? optionId(active.index) : undefined}
        onClick={() => (open ? setOpen(false) : openList(options.indexOf(selected), false))}
        onKeyDown={onKeyDown}
        // 포커스가 떠나면(Tab, 다른 곳 누름) 닫는다. 선택지를 누를 때는 목록의 pointerdown을 막아 포커스가 트리거에 남는다.
        onBlur={() => setOpen(false)}
        className={`${TRIGGER_SIZE[size]} inline-flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:text-text-faint ${className}`}
      >
        <span className="min-w-0 flex-1 truncate">{selected && <ContainerName name={selected.container} text={selected.label} />}</span>
        <ChevronDown className={`${disabled ? 'text-text-faint' : 'text-text-muted'} transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button></Tooltip>
      {open && createPortal(
        // 바깥은 떠 있는 면(surface-float), 안쪽이 스크롤 영역이다. 끝 표식(scroll-fade-y)의 흐림이 표면까지 걸리면
        // 목록 가장자리가 투명해져 뒤의 글자가 비쳤다(감사 로그 종류 필터). 바깥 모서리 10px - 안쪽 여백 4px = 선택지 모서리 6px.
        <div ref={menuRef} style={position}
          // 선택지를 눌러도 포커스가 트리거에 남아야 한다(포커스가 떠나면 목록이 닫혀 클릭이 닿지 않는다). 브라우저마다 포커스를 옮기는 이벤트가 달라 둘 다 막는다.
          onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()}
          className="fixed z-popover flex flex-col overflow-hidden rounded-control surface-float">
        {/* 목록 끝에서 휠이 뒤의 화면까지 굴리지 않는다(overscroll-contain). */}
        <div id={menuId} role="listbox" aria-label={ariaLabel} data-scroll-y className="scroll-fade-y min-h-0 overflow-y-auto overscroll-contain p-1">
          {sectionsOf(options).map((section) => {
            const items = section.options.map((option) => {
              const index = options.indexOf(option);
              const isSelected = option.value === selectedValue;
              const pointed = index === active.index;
              // 모바일에서 누르는 높이 44px. 데스크톱은 36px 그대로다. 고른 값은 500 굵기와 체크, 가리킨 값은 hover 채움(키보드면 포커스 링도)이다.
              return (
                // react-doctor-disable-next-line no-static-element-interactions
                <div key={option.value} id={optionId(index)} role="option" aria-selected={isSelected} aria-disabled={option.disabled || undefined}
                  onClick={() => { if (!option.disabled) selectValue(option.value); }}
                  // 포인터가 실제로 움직였을 때만 가리킨다. 목록이 멈춘 포인터 아래에 열리거나 키보드로 목록을 밀면 브라우저가 움직임 0의
                  // pointermove를 보내, 키보드로 가리킨 선택지를 포인터 아래 것으로 바꿔 Enter가 다른 값을 골랐다.
                  onPointerMove={(event) => { if (!option.disabled && !pointed && (event.movementX || event.movementY)) setActive({ index, keyboard: false }); }}
                  className={`flex min-h-11 w-full items-center rounded-md px-3 py-2 text-left text-sm sm:min-h-0 ${option.disabled ? 'cursor-not-allowed text-text-faint' : `cursor-pointer text-text ${isSelected ? 'font-medium' : ''} ${pointed ? 'bg-hover-fill' : ''}`} ${pointed && active.keyboard ? 'outline-2 -outline-offset-2 outline-focus' : ''}`}>
                  <span className="min-w-0 flex-1 truncate"><ContainerName name={option.container} text={option.label} /></span>
                  {isSelected && <Check className="ml-2 shrink-0" />}
                </div>
              );
            });
            if (section.group === undefined) return items;
            // 네이티브 <optgroup>과 같이 묶음 제목은 고를 수 없다. 이름은 group의 aria-label이 말한다.
            return (
              <div key={section.options[0].value} role="group" aria-label={section.group}>
                <div aria-hidden="true" className="px-3 pb-1 pt-2 type-label-sm text-text-muted">{section.group}</div>
                {items}
              </div>
            );
          })}
        </div>
        </div>,
        portalTarget ?? document.body,
      )}
    </span>
  );
}
