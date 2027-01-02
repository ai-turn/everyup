import { describe, expect, it } from 'vitest';
import type { AgentServiceFlat, ObservedService, OtelMetricName } from '../../services/api';
import {
  matchOpened, momentLinks, momentRange, openedFirst, summaryHeadline, metricKind, metricRole, metricTitle, orderMetrics, serverMetricTargets, targetFromParams, targetParams,
} from './metricPresentation';

describe('metric labels', () => {
  it('names the kind of value instead of the OTel type', () => {
    expect(['gauge', 'sum', 'histogram'].map(metricKind)).toEqual(['현재 값', '합계', '분포']);
    // An unknown type has no better word than its own name.
    expect(metricKind('summary')).toBe('summary');
  });

  it('titles a known metric and spells out an unknown one', () => {
    expect(metricTitle({ metricName: 'queue.messages.pending' })).toBe('대기 중인 메시지');
    expect(metricTitle({ metricName: 'process.cpu.utilization' })).toBe('프로세스 CPU 사용률');
    // 사전에 없는 이름도 점 이름 그대로 두지 않고 마디를 띄어 읽는다.
    expect(metricTitle({ metricName: 'app.orders.created_total' })).toBe('App orders created total');
  });
});

describe('metric board targets', () => {
  const apps = [{ id: 'a1', name: 'orders-api', isActive: true }] as ObservedService[];
  const containers = [{ key: 'k:1', name: 'api' }, { key: 'k2', name: 'redis' }] as AgentServiceFlat[];

  it('lists apps then every container, with links that keep the range', () => {
    const targets = serverMetricTargets({ serverId: 's1', apps, agentId: 'g1', containers, range: '24h' });
    expect(targets.map(t => [t.id, t.kind, t.name, t.to])).toEqual([
      ['app:a1', 'app', 'orders-api', '/servers/s1/apps/a1?tab=metrics&range=24h'],
      ['container:k:1', 'container', 'api', '/servers/s1/containers/k%3A1?tab=metrics&range=24h'],
      ['container:k2', 'container', 'redis', '/servers/s1/containers/k2?tab=metrics&range=24h'],
    ]);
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

describe('metric board order', () => {
  it('orders charts by state, pins, group and name', () => {
    const m = (metricName: string, breached = false) => ({ metricName, metricType: 'gauge', breached }) as OtelMetricName;
    const metrics = [m('app.z'), m('jvm.memory.used'), m('http.server.duration'), m('app.a'), m('queue.depth', true)];
    const ranks: Record<string, number> = { 'app.z': 1, 'app.a': -1 };
    const order = orderMetrics(metrics, item => ranks[item.metricName], [JSON.stringify(['app.a', 'gauge', ''])]);
    expect(order.map(item => item.metricName)).toEqual(['queue.depth', 'app.z', 'app.a', 'http.server.duration', 'jvm.memory.used']);
  });

  // 같은 분류 안은 이름이 아니라 신호 역할 순서다: 두 worker의 같은 메트릭이 같은 칸에 온다.
  it('orders a group by signal role: throughput, latency, queue', () => {
    const m = (metricName: string, metricType: string) => ({ metricName, metricType }) as OtelMetricName;
    const order = orderMetrics([m('queue.messages.pending', 'gauge'), m('messaging.process.duration', 'histogram'), m('billing.jobs.completed', 'sum')], () => 0, []);
    expect(order.map(item => item.metricName)).toEqual(['billing.jobs.completed', 'messaging.process.duration', 'queue.messages.pending']);
    expect(metricRole(m('http.server.active_requests', 'sum'))).toBe(3);
    expect(metricRole(m('app.errors', 'sum'))).toBe(1);
  });
});

describe('summary headline counts only metrics that have a threshold', () => {
  it('no threshold anywhere is neutral, not "0 over"', () => {
    expect(summaryHeadline({ count: 2, breached: 0, unset: 2, unknown: 0 })).toEqual({ text: '기준이 설정된 메트릭 없음', tone: 'neutral' });
  });
  it('all within thresholds is green', () => {
    expect(summaryHeadline({ count: 3, breached: 0, unset: 0, unknown: 0 })).toEqual({ text: '모든 메트릭 기준 이내', tone: 'ok' });
    expect(summaryHeadline({ count: 5, breached: 0, unset: 2, unknown: 0 })).toEqual({ text: '기준이 있는 메트릭 3개 모두 기준 이내', tone: 'ok', rest: '기준 미설정 2개' });
  });
  // 기준 초과는 서버 판정과 같은 확인 필요(attn)다. 기준 미설정 개수는 판정 글자에서 뗀다.
  it('breaches name the judged total and the unset rest', () => {
    expect(summaryHeadline({ count: 9, breached: 1, unset: 5, unknown: 0 })).toEqual({ text: '기준 초과 1개', tone: 'attn', rest: '기준 미설정 5개' });
    expect(summaryHeadline({ count: 4, breached: 2, unset: 0, unknown: 0 })).toEqual({ text: '기준 초과 2개', tone: 'attn' });
  });
  it('undecided metrics never read as all clear', () => {
    expect(summaryHeadline({ count: 3, breached: 0, unset: 0, unknown: 1 }).tone).toBe('neutral');
  });
  it('failed thresholds never read as nothing over', () => {
    expect(summaryHeadline({ count: 3, breached: 0, unset: 0, unknown: 3, rulesFailed: true })).toEqual({ text: '기준 초과 여부 확인 불가', tone: 'neutral' });
  });
});

describe('the moment pinned on a large chart', () => {
  const MIN = 60_000;
  const noon = Date.parse('2027-01-02T12:00:00Z');
  const minutes = (range: ReturnType<typeof momentRange>) => range.split('/').map(at => (Date.parse(at) - noon) / MIN);

  it('opens five minutes on each side, or one point when a point is longer', () => {
    const now = noon + 600 * MIN;
    expect(minutes(momentRange(noon, MIN, now))).toEqual([-5, 5]);
    expect(minutes(momentRange(noon, 90 * MIN, now))).toEqual([-90, 90]);
  });

  it('never ends after now', () => {
    expect(minutes(momentRange(noon, MIN, noon + 2 * MIN))).toEqual([-5, 2]);
    expect(minutes(momentRange(noon, MIN, noon))).toEqual([-5, 0]);
  });

  it('links only to the data the target sends', () => {
    const range = momentRange(noon, MIN, noon + 600 * MIN);
    const container = { serverId: 's1', source: { kind: 'agent' as const, agentId: 'a1', serviceKey: 'shop:api' } };
    const app = { serverId: 's1', source: { kind: 'direct' as const, observedServiceId: 'o1' } };
    const tos = (...args: Parameters<typeof momentLinks>) => momentLinks(...args).map(link => link.to);
    const time = 'from=2027-01-02T11:55:00Z&to=2027-01-02T12:05:00Z';
    // 모르는 동안에는 둘 다 둔다.
    expect(tos(container, range)).toEqual([`/servers/s1/containers/shop%3Aapi?tab=logs&${time}`, `/servers/s1/containers/shop%3Aapi?tab=requests&${time}`]);
    expect(tos(container, range, ['logs', 'metrics'])).toHaveLength(1);
    expect(tos(app, range, ['traces', 'metrics'])).toEqual([`/servers/s1/apps/o1?tab=requests&${time}`]);
    expect(tos(app, range, ['metrics'])).toEqual([]);
  });
});

describe('the metric opened in place', () => {
  it('matches the address by name, type and unit', () => {
    const list: Pick<OtelMetricName, 'metricName' | 'metricType' | 'unit'>[] = [{ metricName: 'm', metricType: 'gauge', unit: 'By' }, { metricName: 'm', metricType: 'gauge', unit: 'MB' }, { metricName: 'm', metricType: 'sum', unit: '' }];
    const match = (metric: string, metricType: string | null = null, metricUnit: string | null = null) => matchOpened(list, { metric, metricType, metricUnit }).length;
    expect([match('m'), match('m', 'gauge'), match('m', 'gauge', 'MB'), match('m', 'sum'), match('x')]).toEqual([3, 2, 1, 1, 0]);
  });

  it('moves the opened card to the start of its row, so no gap is left before it', () => {
    const open = (at: string, columns: number) => openedFirst('abcdef'.split(''), item => item === at, columns).join('');
    expect([open('c', 3), open('e', 3), open('a', 3), open('x', 3), open('e', 1)]).toEqual(['cabdef', 'abcedf', 'abcdef', 'abcdef', 'abcdef']);
  });
});
