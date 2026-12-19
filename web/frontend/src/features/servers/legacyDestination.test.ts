import { describe, expect, it } from 'vitest';
import { ApiError } from '../../utils/errors';
import { legacyDestination, type LegacyLookups } from './legacyDestination';

const lookups = (target: LegacyLookups['target'], environments: string[] = []): LegacyLookups => ({
  target, dockerEnvironmentIds: async () => environments,
});
const notFound = () => Promise.reject(new ApiError('not found', 'NOT_FOUND', 404));

describe('legacyDestination', () => {
  it('moves a target to the server the lookup names', async () => {
    expect(await legacyDestination('uptime', 'm1', '', lookups(async () => ({ serverId: 's1' })))).toBe('/servers/s1/monitors/m1');
    expect(await legacyDestination('metrics', 'a1', '?range=24h', lookups(async () => ({ serverId: 's1' })))).toBe('/servers/s1/apps/a1?tab=metrics&range=24h');
  });

  it('calls a monitor or an app without a server missing', async () => {
    expect(await legacyDestination('uptime', 'm1', '', lookups(async () => ({})))).toBeNull();
    expect(await legacyDestination('logs', 'a1', '', lookups(async () => null))).toBeNull();
  });

  it('finds a Docker environment resource among the environments, with or without a server in the answer', async () => {
    expect(await legacyDestination('infrastructure', 'docker-host', '', lookups(async () => ({}), ['docker-host']))).toBe('/servers/docker-host/infrastructure');
    expect(await legacyDestination('infrastructure', 'docker-host', '', lookups(notFound, ['docker-host']))).toBe('/servers/docker-host/infrastructure');
    expect(await legacyDestination('infrastructure', 'gone', '', lookups(notFound, ['docker-host']))).toBeNull();
  });

  it('passes a 404 of other kinds and every other failure to the screen', async () => {
    await expect(legacyDestination('uptime', 'gone', '', lookups(notFound))).rejects.toMatchObject({ status: 404 });
    await expect(legacyDestination('infrastructure', 'x', '', lookups(() => Promise.reject(new ApiError('boom', 'SERVER_ERROR', 500))))).rejects.toMatchObject({ status: 500 });
  });
});
