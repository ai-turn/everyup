import { expect, it } from 'vitest';
import type { AgentServiceFlat, ConnectedAgent, LogServiceSummary, ObservedService } from '../../services/api';
import { allLogRows, withLogSummaries } from './logServiceRows';

const summary = (serviceId: string, error: number, errorLastHour: number): LogServiceSummary =>
  ({ serviceId, serviceName: serviceId, error, errorLastHour, warn: 0, buckets: [] });

it('puts the app erroring in the last hour above one that erred more earlier, then 24h errors', () => {
  const rows = ['old', 'now', 'quiet', 'more'].map((id) => ({ key: `direct:${id}`, name: id, to: '' }));
  const { rows: sorted } = withLogSummaries(rows, [summary('old', 50, 0), summary('now', 3, 3), summary('more', 60, 0)], []);
  expect(sorted.map((row) => row.name)).toEqual(['now', 'more', 'old', 'quiet']);
});

it('gives every summary a row, so the list adds up to the overview count', () => {
  const app = (id: string, signals: string[]) => ({ id, name: id, serverId: 'edge', signals, isActive: true }) as ObservedService;
  const fromContainer = (serviceName: string, error: number): LogServiceSummary => ({ ...summary('', error, 0), serviceId: undefined, agentId: 'docker', serviceName });
  const summaries = [summary('orders', 5, 0), summary('detached', 2, 0), fromContainer('shop/api', 7), fromContainer('shop/gone', 1)];
  const base = allLogRows({
    apps: [app('orders', ['logs']), app('waiting', ['logs']), app('detached', ['metrics']), app('metrics-only', ['metrics'])],
    servers: null, agents: [{ id: 'docker', serverId: 'prod' } as ConnectedAgent],
    containers: [{ agentId: 'docker', name: 'shop/api', key: 'compose:shop/api' } as AgentServiceFlat], summaries,
  });
  const { rows } = withLogSummaries(base, summaries, []);
  expect(rows.map(row => [row.name, row.summary?.error])).toEqual([['shop/api', 7], ['orders', 5], ['detached', 2], ['shop/gone', 1], ['waiting', undefined]]);
  // 목록에서 사라진 컨테이너는 열 페이지가 없어 그 서버의 로그 탭으로 간다.
  expect(rows.filter(row => row.container).map(row => row.to)).toEqual(['/servers/prod/containers/compose%3Ashop%2Fapi?tab=logs&range=24h', '/servers/prod/logs']);
});
