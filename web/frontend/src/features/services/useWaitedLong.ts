import { useEffect, useState } from 'react';

/** 이 시간이 지나도 아무것도 오지 않으면 확인할 것을 보인다. */
const SILENT_AFTER_MS = 2 * 60_000;

/** 기다리기 시작한 때부터 SILENT_AFTER_MS가 지났는가. since가 없으면 이 화면을 연 때부터 센다. */
export function useWaitedLong(since?: string) {
  const [startedAt] = useState(() => since ? Date.parse(since) : Date.now());
  const [late, setLate] = useState(() => Date.now() - startedAt >= SILENT_AFTER_MS);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), Math.max(0, startedAt + SILENT_AFTER_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [startedAt]);
  return late;
}
