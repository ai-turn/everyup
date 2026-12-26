import { expect, it } from 'vitest';
import { logNames, logNamesError } from './serverLogs';

it('reads one name per line', () => {
  expect(logNames(' /var/log/my app/*.log \n\n/var/log/b.log\r\n/var/log/b.log')).toEqual(['/var/log/my app/*.log', '/var/log/b.log']);
});

it.each([
  ['linux', 'file', '/var/log/nginx/*.log', true],
  ['linux', 'file', 'logs/app.log', false],
  ['windows', 'file', 'C:\\inetpub\\logs\\*.log', true],
  ['windows', 'file', '\\\\files\\logs\\a.log', true],
  ['windows', 'file', '/var/log/a.log', false],
  ['linux', 'unit', 'app@1.service', true],
  ['linux', 'unit', '-u nginx', false],
  ['windows', 'event', 'Microsoft-Windows-TaskScheduler/Operational', true],
] as const)('%s %s %s', (os, kind, name, ok) => {
  expect(logNamesError([name], os, kind) === undefined).toBe(ok);
});
