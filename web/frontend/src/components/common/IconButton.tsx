import { useContext, useState, type ComponentPropsWithRef, type MouseEvent } from 'react';
import { Tooltip } from './Tooltip';
import { ControlDefaultsContext, ViewerLockContext } from './controlSize';
import { ChevronDown, type LucideIcon, RefreshCw } from 'lucide-react';

// 라벨 없는 아이콘 액션. Button은 라벨 있는 버튼 전용이라 정사각 형태는 여기서
// 관리한다 — 색·크기 규칙은 Button과 같다(§4.1). 화면마다 손으로 쓰던
// 옛 `text-slate-400 hover:text-accent` 문자열을 대체한다.

const TONES = {
  action: 'text-text pressable:hover:bg-text/10 pressable:active:bg-text/15',
  // 파괴 아이콘은 쉴 때 중립(muted)이고 hover·포커스에서만 붉다. 행마다 반복되는 붉은 휴지통이 목록의 오른쪽 끝에 색 기둥을
  // 만들어 시선이 이름보다 거기서 먼저 멈췄다(2026-11-20 시각 점검 3.2, DESIGN.md §4.1).
  danger: 'text-text-muted pressable:hover:text-crit-text pressable:hover:bg-crit-bg pressable:focus-visible:text-crit-text pressable:active:bg-crit/15',
  quiet: 'text-text-muted pressable:hover:text-text pressable:hover:bg-surface-hover pressable:active:bg-surface-active',
} as const;

// md는 터치 화면(sm 미만)에서 44px — Button md와 같은 규칙.
// sm은 32px 그대로 두되, 터치 화면에서는 보이지 않는 ::after가 누르는 자리를 사방 6px씩 넓혀 44px로 만든다.
// 조밀한 행·대화 상자 머리의 닫기·복사 버튼이 손가락에 작았다. 배치는 바뀌지 않는다.
const SIZES = {
  sm: "h-8 w-8 relative pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
  md: 'h-11 w-11 sm:h-10 sm:w-10',
} as const;

const BASE =
  'inline-flex shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ' +
  // 네이티브 disabled만 있는 버튼은 fieldset(설정 섹션의 권한 잠금 등)이 끈 경우다. IconButton은 disabled에도 aria-disabled를 함께 단다.
  'disabled:text-text-faint disabled:cursor-not-allowed ' +
  // 비활성 이유를 키보드로도 확인해야 하면 aria-disabled를 쓴다. 꺼진 아이콘은 text-faint다(opacity를 쓰지 않는다, §4.1 상태).
  // 진행 중(aria-busy)은 흐리게 하지 않는다. hover·누름 반응은 TONES가 pressable:(index.css)로만 건다.
  'aria-disabled:cursor-not-allowed aria-disabled:not-aria-busy:text-text-faint aria-busy:cursor-progress';

/** className을 받는 자리(CopyButton 등)에서 쓰는 조합. 같은 줄의 크기를 따르지 않으니 자리에 맞는 쪽을 고른다. */
export const ICON_ACTION = `${BASE} ${TONES.action} ${SIZES.md}`;
export const ICON_ACTION_SM = `${BASE} ${TONES.action} ${SIZES.sm}`;

interface IconButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'children'> {
  icon: LucideIcon;
  /** 접근 가능한 이름과 공통 툴팁 — 아이콘만 있으므로 필수다 */
  label: string;
  tone?: keyof typeof TONES;
  size?: keyof typeof SIZES;
  iconClassName?: string;
}

export function IconButton({
  icon: Icon,
  label,
  tone = 'action',
  size,
  iconClassName,
  className = '',
  title,
  disabled,
  onClick,
  'aria-disabled': ariaDisabled,
  ...props
}: IconButtonProps) {
  // 크기를 정하지 않으면 같은 줄의 조작을 따른다: 데스크톱 머리말(`PageHeader menu`)의 32px 버튼 옆에서 40px로 튀었다.
  const defaults = useContext(ControlDefaultsContext);
  const s = size ?? defaults.size ?? 'md';
  // 읽기 전용 계정이면 감싼 ViewerLock의 이유(툴팁). 이름(aria-label)은 그대로다.
  const locked = useContext(ViewerLockContext);
  // aria-disabled로 끈 버튼(진행 중 포함)은 포커스를 지키되 눌러도 아무 일이 없다.
  const inert = ariaDisabled === true || ariaDisabled === 'true' || locked !== undefined;
  return (
    <Tooltip content={locked ?? title ?? label}><button
      type="button"
      aria-label={label}
      className={`${BASE} ${TONES[tone]} ${SIZES[s]} ${className}`}
      // 읽기 전용으로 잠긴 버튼은 네이티브 disabled를 걸지 않는다: Tab으로 닿아야 툴팁이 이유를 말한다.
      disabled={locked !== undefined ? undefined : disabled}
      aria-disabled={inert || disabled || undefined}
      onClick={(event: MouseEvent<HTMLButtonElement>) => { if (!inert) onClick?.(event); }}
      {...props}
    >
      <Icon className={iconClassName} />
    </button></Tooltip>
  );
}

/**
 * 화면 데이터를 다시 불러오는 아이콘 버튼. 상용 모니터링 도구처럼 갱신 시각 옆에 아이콘만 둔다(DESIGN.md §4.1).
 * 불러오는 중에는 아이콘이 회전하고 눌리지 않는다. 네이티브 disabled가 아니라 aria-disabled라 누른 뒤에도 포커스가 남는다.
 * 크기는 옆의 조작을 따른다: 데스크톱 머리말(`PageHeader menu`)에서는 그 줄의 버튼처럼 sm이다.
 */
export function RefreshIconButton({ onClick, refreshing = false }: { onClick: () => void; refreshing?: boolean }) {
  // 불러오기가 끝나도 돌던 바퀴는 마저 돈다(animationiteration에서 멈춘다). 반 바퀴에서 animate-spin을 떼면 아이콘이 기운 채 0°로 튀었다.
  const [spinning, setSpinning] = useState(refreshing);
  if (refreshing && !spinning) setSpinning(true);
  return (
    <IconButton icon={RefreshCw} label="새로고침" tone="quiet" onClick={onClick}
      onAnimationIteration={() => { if (!refreshing) setSpinning(false); }}
      aria-disabled={refreshing || undefined} aria-busy={refreshing || undefined} iconClassName={spinning ? 'animate-spin' : undefined} />
  );
}

/**
 * 행 아래의 상세를 펼치고 접는 버튼(감사 로그의 바뀐 항목, 로그 상세, Span 상세). 이름은 바뀌지 않고 상태는 aria-expanded가
 * 말한다: 이름까지 `펼치기`·`접기`로 바꾸면 낭독기가 상태를 두 번 읽고, 화면마다 손으로 만든 버튼의 높이·hover가 달랐다.
 * 꺾쇠는 아래를 보고, 펼치면 뒤집힌다.
 */
export function ExpandToggle({ expanded, iconClassName = '', ...props }: Omit<IconButtonProps, 'icon' | 'aria-expanded'> & { expanded: boolean }) {
  return (
    <IconButton icon={ChevronDown} tone="quiet" size="sm" aria-expanded={expanded}
      iconClassName={`transition-transform ${expanded ? 'rotate-180' : ''} ${iconClassName}`} {...props} />
  );
}
