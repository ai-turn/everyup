import { SELECTED_CELL, SELECTED_HOVER } from './selectedCell';
import { StatusShape } from './StatusShape';
import type { StatusMark, StatusTone } from './statusTone';

export interface FilterChipOption<T extends string> {
  value: T;
  label: string;
  /** 아직 불러오는 중이면 주지 않는다(숫자 자리만 비운다). */
  count?: number;
  /** 상태 필터의 모양. 0건이면 모양은 그대로 두고 흐린 색으로 그린다(DESIGN.md §5.4). */
  tone?: StatusTone;
  mark?: StatusMark;
}

// 목록을 한 값으로 거르는 토글(DESIGN.md §4.1 FilterChips). 다시 누르면 해제한다. 선택은 aria-pressed가 말한다.
// chips: 테두리 알약(진한 테두리 + 채움). tabs: G안 서버 목록의 상태 탭 — 밑줄, 앞에 `전체`, 상태는 모양으로 갈린다.
export function FilterChips<T extends string>({ ariaLabel, options, value, onChange, variant = 'chips', total }: {
  ariaLabel: string;
  options: FilterChipOption<T>[];
  value: T | null;
  onChange: (value: T | null) => void;
  variant?: 'chips' | 'tabs';
  /** tabs의 `전체` 개수. 주지 않으면 `전체` 탭을 두지 않는다. */
  total?: number;
}) {
  if (variant === 'tabs') {
    const tab = (selected: boolean) => `inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 type-label transition-colors sm:h-9.5 ${selected
      ? 'border-text text-text forced-colors:border-[Highlight]'
      : 'border-transparent text-text-muted hover:text-text'}`;
    return (
      // 상태 탭은 줄을 바꾼다(DESIGN.md §3.9). 320px에서 가로로 밀었더니 `대기`·`정상`이 흐린 가장자리 너머에 숨어, 개수를 한눈에 볼 수 없었다.
      // 휴대폰 간격은 12px이다: 16px이면 380px 아래에서 탭 하나만 다음 줄로 떨어졌다. `전체`의 개수도 다른 탭과 같은 흐린 숫자다.
      <div role="group" aria-label={ariaLabel} className="flex min-w-0 flex-wrap items-center gap-x-3 sm:gap-x-5">
        {/* `전체`는 개수를 줄 때만 있다. 점검 시간처럼 탭 하나가 늘 고르는 목록은 전체가 없다. */}
        {total !== undefined && (
          <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={`${tab(value === null)} ${value === null ? 'cursor-default' : ''}`}>
            <span>전체</span>
            <span className="type-caption tabular-nums text-text-faint">{total}</span>
          </button>
        )}
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button key={option.value} type="button" aria-pressed={selected} onClick={() => onChange(selected ? null : option.value)} className={tab(selected)}>
              {option.tone && <StatusShape tone={option.tone} mark={option.mark} muted={option.count === 0} size={8} />}
              <span>{option.label}</span>
              <span className="type-caption tabular-nums text-text-faint">{option.count}</span>
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap items-center gap-1.5 sm:gap-2">
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <button key={option.value} type="button" aria-pressed={selected} onClick={() => onChange(selected ? null : option.value)}
            className={`inline-flex h-11 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full forced-colors:border px-2.5 type-body transition-colors sm:h-10 sm:gap-1.5 sm:px-3 ${selected
              ? `${SELECTED_CELL} ${SELECTED_HOVER}`
              // 쉴 때 채움이 없다: 바탕 위의 목록 행과 같은 대비로 바뀐다(§3.6).
              : 'inset-ring inset-ring-border text-text hover:inset-ring-border-strong hover:bg-surface-hover active:bg-surface-active'}`}>
            {option.tone && <StatusShape tone={option.tone} mark={option.mark} muted={option.count === 0} size={8} />}
            <span>{option.label}</span>
            <span className="font-medium tabular-nums text-text">{option.count}</span>
          </button>
        );
      })}
    </div>
  );
}
