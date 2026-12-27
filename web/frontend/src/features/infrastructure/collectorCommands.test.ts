import { describe, expect, it } from 'vitest';
import script from '../../../../backend/internal/api/handlers/collector_install.sh?raw';
import powershell from '../../../../backend/internal/api/handlers/collector_install.ps1?raw';
import { COLLECTOR_VERSION, DOCKER_RUN_COMMAND, connectServiceCommand, dockerCollectorConfig, linuxInstallCommand, updateServiceCommand, windowsInstallCommand } from './collectorCommands';

describe('collector commands', () => {
  it('passes the key on standard input, never as an argument of sudo', () => {
    const command = linuxInstallCommand('https://monitor.example.com/', 'everyup_test');
    expect(command).toBe(`{ echo "EVERYUP_API_KEY='everyup_test'"; curl -fsSL 'https://monitor.example.com/api/v1/collector/install.sh'; } | sudo sh -s -- 'https://monitor.example.com'`);
    expect(command.slice(command.indexOf('sudo'))).not.toContain('everyup_test');
  });

  it('runs the Windows installer as a script block with the key as its ApiKey parameter', () => {
    expect(windowsInstallCommand('https://monitor.example.com/', 'everyup_test')).toBe(
      `[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; & ([scriptblock]::Create((irm 'https://monitor.example.com/api/v1/collector/install.ps1'))) -Url 'https://monitor.example.com' -ApiKey 'everyup_test'`);
  });

  it('cannot be broken out of by a quote in the address', () => {
    for (const command of [linuxInstallCommand, windowsInstallCommand]) expect(command("https://x.example.com/'; id; '", 'k')).not.toContain("'; id");
  });

  it('adds one app\'s logs after the address, quoted for each shell', () => {
    expect(linuxInstallCommand('https://m.example.com', 'k', { appId: 'app-1', kind: 'file', names: ['/var/log/my app/*.log', "/srv/it's.log"] }))
      .toMatch(/sh -s -- 'https:\/\/m\.example\.com' logs app-1 '\/var\/log\/my app\/\*\.log' '\/srv\/it'\\''s\.log'$/);
    expect(windowsInstallCommand('https://m.example.com', 'k', { appId: 'app-1', kind: 'file', names: ["C:\\it's\\*.log"], encoding: 'euc-kr' }))
      .toContain(" -ApiKey 'k' -App 'app-1' -LogFile 'C:\\it''s\\*.log' -Encoding euc-kr");
    expect(windowsInstallCommand('https://m.example.com', 'k', { appId: 'app-1', kind: 'event', names: ['Application', 'System'] }))
      .toContain(" -App 'app-1' -EventLog 'Application','System'");
  });

  it('connects a service with its names quoted for each shell and the key off the argument list', () => {
    const app = { appId: 'app-1', appName: "it's 주문", language: 'node', target: 'orders', signals: ['traces', 'logs'] };
    const linux = connectServiceCommand('https://m.example.com/', 'k-1', { ...app, kind: 'systemd' });
    expect(linux).toMatch(/sh -s -- 'https:\/\/m\.example\.com' app app-1 node 'orders' 'it'\\''s 주문' traces,logs$/);
    expect(linux.slice(linux.indexOf('sudo'))).not.toContain('k-1');
    expect(connectServiceCommand('https://m.example.com', 'k-1', { ...app, kind: 'windows' }))
      .toContain(" -ApiKey 'k-1' -App 'app-1' -ServiceName 'orders' -Language node -AppName 'it''s 주문' -Signals 'traces,logs'");
    expect(connectServiceCommand('https://m.example.com', 'k-1', { ...app, kind: 'iis' })).toContain(" -PoolName 'orders' ");
  });

  it('changes a connected service by its app ID, without the key', () => {
    const change = { appId: 'app-1', signals: ['logs'] };
    expect(updateServiceCommand('https://m.example.com', { ...change, os: 'unix' })).toBe("curl -fsSL 'https://m.example.com/api/v1/collector/install.sh' | sudo sh -s -- 'https://m.example.com' signals app-1 logs");
    expect(updateServiceCommand('https://m.example.com', { ...change, os: 'windows' })).toMatch(/ -Url 'https:\/\/m\.example\.com' -App 'app-1' -Signals 'logs'$/);
  });

  it('runs the same Collector version from the packages and from Docker', () => {
    expect(script).toContain(`\nversion=${COLLECTOR_VERSION}\n`);
    expect(powershell).toContain(`\n$version = '${COLLECTOR_VERSION}'\n`);
    expect(DOCKER_RUN_COMMAND).toContain(`collector-contrib:${COLLECTOR_VERSION}`);
  });

  it('uses the component names this version recommends', () => {
    const config = dockerCollectorConfig('https://monitor.example.com/api/v1/otlp', 'everyup_test');
    for (const old of ['hostmetrics', 'otlphttp', 'batch']) expect(config).not.toContain(old);
    expect(config).toContain('Authorization: "Bearer everyup_test"');
  });
});
