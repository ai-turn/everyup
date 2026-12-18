import { describe, expect, it } from 'vitest';
import type { AgentServiceFlat, ObservedService, OtelMetricName } from '../../services/api';
import {
  boardSummary, listWithRest, metricKind, metricTitle, orderMetrics, orderTargets, serverMetricTargets, targetFromParams, targetParams, type MetricReport,
} from './metricPresentation';

describe('metric labels', () => {
  it('names the kind of value instead of the OTel type', () => {
    expect(['gauge', 'sum', 'histogram'].map(metricKind)).toEqual(['현재 값', '합계', '분포']);
    // An unknown type has no better word than its own name.
    expect(metricKind('summary')).toBe('summary');
  });

  it('titles a known metric and keeps an unknown name as is', () => {
    expect(metricTitle({ metricName: 'queue.messages.pending' })).toBe('대기 중인 메시지');
    expect(metricTitle({ metricName: 'custom.thing' })).toBe('custom.thing');
  });
});

const report = (over: Partial<MetricReport> = {}): MetricReport => ({ count: 2, breached: [], recovered: 0, incomplete: false, ...over });

describe('metric board targets', () => {
  const apps = [{ id: 'a1', name: 'orders-api', isActive: true }] as ObservedService[];
  const containers = [{ key: 'k:1', name: 'api' }, { key: 'k2', name: 'redis' }] as AgentServiceFlat[];

  it('lists apps then the containers that send metrics, with links that keep the range', () => {
    const targets = serverMetricTargets({ serverId: 's1', apps, agentId: 'g1', containers, sending: new Set(['api']), range: '24h' });
    expect(targets.map(t => [t.id, t.kind, t.name, t.to])).toEqual([
      ['app:a1', 'app', 'orders-api', '/servers/s1/apps/a1?tab=metrics&range=24h'],
      ['container:k:1', 'container', 'api', '/servers/s1/containers/k%3A1?tab=metrics&range=24h'],
    ]);
  });

  it('keeps the container the address picked while the sending list is unknown, and every container when it failed', () => {
    const keep = serverMetricTargets({ serverId: 's1', apps: [], agentId: 'g1', containers, sending: new Set(), keep: 'container:k2', range: '6h' });
    expect(keep.map(t => t.id)).toEqual(['container:k2']);
    expect(serverMetricTargets({ serverId: 's1', apps: [], agentId: 'g1', containers, range: '6h' })).toHaveLength(2);
    // Without a Docker Collector there are no containers to read.
    expect(serverMetricTargets({ serverId: 's1', apps: [], containers, range: '6h' })).toEqual([]);
  });

  it('reads and writes the target in the address, keeping only the range', () => {
    expect(targetFromParams(new URLSearchParams('app=a1&range=1h'))).toBe('app:a1');
    expect(targetFromParams(new URLSearchParams('container=k%3A1'))).toBe('container:k:1');
    expect(targetFromParams(new URLSearchParams('range=1h'))).toBeNull();
    const current = new URLSearchParams('range=24h&app=a1&metric=x&metricSearch=q');
    expect(targetParams(current, 'container:k:1').toString()).toBe('range=24h&container=k%3A1');
    expect(targetParams(current, null).toString()).toBe('range=24h');
    expect(targetParams(new URLSearchParams('app=a1'), 'app:a2').toString()).toBe('app=a2');
  });
});

describe('metric board order and summary', () => {
  const targets = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' }];

  it('puts breached then recovered targets first and keeps the given order among equals', () => {
    const reports = { b: report({ recovered: 1 }), c: report({ breached: ['x'] }), d: report({ breached: ['y'] }) };
    expect(orderTargets(targets, reports).map(t => t.id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('counts metrics, names breached ones with their target and notes pending targets', () => {
    const summary = boardSummary(targets.slice(0, 2), { a: report({ count: 3, breached: ['CPU'], recovered: 2 }) });
    expect(summary).toEqual({ count: 3, breached: ['A CPU'], recovered: 2, incomplete: true });
    // One target: the board already says whose metrics these are.
    expect(boardSummary([targets[0]], { a: report({ breached: ['CPU'] }) }).breached).toEqual(['CPU']);
  });

  it('shortens long lists', () => {
    expect(listWithRest(['a', 'b'])).toBe('a · b');
    expect(listWithRest(['a', 'b', 'c', 'd', 'e'])).toBe('a · b · c 외 2개');
  });

  it('orders charts by state, pins, group and name', () => {
    const m = (metricName: string, breached = false) => ({ metricName, metricType: 'gauge', breached }) as OtelMetricName;
    const metrics = [m('app.z'), m('jvm.memory.used'), m('http.server.duration'), m('app.a'), m('queue.depth', true)];
    const ranks: Record<string, number> = { 'app.z': 1, 'app.a': -1 };
    const order = orderMetrics(metrics, item => ranks[item.metricName], [JSON.stringify(['app.a', 'gauge', ''])]);
    expect(order.map(item => item.metricName)).toEqual(['queue.depth', 'app.z', 'app.a', 'http.server.duration', 'jvm.memory.used']);
  });
});
