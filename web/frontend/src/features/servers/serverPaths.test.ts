import { describe, expect, it } from 'vitest';
import { signalList } from '../telemetry/signals';
import {
  legacyAgentPath, legacyAppPath, legacyContainerPath, legacyEnvironmentsPath, legacyServerTabPath, legacyTargetPath, withLegacyLocation,
} from './serverPaths';

// e2e legacy-routes에서 옮긴 주소 바꾸기 규칙. 실제 이동(replace, 뒤로 가기, 대상 조회)은 legacy-routes가 대표로 본다.
describe('legacyAppPath', () => {
  it('maps the old app tab to the app page tab and keeps the rest of the query', () => {
    expect(legacyAppPath('s1', 'a1', 'logs', '?traceId=t1&range=24h')).toBe('/servers/s1/apps/a1?tab=logs&traceId=t1&range=24h');
    expect(legacyAppPath('s1', 'a1', 'api', '?traceId=t1&range=24h')).toBe('/servers/s1/apps/a1?tab=requests&traceId=t1&range=24h');
    expect(legacyAppPath('s1', 'a1', 'metrics', '?range=24h')).toBe('/servers/s1/apps/a1?tab=metrics&range=24h');
  });

  it('turns the old api traces view into the traces tab and drops the old tab key', () => {
    expect(legacyAppPath('s1', 'a1', 'api', '?tab=traces&range=1h')).toBe('/servers/s1/apps/a1?tab=traces&range=1h');
    expect(legacyAppPath('s1', 'a1', 'api', '?tab=list')).toBe('/servers/s1/apps/a1?tab=requests');
  });
});

describe('legacyAgentPath', () => {
  it('keeps the server tabs that exist and sends the rest to the overview', () => {
    expect(['infrastructure', 'logs', 'api', 'metrics', 'services', undefined].map((tab) => legacyAgentPath('agent_demo_01', tab))).toEqual([
      '/servers/agent_demo_01/infrastructure', '/servers/agent_demo_01/logs', '/servers/agent_demo_01/api', '/servers/agent_demo_01/metrics',
      '/servers/agent_demo_01', '/servers/agent_demo_01',
    ]);
  });
});

describe('legacyTargetPath', () => {
  it('sends a monitor to its page, an app to its tab, and an infrastructure resource to the tab', () => {
    expect(legacyTargetPath('uptime', 'uptime_mock_docs', 'server_mock_staging_host_01', '')).toBe('/servers/server_mock_staging_host_01/monitors/uptime_mock_docs');
    expect(legacyTargetPath('logs', 'observed_mock_checkout', 'edge', '?range=6h&pattern=abc')).toBe('/servers/edge/apps/observed_mock_checkout?tab=logs&range=6h&pattern=abc');
    expect(legacyTargetPath('api', 'orders', 'edge', '?traceId=abc')).toBe('/servers/edge/apps/orders?tab=requests&traceId=abc');
    expect(legacyTargetPath('infrastructure', 'infra_mock_db_01', 'db', '?range=6h')).toBe('/servers/db/infrastructure');
  });
});

describe('withLegacyLocation', () => {
  it('keeps the query and hash, without repeating a query the path already carries', () => {
    expect(withLegacyLocation('/servers/s/monitors/m', '?range=24h', '#history')).toBe('/servers/s/monitors/m?range=24h#history');
    expect(withLegacyLocation('/servers/s/apps/a?tab=logs&range=6h', '?range=6h', '#latest')).toBe('/servers/s/apps/a?tab=logs&range=6h#latest');
  });
});

describe('other legacy addresses', () => {
  it('sends a target under a server tab to the tab', () => {
    expect(legacyServerTabPath('server_mock_edge_host_01', 'infrastructure')).toBe('/servers/server_mock_edge_host_01/infrastructure');
  });

  it('turns the Docker environment list into the Docker servers in the server list, keeping the query', () => {
    expect(legacyEnvironmentsPath('?q=prod')).toBe('/servers?q=prod&connection=docker');
    expect(legacyEnvironmentsPath('')).toBe('/servers?connection=docker');
    // 옛 `Docker 연결`은 서버 목록이 Docker Collector 설치 패널로 연다(ServersPage).
    expect(legacyEnvironmentsPath('?connect=docker')).toBe('/servers?connect=docker&connection=docker');
  });

  it('keeps a container key with an encoded slash as it was in the address', () => {
    expect(legacyContainerPath('agent_demo_01', '/services/agent_demo_01/shop%3Apayment-worker')).toBe('/servers/agent_demo_01/containers/shop%3Apayment-worker');
    expect(legacyContainerPath('docker-host', '/services/docker-host/svc%252Fraw/')).toBe('/servers/docker-host/containers/svc%252Fraw');
  });
});

describe('signalList', () => {
  it('names every signal that moves with an app', () => {
    // 저장된 순서와 상관없이 화면 순서다.
    expect(signalList(['logs', 'metrics', 'traces'])).toBe('API 요청, 로그, 메트릭');
  });
});
