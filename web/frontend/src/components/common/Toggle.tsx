import { Tooltip } from './Tooltip';

interface ToggleProps {
	checked: boolean;
	onChange: (checked: boolean) => void;
	disabled?: boolean;
	title?: string;
	ariaLabel?: string;
}

export function Toggle({ checked, onChange, disabled = false, title, ariaLabel }: ToggleProps) {
  return (
    <Tooltip content={title}><button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      // 켜짐은 강조색(라디오·체크박스와 같은 선택 색), 꺼짐은 control-border(표면 위 3:1)다. 켜짐을 정상 초록으로 칠하면
      // 성공 수치·완료 표시와 같은 색이 되어 상태로 읽혔다. 비활성은 투명도를 걸지 않는다(DESIGN.md §4.1 비활성). before는 시각 크기는 그대로 두고 터치 영역만 44px로 넓힌다.
      // 강제 색상 모드는 배경을 Canvas로 덮어 켜짐이 사라진다. 토글만 forced-color-adjust를 끄고 시스템 색으로 칠한다:
      // 트랙은 CanvasText 안쪽 선(외곽선은 포커스 링 자리라 비워 둔다), 켜짐은 Highlight 채움 + HighlightText 손잡이, 꺼짐은 Canvas + CanvasText 손잡이.
      className={`relative w-9 h-5 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed cursor-pointer before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] forced-colors:forced-color-adjust-none forced-colors:shadow-[inset_0_0_0_1px_CanvasText] forced-colors:outline-[CanvasText] ${
      checked ? 'bg-accent forced-colors:bg-[Highlight]' : 'bg-control forced-colors:bg-[Canvas]'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-surface shadow transition-transform ${
          checked ? 'translate-x-4 forced-colors:bg-[HighlightText]' : 'translate-x-0 forced-colors:bg-[CanvasText]'
        }`}
      />
    </button></Tooltip>
  );
}
