import { describe, expect, it } from 'vitest';
import type { AppSettings } from '../../services/api';
import { planSettingSave, readSetting, settingOptions, settingValueLabel, shortenWarning } from './settingsSave';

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

  it('keeps every other loaded value in the copy drawn after saving', () => {
    const { next } = planSettingSave(loaded, 'metrics', '90d')!;
    expect(next).toEqual({ ...loaded, retention: { ...loaded.retention, metrics: '90d' } });
    expect(readSetting(next, 'logs')).toBe('30d');
    expect(loaded.retention.metrics).toBe('30d');
  });
});

describe('shortenWarning', () => {
  it('speaks only when a retention period gets shorter, and names what is deleted', () => {
    expect(shortenWarning('metrics', '1y', '90d')).toBe('90일보다 오래된 업타임 체크 기록은 서버 시간으로 다음 자정에 삭제되고 되돌릴 수 없습니다.');
    expect(shortenWarning('logs', '7d', '1d')).toMatch(/^1일보다 오래된 로그는 /);
    expect(shortenWarning('auditDays', 365, 180)).toMatch(/^180일보다 오래된 감사 로그는 /);
    expect(shortenWarning('metrics', '30d', '1y')).toBeUndefined();
    expect(shortenWarning('auditDays', 90, 90)).toBeUndefined();
    expect(shortenWarning('collectInterval', 60, 15)).toBeUndefined();
  });

  it('compares units the way the server does', () => {
    expect(shortenWarning('logs', '36h', '1d')).toBeDefined();
    expect(shortenWarning('logs', '12h', '1d')).toBeUndefined();
    expect(shortenWarning('logs', '14', '7d')).toBeDefined();
  });
});

describe('settingOptions', () => {
  it('offers the default interval of a new install', () => {
    expect(settingOptions('collectInterval', 5)).toEqual([5, 15, 30, 60, 300]);
  });

  it('keeps a value set in config.json or the environment, in size order', () => {
    expect(settingOptions('collectInterval', 45)).toEqual([5, 15, 30, 45, 60, 300]);
    expect(settingOptions('metrics', '14d')).toEqual(['7d', '14d', '30d', '90d', '1y']);
    expect(settingOptions('logs', '12h')).toEqual(['12h', '1d', '3d', '7d', '30d']);
    expect(settingOptions('auditDays', 14)).toEqual([14, 30, 90, 180, 365]);
  });

  it('does not show one period twice when it is written differently', () => {
    expect(settingOptions('metrics', '365d')).toEqual(['7d', '30d', '90d', '365d']);
    expect(settingOptions('logs', '24h')).toEqual(['24h', '3d', '7d', '30d']);
  });
});

describe('settingValueLabel', () => {
  it('labels values the way the controls do', () => {
    expect(settingValueLabel('metrics', '1y')).toBe('1년');
    expect(settingValueLabel('metrics', '12h')).toBe('12시간');
    expect(settingValueLabel('logs', '14')).toBe('14일');
    expect(settingValueLabel('auditDays', 365)).toBe('1년');
    expect(settingValueLabel('collectInterval', 300)).toBe('5분');
    expect(settingValueLabel('collectInterval', 90)).toBe('1분 30초');
    expect(settingValueLabel('ackNotify', false)).toBe('꺼짐');
  });
});
