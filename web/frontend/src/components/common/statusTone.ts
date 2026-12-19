// 상태 모양의 종류. 색과 모양은 StatusShape 한 곳에서 정한다. 컴포넌트 파일에서 타입만 따로 두어 fast refresh 규칙을 피한다.
export type StatusTone = 'healthy' | 'warn' | 'error' | 'idle';

/**
 * 목록에서 상태 라벨의 글자색(DESIGN.md §5.1): 장애·확인 필요는 상태색, 정상은 덜 칠한 muted, 대기는 faint.
 * 모두 같은 `text`면 예외(초대 만료, 비활성)가 정상 줄 사이에서 눈에 띄지 않는다.
 */
export const STATUS_TEXT: Record<StatusTone, string> = { error: 'text-crit-text', warn: 'text-attn-text', healthy: 'text-text-muted', idle: 'text-text-faint' };

/**
 * 상태 모양 위에 덧붙는 뜻. 점선 동그라미(idle)는 `대기` 한 뜻이고, 같은 대기 칸에 드는 다른 사정은 각자의 모양이다(DESIGN.md §5.1).
 * 정렬·합치기는 여전히 tone으로 하고, 모양만 바뀐다. recovered는 healthy 칸이다.
 */
export type StatusMark = 'paused' | 'maintenance' | 'recovered';
