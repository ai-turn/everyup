import { LEVEL_MARK, LevelBlock } from '../../../components/charts';

/**
 * `error`·`warn` 라벨 앞에 막대와 같은 표지 견본을 둔다: 채움·테두리가 무엇인지 여기서 읽힌다.
 * 이름은 로그 행·필터와 같은 mono 소문자다(2026-12-20 소유자 결정): 표 머리만 `오류`·`경고`라 한 화면에 레벨 이름이 둘이었다.
 */
export function LevelLabel({ level, className = '' }: { level: 'error' | 'warn'; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap font-mono ${className}`}>
      <LevelBlock mark={LEVEL_MARK[level]} className="size-2.5 shrink-0" />
      {level}
    </span>
  );
}
