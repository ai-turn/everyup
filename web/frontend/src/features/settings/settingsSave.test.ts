import { describe, expect, it } from 'vitest';
import type { AppSettings } from '../../services/api';
import { planSettingSave, readSetting, settingValueLabel, shortensRetention } from './settingsSave';

const loaded: AppSettings = {
  alerts: { consecutiveFailures: 5, ackNotify: false },
  retention: { metrics: '30d', logs: '30d', auditDays: 365 },
  system: { collectInterval: 60 },
};

describe('planSettingSave', () => {
  it('saves nothing when settings were never loaded', () => {
    expect(planSettingSave(null, 'metrics', '90d')).toBeNull();
    expect(planSettingSave(null, 'ackNotify', true)).toBeNull();
  });

  it('sends only the changed field, never its siblings', () => {
    expect(planSettingSave(loaded, 'metrics', '90d')!.patch).toEqual({ retention: { metrics: '90d' } });
    expect(planSettingSave(loaded, 'logs', '1d')!.patch).toEqual({ retention: { logs: '1d' } });
    expect(planSettingSave(loaded, 'auditDays', 30)!.patch).toEqual({ retention: { auditDays: 30 } });
    expect(planSettingSave(loaded, 'ackNotify', true)!.patch).toEqual({ alerts: { ackNotify: true } });
    expect(planSettingSave(loaded, 'consecutiveFailures', 1)!.patch).toEqual({ alerts: { consecutiveFailures: 1 } });
    expect(planSettingSave(loaded, 'collectInterval', 15)!.patch).toEqual({ system: { collectInterval: 15 } });
  });

  it('keeps every other loaded value in the optimistic copy', () => {
    const { next } = planSettingSave(loaded, 'metrics', '90d')!;
    expect(next).toEqual({ ...loaded, retention: { ...loaded.retention, metrics: '90d' } });
    expect(readSetting(next, 'logs')).toBe('30d');
    expect(loaded.retention.metrics).toBe('30d');
  });
});

describe('shortensRetention', () => {
  it('asks only when a retention period gets shorter', () => {
    expect(shortensRetention('metrics', '1y', '90d')).toBe(true);
    expect(shortensRetention('metrics', '30d', '1y')).toBe(false);
    expect(shortensRetention('logs', '7d', '1d')).toBe(true);
    expect(shortensRetention('auditDays', 365, 180)).toBe(true);
    expect(shortensRetention('auditDays', 90, 90)).toBe(false);
    expect(shortensRetention('collectInterval', 60, 15)).toBe(false);
  });

  it('labels values the way the controls do', () => {
    expect(settingValueLabel('metrics', '1y')).toBe('1년');
    expect(settingValueLabel('auditDays', 365)).toBe('1년');
    expect(settingValueLabel('collectInterval', 300)).toBe('5분');
    expect(settingValueLabel('ackNotify', false)).toBe('꺼짐');
  });
});
