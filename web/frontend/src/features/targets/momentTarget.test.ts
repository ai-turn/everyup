import { describe, expect, it } from 'vitest';
import type { IncidentCompare, TimelineIncident } from '../../services/api';
import type { ServerRow } from '../servers/serverStatus';
import { incidentMoment, lastIncident } from '../incidents/useIncidentMoment';
import { appMoment, containerMoment, hostMoment, serverMoment } from './momentTarget';

const row = (connected: { logs?: boolean; api?: boolean; docker?: boolean }) => ({
  server: { id: 's1', name: 'shop' },
  capabilities: { logs: connected.logs ? 'healthy' : null, api: connected.api ? 'healthy' : null },
  targets: { apps: [{ id: 'o1', name: 'orders' }], containers: [{ agentId: 'a1', key: 'shop:api', name: 'shop/api' }], ...(connected.docker && { docker: { id: 'a1' } }) },
}) as unknown as ServerRow;

describe('where a pinned moment leads', () => {
  it('an app and a container get only the data they send', () => {
    expect(appMoment('s1', { id: 'o1', signals: ['traces', 'metrics'] })).toEqual({ requests: '/servers/s1/apps/o1?tab=requests' });
    expect(appMoment('s1', { id: 'o1', signals: ['metrics'] })).toEqual({});
    expect(containerMoment('s1', 'shop:api', ['logs', 'metrics'])).toEqual({ logs: '/servers/s1/containers/shop%3Aapi?tab=logs' });
    // 모르는 동안에는 둘 다 둔다.
    expect(Object.keys(containerMoment('s1', 'shop:api'))).toEqual(['logs', 'requests']);
  });

  it('a server gets its connected tabs, and its containers only from host charts on a Docker server', () => {
    expect(serverMoment(row({ logs: true }))).toEqual({ logs: '/servers/s1/logs' });
    expect(hostMoment(row({ api: true, docker: true }))).toEqual({ containers: '/servers/s1/containers', requests: '/servers/s1/api' });
    expect(hostMoment(row({}))).toEqual({});
  });

  it('a monitor follows the source that got worse in its incident, or the server', () => {
    const server = row({ logs: true, api: true });
    const counts = (before: number, after: number) => ({ before: { count: 100, errors: before }, after: { count: 100, errors: after } });
    const compare = (seconds: number, failed: string[] = []) => ({ seconds, failed, normalUntil: '', failedFrom: '', cpu: null, memory: null,
      logs: [{ agentId: 'a1', serviceKey: 'shop:api', ...counts(0, 9) }], requests: [{ serviceId: 'o1', ...counts(3, 3) }] }) as unknown as IncidentCompare;
    expect(incidentMoment(server)).toEqual({ logs: '/servers/s1/logs', requests: '/servers/s1/api' });
    expect(incidentMoment(server, compare(600))).toEqual({ logs: '/servers/s1/containers/shop%3Aapi?tab=logs', requests: '/servers/s1/api' });
    expect(incidentMoment(server, compare(0)).logs).toBe('/servers/s1/logs');
    expect(incidentMoment(server, compare(600, ['logs'])).logs).toBe('/servers/s1/logs');
    expect(incidentMoment(row({ api: true }), compare(600))).toEqual({ requests: '/servers/s1/api' });
  });

  it('picks the latest incident inside the charted period', () => {
    const at = (hour: number) => `2027-01-02T${String(hour).padStart(2, '0')}:00:00Z`;
    const incidents = [{ id: 1, startedAt: at(1), endedAt: at(2) }, { id: 3, startedAt: at(10), endedAt: at(11) }, { id: 2, startedAt: at(8), endedAt: at(9) }, { startedAt: at(11) }] as TimelineIncident[];
    const now = Date.parse(at(12));
    expect([lastIncident(incidents, '6h', now), lastIncident(incidents.slice(0, 1), '6h', now)]).toEqual([3, undefined]);
  });
});
