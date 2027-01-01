import { describe, expect, it } from 'vitest';
import type { AlertRule } from '../../services/api';
import { alertRuleNewPath, alertRulesPath, alertTargetInitial, alertTargetPath, coversOutage, matchesAlertTarget, parseAlertTarget, ruleAppliesTo, thresholdRules, type AlertTarget } from './alertTarget';
import type { TargetNames } from './ruleDisplay';

const targets: AlertTarget[] = [
  { kind: 'direct', serviceId: 'svc 1' },
  { kind: 'agent', agentId: 'a1', serviceKey: 'web/api' },
  { kind: 'infrastructure', resourceId: 'res-1' },
  { kind: 'monitor', serviceId: 'svc 1' },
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

// 백엔드의 규칙 조회(repository_alert_rule.go)와 같은 범위인지 유형마다 본다.
describe('ruleAppliesTo', () => {
  const rule = (patch: Partial<AlertRule>) => patch as AlertRule;
  const kinds = (row: AlertRule) => targets.filter((target) => ruleAppliesTo(row, target)).map((target) => target.kind);

  it('counts rules on every target where the backend judges them', () => {
    expect(kinds(rule({ type: 'service', metric: 'http_status' }))).toEqual(['agent', 'monitor']);
    expect(kinds(rule({ type: 'service', metric: 'container_down' }))).toEqual(['agent']);
    expect(kinds(rule({ type: 'service', metric: 'cert_days_left' }))).toEqual(['monitor']);
    expect(kinds(rule({ type: 'log', metric: 'log_level' }))).toEqual(['direct', 'agent']);
    expect(kinds(rule({ type: 'log', metric: 'api_status_code' }))).toEqual(['direct', 'agent']);
    expect(kinds(rule({ type: 'service', metric: 'otel_metric' }))).toEqual(['direct', 'agent']);
    expect(kinds(rule({ type: 'resource', metric: 'cpu' }))).toEqual(['infrastructure']);
    expect(kinds(rule({ type: 'request', metric: 'error_rate' }))).toEqual([]);
    expect(kinds(rule({ type: 'resource', metric: 'cpu', isSystem: true }))).toEqual([]);
  });

  it('includes rules on the whole Docker server for its containers, but not rules on another target', () => {
    const container = targets[1];
    expect(ruleAppliesTo(rule({ type: 'log', metric: 'log_level', agentId: 'a1' }), container)).toBe(true);
    expect(ruleAppliesTo(rule({ type: 'request', metric: 'error_rate', agentId: 'a1' }), container)).toBe(true);
    expect(ruleAppliesTo(rule({ type: 'resource', metric: 'cpu', agentId: 'a1' }), container)).toBe(false);
    expect(ruleAppliesTo(rule({ type: 'log', metric: 'log_level', agentId: 'a2' }), container)).toBe(false);
    expect(ruleAppliesTo(rule({ type: 'service', metric: 'http_status', serviceId: 'other' }), targets[3])).toBe(false);
  });
});

// e2e uptime-alerts·uptime-checks에서 옮겼다. 규칙 탭으로 넘기는 링크는 e2e(Docker 대상)가 본다.
describe('thresholdRules', () => {
  const rule = (id: string, fields: Partial<AlertRule> = {}) => ({ id, isEnabled: true, metric: 'response_time', ...fields }) as AlertRule;
  const responseTime = new Set(['response_time'] as const);

  for (const [target, fields, other] of [
    [targets[0], { serviceId: 'svc 1' }, { serviceId: 'other' }],
    [targets[1], { agentId: 'a1', serviceKey: 'web/api' }, { agentId: 'other', serviceKey: 'web/api' }],
  ] as const) {
    it(`keeps only enabled rules for the exact ${target.kind} target and metric`, () => {
      const rules = [rule('Exact', fields), rule('Disabled', { ...fields, isEnabled: false }), rule('Global'), rule('Other target', other), rule('Other metric', { ...fields, metric: 'cpu' })];
      expect(thresholdRules(rules, target, responseTime).map((r) => r.id)).toEqual(['Exact']);
    });
  }

  it('includes rules for every target only when asked (certificate days left)', () => {
    const cert = new Set(['cert_days_left'] as const);
    const rules = [rule('Global', { metric: 'cert_days_left' })];
    expect(thresholdRules(rules, targets[0], cert)).toEqual([]);
    expect(thresholdRules(rules, targets[0], cert, undefined, true).map((r) => r.id)).toEqual(['Global']);
  });

  it('matches the metric name when one is given', () => {
    const rules = [rule('A', { serviceId: 'svc 1', metricName: 'a' }), rule('B', { serviceId: 'svc 1', metricName: 'b' })];
    expect(thresholdRules(rules, targets[0], responseTime, 'b').map((r) => r.id)).toEqual(['B']);
  });
});

describe('alertTargetPath', () => {
  const rule = (patch: Partial<AlertRule>): AlertRule => ({
    id: '1', name: 'r', type: 'resource', metric: 'cpu', operator: 'gt', threshold: 80, duration: 5, severity: 'warning',
    isEnabled: true, isSystem: false, cooldown: 300, channelIds: [], createdAt: '', updatedAt: '', ...patch,
  });
  const names = {
    agentServices: [{ agentId: 'a1', key: 'shop:api', name: 'api', agentName: 'a1' }],
    agents: [{ id: 'a1', name: 'a1', serverId: 'srv-1' }],
    directServices: [{ id: 'app-1', name: 'orders', serverId: 'srv-2' }],
    infrastructureResources: [{ id: 'res-1', name: 'db', serverId: 'srv-3' }],
    uptimeMonitors: [{ id: 'mon-1', name: 'Checkout', serverId: 'srv-4' }],
    databases: [{ id: 'db-1', name: 'orders-db', serverId: 'srv-5' }],
    servers: [{ id: 'srv-5', name: 'shop-01' }], complete: true,
  } as unknown as TargetNames;

  it('opens the chart each rule watches', () => {
    expect(alertTargetPath(rule({ agentId: 'res-1' }), names)).toBe('/servers/srv-3/infrastructure');
    expect(alertTargetPath(rule({ type: 'service', metric: 'status_change', serviceId: 'mon-1' }), names)).toBe('/servers/srv-4/monitors/mon-1');
    expect(alertTargetPath(rule({ type: 'request', metric: 'error_rate', serviceId: 'app-1' }), names)).toBe('/servers/srv-2/apps/app-1?tab=requests');
    expect(alertTargetPath(rule({ type: 'service', metric: 'otel_metric', serviceId: 'app-1' }), names)).toBe('/servers/srv-2/apps/app-1?tab=metrics');
    expect(alertTargetPath(rule({ type: 'log', metric: 'log_level', agentId: 'a1', serviceKey: 'shop:api' }), names)).toBe('/servers/srv-1/containers/shop%3Aapi?tab=logs');
  });

  it('opens the DB tab for a database rule, which no infrastructure target lists', () => {
    const db = rule({ metric: 'db_attention' });
    expect(alertTargetPath({ ...db, serviceId: 'db-1' }, names)).toBe('/servers/srv-5/databases?db=db-1');
    expect(alertTargetPath({ ...db, agentId: 'srv-5' }, names)).toBe('/servers/srv-5/databases');
    expect(alertTargetPath(db, names)).toBeNull();
    expect(ruleAppliesTo({ ...db, agentId: 'srv-5' }, { kind: 'infrastructure', resourceId: 'srv-5' })).toBe(false);
    expect(ruleAppliesTo(db, { kind: 'infrastructure', resourceId: 'srv-5' })).toBe(false);
  });

  it('has no link for every target, a system rule, or a deleted one', () => {
    expect(alertTargetPath(rule({}), names)).toBeNull();
    expect(alertTargetPath(rule({ isSystem: true, type: 'system' }), names)).toBeNull();
    expect(alertTargetPath(rule({ type: 'request', metric: 'error_rate', serviceId: 'gone' }), names)).toBeNull();
  });
});

describe('coversOutage', () => {
  const rule = (fields: Partial<AlertRule> = {}): AlertRule => ({ id: 'r', name: 'r', type: 'service', metric: 'http_status', operator: 'gte', threshold: 400, duration: 3, severity: 'critical', isEnabled: true, isSystem: false, cooldown: 0, channelIds: [], createdAt: '', updatedAt: '', ...fields });
  it('takes the rule of this monitor and the rule for every target', () => {
    expect(coversOutage(rule({ serviceId: 'm1' }), 'm1')).toBe(true);
    expect(coversOutage(rule(), 'm1')).toBe(true);
    // 체크 실패는 저장된 연산자를 보지 않는다.
    expect(coversOutage(rule({ operator: 'lt' }), 'm1')).toBe(true);
  });
  it('leaves out rules that never see this outage', () => {
    for (const fields of [{ serviceId: 'm2' }, { agentId: 'a', serviceKey: 'web' }, { metric: 'cert_days_left' }, { metric: 'response_time' }] as Partial<AlertRule>[]) {
      expect(coversOutage(rule(fields), 'm1')).toBe(false);
    }
  });
});
