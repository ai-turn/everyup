import { expect, it } from 'vitest';
import { ownerOf, type ServerTarget } from './serverTargets';

it('tells an app from a container of the same name', () => {
  const app: ServerTarget = { id: 'app:a1', kind: 'app', name: 'orders', source: { kind: 'direct', observedServiceId: 'a1' } };
  const container: ServerTarget = { id: 'container:k1', kind: 'container', name: 'orders', source: { kind: 'agent', agentId: 'd1', serviceKey: 'k1' } };
  // 앱의 로그에도 앱이 스스로 밝힌 서비스 이름이 있다.
  expect(ownerOf([container, app], { serviceId: 'a1', serviceName: 'orders' })).toBe(app);
  expect(ownerOf([app, container], { serviceId: '', agentId: 'd1', serviceName: 'orders' })).toBe(container);
  expect(ownerOf([app, container], { agentId: 'd2', serviceName: 'orders' })).toBeUndefined();
});
