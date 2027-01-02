import { useState } from 'react';
import { MAX_PINS } from './metricPresentation';
import type { MetricSource } from './useMetricRead';

// 대상마다 고정한 메트릭. 이 브라우저에만 남는다.
const storageKey = (source: MetricSource) => `everyup:metric-pins:${JSON.stringify(source)}`;

function readPins(source: MetricSource): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(source)) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, MAX_PINS) : [];
  } catch { return []; }
}

export function useMetricPins() {
  // 저장할 수 없는 브라우저에서도 화면을 떠날 때까지는 고른 대로다.
  const [changed, setChanged] = useState<Record<string, string[]>>({});
  const pinsOf = (source: MetricSource) => changed[storageKey(source)] ?? readPins(source);
  const toggle = (source: MetricSource, id: string) => {
    const pins = pinsOf(source);
    const next = pins.includes(id) ? pins.filter(pin => pin !== id) : [...pins, id].slice(0, MAX_PINS);
    setChanged(old => ({ ...old, [storageKey(source)]: next }));
    try { localStorage.setItem(storageKey(source), JSON.stringify(next)); } catch { /* Session preferences still work without storage. */ }
  };
  return { pinsOf, toggle };
}
