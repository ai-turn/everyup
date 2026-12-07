import { expect, test } from 'vitest';
import type { AgentCollectionCapability, ConnectedAgent } from '../../services/api';
import type { CollectorSetupStatus } from '../../services/api/agents';
import { setupGuide } from './setupGuide';

const at = '2026-12-07T00:00:00Z';
const available = { state: 'available' as const };
const agent = (capabilities: AgentCollectionCapability[]): ConnectedAgent => ({
  id: 'a', name: 'a', lastSeenAt: at, createdAt: at, updatedAt: at,
  profile: { kind: capabilities.length ? 'custom' : 'all-in-one', capabilities },
  capabilities: { checkedAt: at, host: { btf: true }, containerMonitoring: available, hostMetrics: available, automaticTracing: available, contextPropagation: available },
});
const status = (signals: string[]): CollectorSetupStatus => ({
  connected: true, configApplied: true, desiredHash: 'h', appliedHash: 'h', profile: { kind: 'all-in-one', capabilities: [] },
  signals: signals.map((signal) => ({ serviceName: 's', signal, firstReceivedAt: at, lastReceivedAt: at })),
});

test('the full collection range (empty capabilities) is not complete until every signal arrives', () => {
  // `every([])`가 true라 진행 표시가 연결 직후 `기능 확인` 완료가 됐다(server-add#11).
  expect(setupGuide(agent([]), status([]))).toMatchObject({ requiredReady: 1, requiredTotal: 4, requiredComplete: false });
  expect(setupGuide(agent([]), status(['uptime', 'logs', 'infrastructure', 'traces', 'metrics'])).requiredComplete).toBe(true);
});

test('a custom range only waits for what it collects', () => {
  expect(setupGuide(agent(['uptime', 'logs']), status(['uptime', 'logs']))).toMatchObject({ requiredTotal: 2, requiredComplete: true });
  expect(setupGuide(agent(['uptime', 'logs']), status(['uptime']), false).basicAwaitingData).toBe(true);
});
