import { expect, test } from 'vitest';
import type { ConnectedAgent, InfrastructureResource, ObservedService, Server, UptimeMonitor } from '../../services/api';
import { buildServerRows, type ServerRow } from './serverStatus';
import { connectionLine, connectionText, dockerLogsOnly, emptyReason, missingText } from './serverText';

// 서버 목록은 연결하지 않은 기능의 칸을 비우고 이름 아래에 한 번만 적는다. `-`는 연결했지만 값이 아직 없다는 뜻이고 툴팁이 까닭을 말한다.
const at = '2026-12-02T00:00:00Z';
const server = (id: string): Server => ({ id, name: id, createdAt: at, updatedAt: at });
const monitor = (serverId: string) => ({ id: `m-${serverId}`, name: 'm', serverId, type: 'http', url: 'https://x.test', interval: 30, isActive: true, status: 'healthy' }) as UptimeMonitor;
const host = (serverId: string) => ({ id: `r-${serverId}`, name: serverId, serverId, isActive: true, adapter: 'otel-collector', lastSeenAt: new Date().toISOString(), createdAt: at, updatedAt: at }) as InfrastructureResource;
const app = (serverId: string): ObservedService => ({ id: `a-${serverId}`, name: 'api', serverId, signals: ['logs'], isActive: true, lastSeenAt: new Date().toISOString(), createdAt: at, updatedAt: at });
const agent = (id: string): ConnectedAgent => ({ id, name: id, serverId: id, version: '0.3.0', lastSeenAt: new Date().toISOString(), createdAt: at, updatedAt: at });

const rows = buildServerRows({
  servers: ['uptime-only', 'infra-only', 'everything', 'empty', 'docker', 'installing', 'mixed'].map(server),
  monitors: [monitor('uptime-only'), monitor('everything')],
  infrastructure: [host('infra-only'), host('everything'), host('mixed')],
  apps: [app('everything'), app('mixed')],
  agents: [agent('docker'), { ...agent('installing'), version: undefined }, { ...agent('mixed-collector'), serverId: 'mixed' }],
});
const rowOf = (id: string) => rows.find((row) => row.server.id === id)!;

test('names the features a server has not connected, once per row', () => {
  expect(missingText(rowOf('uptime-only'))).toBe('로그·인프라 미연결');
  expect(missingText(rowOf('infra-only'))).toBe('업타임·로그 미연결');
  expect(missingText(rowOf('everything'))).toBe('');
  // 아무것도 연결하지 않은 서버는 연결 줄(`연결한 대상 없음`)이 이미 말한다.
  expect(missingText(rowOf('empty'))).toBe('');
  // Docker Collector 설치를 기다리는 서버도 연결 줄(`Docker Collector 설치 대기`)이 말한다.
  expect(missingText(rowOf('installing'))).toBe('');
  expect(emptyReason(rowOf('installing'), 'errorLogs')).toBe('Docker Collector 설치 대기');
  // 상태 칸의 원인도 연결 줄과 같은 말을 되풀이하지 않는다.
  expect(connectionText(rowOf('installing'))).toBe('Docker Collector 설치 대기');
  expect(rowOf('installing').cause).toBeUndefined();
  expect(connectionText(rowOf('empty'))).toBe('연결한 대상 없음');
  expect(rowOf('empty').cause).toBeUndefined();
});

test('the connection line names every source of a mixed server', () => {
  // 혼합 서버는 목록의 `직접 연결` 필터에도 걸린다. 연결 줄이 Docker만 말하면 필터와 행이 어긋났다.
  expect(connectionText(rowOf('mixed'))).toBe('직접 연결 · Docker Collector');
  expect(connectionText(rowOf('docker'))).toBe('Docker Collector');
  expect(connectionText(rowOf('uptime-only'))).toBe('직접 연결 · 업타임 모니터 1개');
});

test('the list line keeps the connection first and drops what other columns already say', () => {
  const container = { id: 'c' } as unknown as ServerRow['targets']['containers'][number];
  const withContainers = (id: string): ServerRow => ({ ...rowOf(id), targets: { ...rowOf(id).targets, containers: [container, container] } });
  expect(connectionLine(rowOf('uptime-only'))).toBe('직접 연결 · 로그·인프라 미연결');
  expect(connectionLine(withContainers('mixed'))).toBe('직접 연결 · 컨테이너 2개 · 업타임 미연결');
  // 개수를 모르면 0개로 읽히지 않게 연결 방식을 쓴다.
  expect(connectionLine({ ...withContainers('mixed'), containersUnknown: true })).toBe('직접 연결 · Docker Collector · 업타임 미연결');
  expect(connectionLine(rowOf('installing'))).toBe('Docker Collector 설치 대기');
  expect(connectionLine(rowOf('empty'))).toBe('연결한 대상 없음');
});

test('does not call a feature unconnected when its list failed to load', () => {
  const unknown: ServerRow = { ...rowOf('uptime-only'), unknownCapabilities: ['infrastructure'] };
  expect(missingText(unknown)).toBe('로그 미연결');
});

test('the dash says why a connected feature has no value yet', () => {
  expect(emptyReason(rowOf('uptime-only'), 'uptime')).toBe('아직 체크 기록이 없습니다');
  expect(emptyReason(rowOf('infra-only'), 'cpu')).toBe('아직 수집된 값이 없습니다');
  expect(emptyReason(rowOf('everything'), 'errorLogs')).toBe('아직 수집된 로그가 없습니다');
});

test('an error-log cell whose logs only come through Docker Collector links to the logs tab instead of a dash', () => {
  // Docker Collector의 로그는 오류 로그 열에 세지 않는다. `-`(값을 아직 모름)와 갈리도록 로그 탭 링크다.
  expect(dockerLogsOnly(rowOf('docker'))).toBe(true);
  expect(dockerLogsOnly(rowOf('everything'))).toBe(false);
  // 설치를 기다리는 Docker 서버는 아직 아무것도 받지 않았다: `-`(설치 대기)다.
  expect(dockerLogsOnly(rowOf('installing'))).toBe(false);
  // 로그를 연결하지 않은 서버는 빈칸이다.
  expect(dockerLogsOnly(rowOf('uptime-only'))).toBe(false);
});
