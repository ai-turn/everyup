import { describe, expect, it } from 'vitest';
import { isServersListPath } from './serverPaths';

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
