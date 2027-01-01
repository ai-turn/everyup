import { describe, expect, it } from 'vitest';
import script from '../../../../backend/internal/api/handlers/collector_install.sh?raw';
import powershell from '../../../../backend/internal/api/handlers/collector_install.ps1?raw';
import { COLLECTOR_VERSION, DOCKER_RUN_COMMAND, autoCollectCommand, connectDatabaseCommand, connectServiceCommand, dockerCollectorConfig, linuxInstallCommand, removeDatabaseCommand, updateServiceCommand, windowsInstallCommand } from './collectorCommands';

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
    const linux = connectServiceCommand('https://m.example.com/', 'k-1', { ...app, os: 'unix', kind: 'systemd' });
    expect(linux).toMatch(/sh -s -- 'https:\/\/m\.example\.com' app app-1 node 'orders' 'it'\\''s 주문' traces,logs$/);
    expect(linux.slice(linux.indexOf('sudo'))).not.toContain('k-1');
    expect(connectServiceCommand('https://m.example.com', 'k-1', { ...app, os: 'windows', kind: 'windows' }))
      .toContain(" -ApiKey 'k-1' -App 'app-1' -ServiceName 'orders' -Language node -AppName 'it''s 주문' -Signals 'traces,logs'");
    expect(connectServiceCommand('https://m.example.com', 'k-1', { ...app, os: 'windows', kind: 'iis' })).toContain(" -PoolName 'orders' ");
  });

  it('collects from a systemd service without touching the app', () => {
    const command = autoCollectCommand('https://m.example.com/', 'k-1', { appId: 'app-1', appName: "it's 주문", target: 'orders', signals: ['traces', 'logs'] });
    expect(command).toMatch(/sh -s -- 'https:\/\/m\.example\.com' auto app-1 'orders' 'it'\\''s 주문' traces,logs$/);
    expect(command.slice(command.indexOf('sudo'))).not.toContain('k-1');
  });

  it('connects and removes a DB without any secret, and leaves out the address of a local one', () => {
    const run = "curl -fsSL 'https://m.example.com/api/v1/collector/install.sh' | sudo sh -s -- 'https://m.example.com'";
    expect(connectDatabaseCommand('https://m.example.com/', { id: 'db-1', kind: 'postgresql' })).toBe(`${run} db 'db-1' 'postgresql'`);
    expect(connectDatabaseCommand('https://m.example.com', { id: 'db-1', kind: 'redis', address: '10.0.0.5:6379' })).toBe(`${run} db 'db-1' 'redis' '10.0.0.5:6379'`);
    expect(removeDatabaseCommand('https://m.example.com', { id: 'db-1', kind: 'redis' })).toBe(`${run} remove-db 'db-1'`);
    const windows = "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; & ([scriptblock]::Create((irm 'https://m.example.com/api/v1/collector/install.ps1'))) -Url 'https://m.example.com'";
    expect(connectDatabaseCommand('https://m.example.com/', { id: 'db-1', kind: 'sqlserver', os: 'windows' })).toBe(`${windows} -Database 'db-1' -Kind 'sqlserver'`);
    expect(connectDatabaseCommand('https://m.example.com', { id: 'db-1', kind: 'mysql', address: '10.0.0.5', os: 'windows' })).toBe(`${windows} -Database 'db-1' -Kind 'mysql' -Address '10.0.0.5'`);
    expect(removeDatabaseCommand('https://m.example.com', { id: 'db-1', kind: 'mysql', os: 'windows' })).toBe(`${windows} -Database 'db-1' -Remove`);
    const inContainer = { id: 'db-1', kind: 'mysql', container: 'shop:db' }, docker = run.replace('collector/install.sh', 'agents/database.sh');
    expect(connectDatabaseCommand('https://m.example.com', inContainer)).toBe(`${docker} db 'db-1' 'mysql' 'shop:db'`);
    expect(removeDatabaseCommand('https://m.example.com', inContainer)).toBe(`${docker} remove-db 'db-1' 'mysql' 'shop:db'`);
  });

  it('gives a PM2 app its settings on standard input, in ASCII and quoted for each shell', () => {
    const app = { appId: 'app-1', appName: "it's 주문", language: 'node', target: 'orders', signals: ['traces', 'logs'], kind: 'pm2' as const };
    const linux = connectServiceCommand('https://m.example.com/', 'k-1', { ...app, os: 'unix' });
    const windows = connectServiceCommand('https://m.example.com/', 'k-1', { ...app, os: 'windows' });
    const settings = String.raw`globalThis.everyup={"url":"https://m.example.com","apiKey":"k-1","app":"app-1","name":"it's \uc8fc\ubb38","pm2":"orders","signals":"traces,logs"};`;
    expect(linux).toBe(String.raw`{ printf '%s\n' '${settings.replace("'", String.raw`'\''`)}'; curl -fsSL 'https://m.example.com/api/v1/collector/pm2.js'; } | node -`);
    expect(windows).toBe(`[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; '${settings.replace("'", "''")}', (irm 'https://m.example.com/api/v1/collector/pm2.js') | node -`);
    expect(updateServiceCommand('https://m.example.com', { os: 'unix', pm2: true, appId: 'app-1', signals: ['logs'] })).toContain(`'globalThis.everyup={"app":"app-1","signals":"logs"};'`);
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
