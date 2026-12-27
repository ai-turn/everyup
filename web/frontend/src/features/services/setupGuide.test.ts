import { expect, test } from 'vitest';
import type { AgentCollectionCapability, ConnectedAgent } from '../../services/api';
import type { CollectorSetupStatus } from '../../services/api/agents';
import { receivesTelemetry, setupGuide } from './setupGuide';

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

test('settled needs every expected signal arriving now, and no failed status request', () => {
  // 서버 개요가 이 값으로 가이드 자리를 정한다(소유자 결정 4). 오래전에 받은 신호는 `수신 중`이 아니다.
  const fresh = (signals: string[]): CollectorSetupStatus => ({ ...status(signals), signals: status(signals).signals.map((s) => ({ ...s, lastReceivedAt: new Date().toISOString() })) });
  expect(setupGuide(agent(['uptime', 'logs']), fresh(['uptime', 'logs'])).settled).toBe(true);
  expect(setupGuide(agent(['uptime', 'logs']), fresh(['uptime', 'logs']), true).settled).toBe(false);
  expect(setupGuide(agent(['uptime', 'logs']), status(['uptime', 'logs'])).settled).toBe(false);
  expect(setupGuide(agent(['uptime', 'logs']), fresh(['uptime'])).settled).toBe(false);
});

test('arriving data settles the steps even before the collector reports its capabilities', () => {
  // 기능 보고가 없는 Collector(데모 edge-node)는 다섯 신호가 모두 수집 중인데 단계가 `확인 중`이었다.
  const unreported = { ...agent([]), capabilities: undefined };
  const fresh = status(['uptime', 'logs', 'infrastructure', 'traces', 'metrics']);
  fresh.signals = fresh.signals.map((s) => ({ ...s, lastReceivedAt: new Date().toISOString() }));
  expect(setupGuide(unreported, fresh)).toMatchObject({ basicState: 'ready', tracingState: 'ready', requiredComplete: true, settled: true });
  // 데이터가 아직 없으면 보고를 기다린다(`확인 중`).
  expect(setupGuide(unreported, status([]))).toMatchObject({ basicState: 'waiting', tracingState: 'waiting', basicAwaitingData: false });
});

test('detailed collection needs a scope that receives app data', () => {
  expect([[], ['uptime', 'logs'], ['uptime', 'api'], ['metrics']].map((scope) => receivesTelemetry(agent(scope as AgentCollectionCapability[])))).toEqual([true, false, true, true]);
});

test('a server that cannot run automatic API collection settles without it', () => {
  const now = new Date().toISOString();
  const fresh = (signals: string[]): CollectorSetupStatus => ({ ...status(signals), signals: status(signals).signals.map((s) => ({ ...s, lastReceivedAt: now })) });
  const blocked = (reason: string): ConnectedAgent => ({ ...agent([]), capabilities: { ...agent([]).capabilities!, automaticTracing: { state: 'unavailable', reason } } });
  const others = ['uptime', 'logs', 'infrastructure', 'metrics'];
  for (const reason of ['unsupported_kernel', 'btf_missing', 'unsupported_arch', 'observer_not_installed']) {
    expect(setupGuide(blocked(reason), fresh(others))).toMatchObject({ requiredReady: 3, requiredTotal: 3, requiredComplete: true, settled: true, tracingUnsupported: true });
  }
  expect(setupGuide(blocked('btf_missing'), fresh(others)).collected).toEqual(['uptime', 'logs', 'metrics', 'infrastructure']);
  // 상세 수집으로 들어온 API 요청은 센다. 나머지가 덜 끝났으면 접지 않는다.
  expect(setupGuide(blocked('btf_missing'), fresh([...others, 'traces']))).toMatchObject({ receiving: 5, settled: true });
  expect(setupGuide(blocked('btf_missing'), fresh([...others, 'traces'])).collected).toContain('api');
  expect(setupGuide(blocked('btf_missing'), fresh(['uptime', 'logs', 'metrics'])).settled).toBe(false);
  // 고칠 수 있는 문제는 필수로 남는다.
  expect(setupGuide(blocked('docker_unreachable'), fresh(others))).toMatchObject({ requiredReady: 3, requiredTotal: 4, settled: false });
});
