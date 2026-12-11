import { useId, type CSSProperties } from 'react';
import { TINT_ALPHA, hatchPattern, markProps, safeId, type LevelMark } from './levelMarks';

/**
 * HTML 안의 표지 한 칸 — 크기는 className·style이 정한다(스파크라인 막대, 상태 코드 띠, 범례 견본).
 * 테두리는 2px 선을 상자 가장자리에 두어 안쪽 1px만 보인다(svg가 넘침을 자른다).
 */
export function LevelBlock({ mark, className = '', style }: { mark: LevelMark; className?: string; style?: CSSProperties }) {
  const id = safeId(useId());
  const props = markProps(mark);
  return (
    <svg aria-hidden="true" className={`${props.className} ${className}`} style={{ ...props.style, ...style }}>
      {mark.shape === 'hatch' && <defs>{hatchPattern(id, mark)}</defs>}
      {mark.shape === 'outline'
        ? <rect width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth={2} />
        : <rect width="100%" height="100%" fill={mark.shape === 'hatch' ? `url(#${id})` : 'currentColor'} fillOpacity={mark.shape === 'tint' ? TINT_ALPHA : undefined} />}
      {(mark.shape === 'hatch' || mark.shape === 'tint') && <rect width="100%" height={1} fill="currentColor" />}
    </svg>
  );
}
