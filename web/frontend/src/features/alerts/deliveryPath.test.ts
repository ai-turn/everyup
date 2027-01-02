import { describe, expect, it } from 'vitest';
import type { AlertRule } from '../../services/api';
import { deliveryPaths } from './deliveryPath';
import type { TargetNames } from './ruleDisplay';

const now = Date.parse('2027-01-03T12:00:00Z');
const recent = '2027-01-03T11:50:00Z', old = '2027-01-01T12:00:00Z';
const oldRange = 'from=2027-01-01T11:00:00Z&to=2027-01-01T17:00:00Z';

const names = {
  agents: [{ id: 'a1', name: 'prod', serverId: 's1' }],
  agentServices: [
    { agentId: 'a1', key: 'shop:web', name: 'shop/web' },
    { agentId: 'a1', key: 'x:twin', name: 'twin' }, { agentId: 'a1', key: 'y:twin', name: 'twin' },
  ],
  directServices: [{ id: 'app1', name: 'orders', serverId: 's2' }],
  uptimeMonitors: [{ id: 'mon', name: 'Checkout', serverId: 's2' }],
  infrastructureResources: [{ id: 'host', name: 'db', serverId: 's2' }],
  databases: [{ id: 'd1', name: 'orders-db', serverId: 's2' }],
  servers: [{ id: 's2', name: 'api' }], complete: true,
} as unknown as TargetNames;

const rule = (patch: Partial<AlertRule>) => ({ id: 'r', type: 'service', metric: 'http_status', isSystem: false, ...patch }) as AlertRule;
const metric = (patch: Partial<AlertRule> = {}) => rule({ metric: 'otel_metric', metricName: 'queue.size', metricUnit: '{message}', ...patch });
const paths = (r: AlertRule | null, sent: Partial<Parameters<typeof deliveryPaths>[0]> = {}) =>
  deliveryPaths({ ruleId: 'r', createdAt: recent, ...sent }, r ? [r] : [], names, now);

describe('deliveryPaths', () => {
  it('opens the outage of an alert that has one, and links the target at that time', () => {
    expect(paths(rule({ serviceId: 'mon' }), { incidentId: 'b-5' })).toEqual({ row: '/incidents/b-5', target: '/servers/s2/monitors/mon?range=1h' });
    expect(paths(null, { incidentId: '12' })).toEqual({ row: '/incidents/12', target: null });
  });

  it('opens the overview of a container around the time of its alert', () => {
    const down = rule({ metric: 'container_down' });
    expect(paths(down, { serviceId: 'a1/shop:web' })).toEqual({ row: '/servers/s1/containers/shop%3Aweb?range=1h', target: null });
    expect(paths(down, { serviceId: 'a1/shop:web', createdAt: old }).row).toBe(`/servers/s1/containers/shop%3Aweb?${oldRange}`);
  });

  it('opens the metric of a metric alert, enlarged', () => {
    const query = 'tab=metrics&metric=queue.size&metricUnit=%7Bmessage%7D';
    expect(paths(metric({ serviceId: 'app1' }), { createdAt: old }).row).toBe(`/servers/s2/apps/app1?${query}&${oldRange}`);
    expect(paths(metric({ agentId: 'a1', serviceKey: 'shop:web' })).row).toBe(`/servers/s1/containers/shop%3Aweb?${query}&range=1h`);
  });

  it('finds the target by name when the alert of a rule on every target carries no ID', () => {
    expect(paths(metric(), { serviceName: 'orders' }).row).toContain('/servers/s2/apps/app1?');
    expect(paths(metric(), { serviceName: 'shop/web' }).row).toContain('/containers/shop%3Aweb?');
    expect(paths(metric(), { serviceName: 'twin' }).row).toBeNull();
    expect(paths(rule({ type: 'log', metric: 'log_level' }), { serviceId: 'a1:shop/web', serviceName: 'shop/web' }).row).toBe('/servers/s1/containers/shop%3Aweb?tab=logs&range=1h');
  });

  it('opens the infrastructure and the database at that time', () => {
    expect(paths(rule({ type: 'resource', metric: 'cpu' }), { hostId: 'host' }).row).toBe('/servers/s2/infrastructure?range=1h');
    expect(paths(rule({ type: 'resource', metric: 'db_attention' }), { serviceId: 'd1' }).row).toBe('/servers/s2/databases?db=d1&range=1h');
  });

  it('leads nowhere when the rule or the target is gone, or the alert is about EveryUp itself', () => {
    const nowhere = { row: null, target: null };
    expect(paths(null, { serviceId: 'a1/shop:web' })).toEqual(nowhere);
    expect(paths(rule({ metric: 'container_down' }), { serviceId: 'a1/gone' })).toEqual(nowhere);
    expect(paths(metric({ serviceId: 'gone' }))).toEqual(nowhere);
    expect(paths(rule({ type: 'system', metric: 'status_change', isSystem: true }))).toEqual(nowhere);
  });
});
