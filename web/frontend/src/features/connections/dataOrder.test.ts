import { expect, test } from 'vitest';
import type { ConnectedAgent } from '../../services/api';
import { APP_TABS } from '../servers/app/appTabs';
import { SERVER_CAPABILITIES } from '../servers/serverPaths';
import { enabledCapabilities } from '../services/setupGuide';
import { DATA_ORDER } from './connectCopy';

// 데이터 종류는 어디서나 같은 순서다(DESIGN.md §3.11 규칙 2).
test('data kinds come from the symptom to the host', () => {
  expect(DATA_ORDER).toEqual(['uptime', 'api', 'logs', 'metrics', 'infrastructure']);
});

test('server tabs, app tabs and the Docker collection range follow it', () => {
  expect(SERVER_CAPABILITIES.map(({ key }) => key)).toEqual(DATA_ORDER);
  // 앱에는 업타임과 인프라가 없고, 트레이스는 API 요청과 같은 데이터다.
  expect([...new Set(APP_TABS.map(({ capability }) => capability))]).toEqual(['api', 'logs', 'metrics']);
  // 저장된 프로필의 순서와 상관없다. 빈 프로필은 전체다.
  const enabled = (capabilities: string[]) => enabledCapabilities({ profile: { kind: 'custom', capabilities } } as unknown as ConnectedAgent);
  expect(enabled(['uptime', 'infrastructure', 'logs', 'api'])).toEqual(['uptime', 'api', 'logs', 'infrastructure']);
  expect(enabled([])).toEqual(DATA_ORDER);
});
