import { describe, expect, it } from 'vitest';
import script from '../../../../backend/internal/api/handlers/collector_install.sh?raw';
import powershell from '../../../../backend/internal/api/handlers/collector_install.ps1?raw';
import { COLLECTOR_VERSION, DOCKER_RUN_COMMAND, dockerCollectorConfig, linuxInstallCommand, windowsInstallCommand } from './collectorCommands';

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
