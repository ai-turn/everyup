import { describe, expect, it } from 'vitest';
import { signalList } from '../telemetry/signals';
import { isServersListPath, legacyAgentPath, legacyAppPath } from './serverPaths';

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
    expect(['infrastructure', 'logs', 'api', 'services', undefined].map((tab) => legacyAgentPath('agent_demo_01', tab))).toEqual([
      '/servers/agent_demo_01/infrastructure', '/servers/agent_demo_01/logs', '/servers/agent_demo_01/api', '/servers/agent_demo_01', '/servers/agent_demo_01',
    ]);
  });
});

describe('signalList', () => {
  it('names every signal that moves with an app', () => {
    expect(signalList(['logs', 'traces', 'metrics'])).toBe('로그, API 요청, 메트릭');
  });
});

describe('isServersListPath', () => {
  it('treats the list and the list with the add panel as the same screen', () => {
    for (const path of ['/servers', '/servers/', '/servers/new', '/everyup/demo/servers', '/everyup/demo/servers/new']) {
      expect(isServersListPath(path), path).toBe(true);
    }
  });

  it('treats everything else as leaving', () => {
    for (const path of ['/', '/alerts', '/servers/s1', '/servers/new/extra', '/servers/s1/uptime', '/myservers', '/everyup/demo/settings']) {
      expect(isServersListPath(path), path).toBe(false);
    }
  });
});
