import { expect, it } from 'vitest';
import { causePath, outagesPath, type ServerRow } from './serverStatus';

const monitor = { kind: 'monitor', id: 'm', state: 'error', to: '/servers/s/monitors/m' };
const container = { kind: 'container', id: 'c', state: 'error', to: '/servers/s/containers/c' };
const warn = { kind: 'infrastructure', id: 'i', state: 'warn', to: '/servers/s/infrastructure' };
const row = (issues: object[], id = 's', state = 'error') => ({ server: { id }, state, issues }) as unknown as ServerRow;

it('leads the cause of an outage to its one target, or to the overview when there are several', () => {
  expect(causePath(row([container, warn]), '/servers/s/logs')).toBe(container.to);
  expect(causePath(row([monitor, container]), '/servers/s/logs')).toBe('/servers/s');
});

it('has no cause link where the cause is already on the screen, or without an outage', () => {
  expect(causePath(row([container]), '/servers/s')).toBeUndefined();
  expect(causePath(row([container]), '/servers/s/containers')).toBeUndefined();
  expect(causePath(row([monitor, container]), '/servers/s/containers')).toBe('/servers/s');
  expect(causePath(row([warn], 's', 'warn'), '/servers/s/logs')).toBeUndefined();
});

it('leads the outage count to the one outage, its server, or the servers with an outage', () => {
  expect(outagesPath([row([warn])], [])).toBeUndefined();
  expect(outagesPath([row([monitor])], [{ targetPath: monitor.to, id: 7 }])).toBe('/incidents/7');
  expect(outagesPath([row([container])], [])).toBe(container.to);
  expect(outagesPath([row([monitor, container])], [])).toBe('/servers/s');
  expect(outagesPath([row([monitor]), row([container], 't')], [])).toBe('/servers?status=error');
});
