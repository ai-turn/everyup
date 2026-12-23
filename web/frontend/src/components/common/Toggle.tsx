import { useContext } from 'react';
import { ViewerLockContext } from './controlSize';
import { Tooltip } from './Tooltip';

interface ToggleProps {
	checked: boolean;
	onChange: (checked: boolean) => void;
	disabled?: boolean;
	/** 저장 중. 누름을 무시하지만 모양은 그대로다: 누를 때마다 비활성 회색이 깜박이지 않게(알림 규칙·채널 목록). */
	busy?: boolean;
	title?: string;
	ariaLabel?: string;
}

export function Toggle({ checked, onChange, disabled: disabledProp = false, busy = false, title, ariaLabel }: ToggleProps) {
  // 읽기 전용 계정이면 감싼 ViewerLock의 이유. 스위치는 켜짐·꺼짐을 보이는 자리라 숨기지 않고, 꺼진 채 툴팁이 이유를 말한다.
  const locked = useContext(ViewerLockContext);
  const disabled = disabledProp || locked !== undefined;
  return (
    <Tooltip content={locked ?? title}><button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      // 꺼진 토글은 네이티브 disabled가 아니라 aria-disabled다: 저장 중(알림 규칙·채널) 토글을 끄면 포커스가 body로 떨어졌고,
      // 이유 툴팁(서버 추가의 `로그 또는 API 요청 수집에 필요합니다`)이 키보드로 닿지 않았다. 누름은 여기서 무시한다.
      onClick={() => { if (!disabled && !busy) onChange(!checked); }}
      aria-disabled={disabled || busy || undefined}
      aria-busy={busy || undefined}
      // 켜짐은 강조색(라디오·체크박스와 같은 선택 색), 꺼짐은 control-border(표면 위 3:1)다. 켜짐을 정상 초록으로 칠하면
      // 성공 수치·완료 표시와 같은 색이 되어 상태로 읽혔다. before는 시각 크기는 그대로 두고 터치 영역만 44px로 넓힌다.
      // 비활성은 투명도 없이 채움을 바꾼다(DESIGN.md §4.1 비활성): 트랙 border-strong + 손잡이 control-border, 그림자 없음.
      // 켜짐·꺼짐은 손잡이 자리가 말한다(읽기 전용 계정도 규칙이 켜졌는지 읽어야 한다). 전에는 쉴 때와 모양이 같아 커서로만 갈렸다.
      // 비활성은 data-disabled(prop·ViewerLock)와 :disabled(환경 설정의 fieldset disabled) 둘 다 같은 모양이다. 저장 중(busy)은 모양을 바꾸지 않는다.
      // 강제 색상 모드는 배경을 Canvas로 덮어 켜짐이 사라진다. 토글만 forced-color-adjust를 끄고 시스템 색으로 칠한다:
      // 트랙은 CanvasText 안쪽 선(외곽선은 포커스 링 자리라 비워 둔다), 켜짐은 Highlight 채움 + HighlightText 손잡이, 꺼짐은 Canvas + CanvasText 손잡이,
      // 비활성은 Canvas 트랙에 GrayText 선과 손잡이다.
      data-disabled={disabled || undefined}
      className={`relative block w-9 h-5 shrink-0 rounded-full transition-colors cursor-pointer aria-disabled:cursor-not-allowed before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] forced-colors:forced-color-adjust-none forced-colors:outline-[CanvasText] forced-colors:shadow-[inset_0_0_0_1px_CanvasText] ${
      checked ? 'bg-accent pressable:hover:bg-accent-hover pressable:active:bg-accent-active forced-colors:bg-[Highlight]' : 'bg-control pressable:hover:bg-control-hover pressable:active:bg-control-active forced-colors:bg-[Canvas]'
      } [&:is(:disabled,[data-disabled])]:bg-border-strong forced-colors:[&:is(:disabled,[data-disabled])]:bg-[Canvas] forced-colors:[&:is(:disabled,[data-disabled])]:shadow-[inset_0_0_0_1px_GrayText] [&:is(:disabled,[data-disabled])>span]:bg-control [&:is(:disabled,[data-disabled])>span]:shadow-none forced-colors:[&:is(:disabled,[data-disabled])>span]:bg-[GrayText]`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-surface shadow transition-transform ${
          checked ? 'translate-x-4 forced-colors:bg-[HighlightText]' : 'translate-x-0 forced-colors:bg-[CanvasText]'
        }`}
      />
    </button></Tooltip>
  );
}
