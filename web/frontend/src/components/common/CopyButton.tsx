import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { Tooltip } from './Tooltip';

// Copy actions are buttons that the Button component does not cover (§4.1), so
// the two shapes they take live here instead of being re-typed per screen.
// Heights are fixed like every other control — never built from px/py.
/** Primary copy action — matches a `sm` Button. */
// 글자는 Button sm과 같은 13px(type-label)이다. 12px는 옆의 16px 아이콘보다 작아 보였다.
// 채움 버튼의 투명 테두리는 강제 색상 모드에서 버튼의 윤곽이 된다(바탕색은 지워진다).
// 비활성은 aria-disabled다: 포커스가 남아 툴팁으로 이유를 읽을 수 있다. 모양은 Button과 같다: 글자·아이콘은 text-faint이고
// 강조색 채움은 surface-hover로 바뀐다(강조색 위 text-faint는 읽히지 않는다). opacity는 테마마다 대비가 달라져 쓰지 않는다(DESIGN.md §4.1 비활성).
// 라벨이 있으면(data-label) 아이콘 쪽(앞) 여백이 2px 좁다(Button의 ICON_SIDE와 같다). 아이콘만 있는 버튼은 정사각에 가깝게 둔다.
export const COPY_ACTION_PRIMARY = 'inline-flex h-8 max-sm:h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-control border border-transparent bg-accent px-3 data-label:ps-2.5 type-label text-accent-text transition-colors [&_.lucide]:stroke-3 pressable:hover:bg-accent-hover pressable:active:bg-accent-active aria-disabled:cursor-not-allowed aria-disabled:bg-surface-hover aria-disabled:text-text-faint';
/** Quiet copy action beside a field or code block. */
// 터치 화면에서는 Button sm·IconButton sm처럼 44px이다.
export const COPY_ACTION_SUBTLE = "inline-flex h-8 max-sm:h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-control px-2 data-label:ps-1.5 type-label text-text transition-colors pressable:hover:bg-text/10 pressable:active:bg-text/15 aria-disabled:cursor-not-allowed aria-disabled:text-text-faint";
/**
 * 한 번만 보이는 값 창의 바닥 주 버튼(SecretCopyButton). 옆의 `닫기`(Button md)와 밑변이 맞도록 Button md primary와 같은
 * 높이(터치 44px, 그 위 40px)·글자(14/500)·아이콘 쪽 여백이다.
 */
export const COPY_ACTION_MAIN = 'inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-control border border-transparent bg-accent ps-3.5 pe-4 font-medium text-accent-text transition-colors text-sm sm:h-10 [&_.lucide]:stroke-3 pressable:hover:bg-accent-hover pressable:active:bg-accent-active aria-disabled:cursor-not-allowed aria-disabled:bg-surface-hover aria-disabled:text-text-faint';

interface CopyButtonProps {
  onCopy: () => Promise<boolean> | boolean | void;
  /** 버튼의 이름이자 툴팁(`설치 명령 복사`). 비활성이어도 바뀌지 않는다. */
  title: string;
  /** 툴팁에 이름 대신 보일 것(복사할 값). 이름이 버튼에 글자로 보일 때만 쓴다. */
  hint?: string;
  /** 비활성일 때 툴팁에 보일 이유(`연결 주소를 먼저 입력하세요`). */
  disabledReason?: string;
  className: string;
  children?: ReactNode;
  disabled?: boolean;
  copiedDurationMs?: number;
  /** 대화 상자를 열 때 처음 포커스를 받는다(`data-autofocus`, useOverlay·UserDialog의 약속). */
  autoFocus?: boolean;
}

export function CopyButton({
  onCopy,
  title,
  hint,
  disabledReason,
  className,
  children,
  disabled = false,
  copiedDurationMs = 3000,
  autoFocus,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  const handleClick = async () => {
    if (disabled) return;
    const didCopy = await onCopy();
    if (didCopy === false) return;

    setCopied(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setCopied(false), copiedDurationMs);
  };

  // 성공은 아이콘이 바뀌어 보이고, 화면 낭독기에는 늘 그려 둔 상태 줄이 말한다(토스트를 띄우지 않는 복사가 성공을 알리지 못했다).
  // 상태 줄은 버튼 안에 두고 버튼을 relative로 한다: 밖에 두면 sr-only(absolute)가 대화 상자 기준으로 놓여 창이 스크롤되었다.
  return (
    <Tooltip content={copied ? '복사했습니다' : disabled && disabledReason ? disabledReason : hint ?? title}><button
      type="button"
      onClick={handleClick}
      aria-disabled={disabled || undefined}
      className={`relative ${className}`}
      data-label={children ? '' : undefined}
      data-autofocus={autoFocus || undefined}
      aria-label={title}
    >
      {/* 두 아이콘을 한 칸에 겹쳐 두고 서로 엇갈려 바꾼다(순간 교체는 눌렸는지 놓치기 쉬웠다). 색은 버튼 글자색을 따른다:
          강조색 채움 위의 ok 초록은 대비가 모자랐다. */}
      <span aria-hidden="true" className="grid place-items-center *:col-start-1 *:row-start-1 *:transition-[opacity,scale] *:duration-200 *:ease-out">
        <Copy className={copied ? 'scale-50 opacity-0' : ''} />
        <Check className={copied ? '' : 'scale-50 opacity-0'} />
      </span>
      {children}
      <span role="status" className="sr-only">{copied ? '복사했습니다' : ''}</span>
    </button></Tooltip>
  );
}
