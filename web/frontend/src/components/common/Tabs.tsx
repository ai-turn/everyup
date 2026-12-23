import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { StatusShape } from './StatusShape';
import type { StatusTone } from './statusTone';
import { tabId, tabPanelId } from './tabIds';
import { Tooltip } from './Tooltip';

// 패널을 바꾸는 밑줄 탭. DESIGN.md §4.6.

export interface TabItem<T extends string> {
  key: T;
  label: string;
  /** 문제가 있는 탭에 붙는 상태 점. 점의 접근 가능한 이름은 toneLabel이다.
   *  점만으로 상태를 전달하지 않도록 toneLabel을 함께 준다(없으면 점은 aria-hidden). */
  tone?: StatusTone;
  toneLabel?: string;
  /** 라벨 옆의 보조 문구(예: "연결 전"). */
  caption?: string;
  /** 화면에는 그리지 않고 접근 가능한 이름에만 붙는 설명(예: ", 모니터 2개"). 라벨 바로 뒤에 읽힌다. */
  srDetail?: string;
  /** 연결되지 않은 탭처럼 흐리게 표시한다. 선택은 가능하다. */
  muted?: boolean;
}

/** 꺾쇠가 덮는 폭. 상태 모양이 이 안에 들면 가려진 것으로 본다. */
const EDGE = 20;

