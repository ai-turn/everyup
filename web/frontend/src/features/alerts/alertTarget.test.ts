import { describe, expect, it } from 'vitest';
import type { AlertRule } from '../../services/api';
import { alertRuleNewPath, alertRulesPath, alertTargetInitial, matchesAlertTarget, parseAlertTarget, type AlertTarget } from './alertTarget';

const targets: AlertTarget[] = [
  { kind: 'direct', serviceId: 'svc 1' },
  { kind: 'agent', agentId: 'a1', serviceKey: 'web/api' },
  { kind: 'infrastructure', resourceId: 'res-1' },
];

const query = (path: string) => new URLSearchParams(path.split('?')[1]);

describe('alert target links', () => {
  it('round-trips every target kind through the URL, including characters that need escaping', () => {
    for (const target of targets) {
      expect(parseAlertTarget(query(alertRulesPath(target)))).toEqual(target);
    }
  });

  it('ignores a target with a missing id', () => {
    expect(parseAlertTarget(new URLSearchParams('target=agent&agentId=a1'))).toBeNull();
    expect(parseAlertTarget(new URLSearchParams('target=direct&serviceId='))).toBeNull();
    expect(parseAlertTarget(new URLSearchParams('target=unknown&serviceId=x'))).toBeNull();
  });

  it('keeps the target when opening a prefilled new-rule form', () => {
    const params = query(alertRuleNewPath(targets[1], { category: 'metric', metricName: 'http.server.duration' }));
    expect(params.get('tab')).toBe('rules');
    expect(params.get('new')).toBe('metric');
    expect(params.get('metricName')).toBe('http.server.duration');
    expect(parseAlertTarget(params)).toEqual(targets[1]);
  });
});

describe('alertTargetInitial', () => {
  it('fills the form from the filtered target', () => {
    expect(alertTargetInitial(null)).toEqual({});
    expect(alertTargetInitial(targets[2])).toEqual({ ruleCategory: 'resource', agentId: 'res-1' });
    expect(alertTargetInitial(targets[1])).toEqual({ agentId: 'a1', serviceKey: 'web/api' });
  });
});

describe('matchesAlertTarget', () => {
  const rule = (patch: Partial<AlertRule>) => patch as AlertRule;

  it('does not count a container rule as a rule on the infrastructure resource with the same id', () => {
    const infra = targets[2];
    expect(matchesAlertTarget(rule({ agentId: 'res-1' }), infra)).toBe(true);
    expect(matchesAlertTarget(rule({ agentId: 'res-1', serviceKey: 'web' }), infra)).toBe(false);
  });

  it('needs both collector and key for a container', () => {
    const target = targets[1];
    expect(matchesAlertTarget(rule({ agentId: 'a1', serviceKey: 'web/api' }), target)).toBe(true);
    expect(matchesAlertTarget(rule({ agentId: 'a2', serviceKey: 'web/api' }), target)).toBe(false);
  });
});
