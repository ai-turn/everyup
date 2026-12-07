import { useCallback, useRef, useState } from 'react';

/** animate-spin 한 바퀴의 길이(Tailwind 기본 1s linear). 이보다 짧게 멈추면 아이콘이 기운 채로 제자리에 튄다. */
const SPIN_TURN_MS = 1000;

/**
 * Briefly flags `spinning=true` after invoking `action`, then resets after
 * `durationMs`. Used to give refresh buttons a tactile spin animation so
 * users can see the click was acknowledged even if the underlying fetch
 * resolves from cache instantly.
 *
 * 기본값은 정확히 한 바퀴다. 2026-12-07까지 600ms라 216°에서 멈추고 0°로 튀었다.
 */
export function useSpinAction(action: () => void, durationMs = SPIN_TURN_MS) {
  const [spinning, setSpinning] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const trigger = useCallback(() => {
    action();
    if (timer.current) clearTimeout(timer.current);
    setSpinning(true);
    timer.current = setTimeout(() => setSpinning(false), durationMs);
  }, [action, durationMs]);

  return { spinning, trigger };
}
