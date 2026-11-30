import { describe, expect, it } from 'vitest';
import type { AgentServiceFlat } from '../services/api';
import { COLLECTOR_FRESH_FOR_MS, dockerUptimeState, isCollectorFresh } from './operationalStatus';

describe('isCollectorFresh', () => {
  const now = Date.parse('2026-11-30T00:00:00Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it('is fresh strictly inside the window', () => {
    expect(isCollectorFresh(ago(COLLECTOR_FRESH_FOR_MS - 1), now)).toBe(true);
    expect(isCollectorFresh(ago(COLLECTOR_FRESH_FOR_MS), now)).toBe(false);
  });

  it('treats a missing or unparsable time as stale', () => {
    expect(isCollectorFresh(undefined, now)).toBe(false);
    expect(isCollectorFresh('not a date', now)).toBe(false);
  });
});

describe('dockerUptimeState', () => {
  const service = (patch: Partial<AgentServiceFlat>) =>
    ({ silenced: false, seen: true, healthy: true, observedAt: new Date().toISOString(), ...patch }) as AgentServiceFlat;

  it('checks pause, then first report, then freshness, then health', () => {
    expect(dockerUptimeState(service({ silenced: true, seen: false }))).toBe('paused');
    expect(dockerUptimeState(service({ seen: false, healthy: false }))).toBe('waiting');
    expect(dockerUptimeState(service({ healthy: false, observedAt: '2020-01-01T00:00:00Z' }))).toBe('stale');
    expect(dockerUptimeState(service({ healthy: false }))).toBe('down');
    expect(dockerUptimeState(service({}))).toBe('up');
  });
});