export function Tabs<T extends string>({ items, active, onChange, ariaLabel, idPrefix }: {
  items: readonly TabItem<T>[];
  active: T;
  /** 키보드(화살표, Home, End)로 바꾼 경우에만 source가 'keyboard'다. */
  onChange: (key: T, source?: 'keyboard') => void;
  ariaLabel: string;
  /** 탭과 패널의 id를 만드는 접두사 */
  idPrefix: string;
}) {
  // 주소로 바로 들어오면 선택된 탭이 탭 줄 밖에 있을 수 있다. 탭 줄만 가로로 움직인다.
  // scrollIntoView는 탭 줄이 화면 밖이면 페이지까지 세로로 움직이므로 scrollLeft를 직접 맞춘다.
  // 선택된 탭을 가장자리에 딱 붙이면 그 너머 탭이 보이지 않아 더 있다는 것을 알 수 없다. 양쪽에 PEEK만큼 남겨 이웃 탭이 엿보이게 한다.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const PEEK = 32;
    const reveal = () => {
      const list = listRef.current;
      const tab = list?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!list || !tab) return;
      const left = tab.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft;
      if (left - PEEK < list.scrollLeft) list.scrollLeft = left - PEEK;
      else if (left + tab.offsetWidth + PEEK > list.scrollLeft + list.clientWidth) list.scrollLeft = left + tab.offsetWidth + PEEK - list.clientWidth;
    };
    reveal();
    // 웹폰트가 늦게 도착하면(font-display: swap) 탭 폭이 바뀌어 맞춘 위치가 어긋난다. 글꼴이 준비되면 한 번 더 맞춘다.
    let live = true;
    void document.fonts?.ready.then(() => { if (live) reveal(); });
    // 넓은 화면에서 창을 줄이면 탭 줄(폭이 부모를 따라간다)이 좁아져 선택 탭이 밀려난다. 폭이 바뀔 때만 다시 맞춘다 —
    // 높이만 바뀌거나(보조 문구·상태 점) 처음 관찰을 시작할 때는 사용자가 손으로 민 위치를 되돌리지 않는다.
    const list = listRef.current;
    let width = list?.clientWidth;
    const observer = new ResizeObserver(() => {
      if (!list || list.clientWidth === width) return;
      width = list.clientWidth;
      reveal();
    });
    if (list) observer.observe(list);
    return () => { live = false; observer.disconnect(); };
  }, [active]);

  // 탭 줄이 넘치면 가려진 쪽에 꺾쇠를 보인다. 줄 끝이 탭의 빈 좌우 여백에서 끊기면 흐림(scroll-strip)이 빈칸에 걸려
  // 뒤에 탭이 더 있는지 보이지 않았다(320px 서버 상세). 꺾쇠는 표시일 뿐이고 이동은 스와이프·화살표 키가 맡는다.
  // 가려진 탭에 문제가 있으면 꺾쇠 옆에 가장 나쁜 상태 모양을 둔다: 좁은 화면에서 줄 끝의 인프라 탭이 밀려도 `확인 필요`를 알아본다.
  const [more, setMore] = useState<Record<'start' | 'end', StatusTone | boolean>>({ start: false, end: false });
  const tones = items.map(item => item.tone ?? '').join();
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const check = () => {
      const box = list.getBoundingClientRect();
      const worst = (hidden: (mark: DOMRect) => boolean): StatusTone | true => {
        const marks = [...list.querySelectorAll<HTMLElement>('[data-tone]')].filter(mark => hidden(mark.getBoundingClientRect())).map(mark => mark.dataset.tone);
        return marks.includes('error') ? 'error' : marks.includes('warn') ? 'warn' : true;
      };
      const start = list.scrollLeft > 1 && worst(mark => mark.left < box.left + EDGE);
      const end = list.scrollLeft + list.clientWidth < list.scrollWidth - 1 && worst(mark => mark.right > box.right - EDGE);
      setMore(prev => prev.start === start && prev.end === end ? prev : { start, end });
    };
    check();
    list.addEventListener('scroll', check, { passive: true });
    const observer = new ResizeObserver(check);
    observer.observe(list);
    return () => { list.removeEventListener('scroll', check); observer.disconnect(); };
  }, [tones]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = items.length - 1;
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(items[next].key, 'keyboard');
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    // 탭 아래 전폭 기준선은 두지 않고 선택 밑줄만 남긴다(DESIGN.md §3.1).
    // 넘침은 scroll-strip이 맡는다(§3.9): 좁을 때만 가로로 밀고, 세로 스크롤바·스크롤바 막대는 없고, 링이 들어갈 여백을 둔다.
    // 탭에 좌우 패딩이 없어 첫 탭의 글자와 밑줄이 제목·본문과 같은 세로선에서 시작한다(목록의 상태 탭 FilterChips와 같다).
    // 사이 간격은 탭의 누르는 영역(before)이 반씩 채운다. 양 끝은 넓히지 않는다: 탭 줄이 넘친 것으로 계산된다.
    <div className="relative">
    <div ref={listRef} role="tablist" aria-label={ariaLabel} data-scroll-x className="scroll-strip flex gap-6 sm:gap-7">
      {items.map((item, index) => {
        const selected = active === item.key;
        return (
          // 상태 점은 색이라 화면을 보는 사용자에게도 문구를 툴팁으로 보인다(마우스와 키보드 포커스).
          <Tooltip key={item.key} content={item.tone ? item.toneLabel : undefined}><button
            id={tabId(idPrefix, item.key)}
            type="button"
            role="tab"
            tabIndex={selected ? 0 : -1}
            aria-selected={selected}
            // 패널은 선택된 탭의 것 하나만 그린다. 없는 패널을 가리키지 않게 선택된 탭에만 단다.
            aria-controls={selected ? tabPanelId(idPrefix, item.key) : undefined}
            onClick={() => onChange(item.key)}
            onKeyDown={event => onKeyDown(event, index)}
            className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 py-2.5 type-label transition-colors before:absolute before:inset-y-0 before:-inset-x-3 sm:min-h-0 sm:before:-inset-x-3.5 ${index === 0 ? 'before:left-0! ' : ''}${index === items.length - 1 ? 'before:right-0! ' : ''}${
              // 강제 색상 모드는 투명한 밑줄까지 글자색으로 칠해 모든 탭에 밑줄이 생긴다. 시스템 색으로 선택만 남긴다.
              selected
                ? 'cursor-default border-text text-text forced-colors:border-[Highlight]'
                : `border-transparent hover:text-text forced-colors:border-[Canvas] ${item.muted ? 'text-text-faint' : 'text-text-muted'}`
            }`}
          >
            {item.label}
            {item.srDetail && <span className="sr-only">{item.srDetail}</span>}
            {/* 보조 문구가 라벨에 붙어 "로그연결 전"으로 읽히지 않게 쉼표를 둔다. */}
            {/* 흐린 탭(`연결 전`)의 문구는 좁은 화면에서 글자를 숨기고 이름으로만 읽힌다. 탭마다 붙으면 390px에서 탭 줄이 33px 넘쳤고,
                흐린 글자색과 연결 전 탭 본문이 같은 말을 한다. */}
            {item.caption && <><span className="sr-only">, </span><span className={`type-caption text-text-faint ${item.muted ? 'max-sm:sr-only' : ''}`}>{item.caption}</span></>}
            {item.tone && (
              <span
                data-tone={item.tone}
                {...(item.toneLabel ? { role: 'img', 'aria-label': item.toneLabel } : { 'aria-hidden': true })}
                className="inline-flex shrink-0"
              ><StatusShape tone={item.tone} size={8} /></span>
            )}
          </button></Tooltip>
        );
      })}
    </div>
    {more.start && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 -left-1 flex items-center gap-0.5 bg-bg pr-1 text-text-muted"><ChevronLeft />{more.start !== true && <StatusShape tone={more.start} size={8} />}</span>}
    {more.end && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 -right-1 flex items-center gap-0.5 bg-bg pl-1 text-text-muted">{more.end !== true && <StatusShape tone={more.end} size={8} />}<ChevronRight /></span>}
    </div>
  );
}
