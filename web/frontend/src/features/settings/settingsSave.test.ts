import { describe, expect, it } from 'vitest';
import type { AppSettings } from '../../services/api';
import { cleanupTime, settingOptions, settingPatch, settingValueLabel, shortenWarning } from './settingsSave';

const loaded: AppSettings = {
  alerts: { consecutiveFailures: 5, ackNotify: false, followingRules: 0 },
  retention: { metrics: '30d', logs: '30d', apiRequestsDays: 14, spansDays: 7, otelMetricsDays: 7, systemMetrics: '7d', auditDays: 365, nextCleanupAt: '2026-12-26T00:00:00' },
  system: { collectInterval: 60 },
};

describe('settingPatch', () => {
  it('saves nothing when settings were never loaded', () => {
    expect(settingPatch(null, 'metrics', '90d')).toBeNull();
    expect(settingPatch(null, 'ackNotify', true)).toBeNull();
  });

  it('sends only the changed field, never its siblings', () => {
    expect(settingPatch(loaded, 'metrics', '90d')).toEqual({ retention: { metrics: '90d' } });
    expect(settingPatch(loaded, 'logs', '1d')).toEqual({ retention: { logs: '1d' } });
    expect(settingPatch(loaded, 'auditDays', 30)).toEqual({ retention: { auditDays: 30 } });
    expect(settingPatch(loaded, 'ackNotify', true)).toEqual({ alerts: { ackNotify: true } });
    expect(settingPatch(loaded, 'consecutiveFailures', 1)).toEqual({ alerts: { consecutiveFailures: 1 } });
    expect(settingPatch(loaded, 'collectInterval', 15)).toEqual({ system: { collectInterval: 15 } });
  });
});

const evening = new Date('2026-12-25T21:00:00');
const using = (retention: Partial<AppSettings['retention']>): AppSettings => ({ ...loaded, retention: { ...loaded.retention, ...retention } });

describe('shortenWarning', () => {
  it('speaks only when a retention period gets shorter, and says what is deleted and when', () => {
    expect(shortenWarning(using({ metrics: '1y' }), 'metrics', '90d', evening))
      .toBe('90일보다 오래된 업타임 체크 기록은 내일 00:00에 삭제되고 되돌릴 수 없습니다. 90일 업타임은 그대로 남습니다. 디스크 사용량은 바로 줄지 않습니다.');
    expect(shortenWarning(loaded, 'logs', '1d', evening)).toBe('1일보다 오래된 로그는 내일 00:00에 삭제되고 되돌릴 수 없습니다. 디스크 사용량은 바로 줄지 않습니다.');
    expect(shortenWarning(loaded, 'auditDays', 180)).toMatch(/^180일보다 오래된 감사 로그는 /);
    expect(shortenWarning(loaded, 'otelMetricsDays', 3)).toMatch(/^3일보다 오래된 메트릭은 /);
    expect(shortenWarning(loaded, 'systemMetrics', '1d')).toMatch(/^1일보다 오래된 인프라 기록은 /);
    expect(shortenWarning(loaded, 'metrics', '1y')).toBeUndefined();
    expect(shortenWarning(loaded, 'auditDays', 365)).toBeUndefined();
    expect(shortenWarning(loaded, 'collectInterval', 15)).toBeUndefined();
  });

  it('compares units the way the server does', () => {
    expect(shortenWarning(using({ logs: '36h' }), 'logs', '1d')).toBeDefined();
    expect(shortenWarning(using({ logs: '12h' }), 'logs', '1d')).toBeUndefined();
    expect(shortenWarning(using({ logs: '14' }), 'logs', '7d')).toBeDefined();
  });
});

describe('cleanupTime', () => {
  it('says the day and time where the reader is', () => {
    expect(cleanupTime('2026-12-26T09:00:00', evening)).toBe('내일 09:00');
    expect(cleanupTime('2026-12-25T23:00:00', evening)).toBe('오늘 23:00');
  });

  it('moves on a day when the screen stayed open past the cleanup', () => {
    expect(cleanupTime('2026-12-25T09:00:00', evening)).toBe('내일 09:00');
    expect(cleanupTime('2026-12-20T23:00:00', evening)).toBe('오늘 23:00');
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
