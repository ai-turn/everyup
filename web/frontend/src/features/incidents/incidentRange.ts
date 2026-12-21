import type { GlobalTimeRange } from '../../components/common';

/** The shortest supported range that contains the start, with a day as the upper limit. */
export function incidentRange(startedAt: string, now: number): GlobalTimeRange {
  const elapsed = now - Date.parse(startedAt);
  return elapsed < 3_600_000 ? '1h' : elapsed < 21_600_000 ? '6h' : '24h';
}
