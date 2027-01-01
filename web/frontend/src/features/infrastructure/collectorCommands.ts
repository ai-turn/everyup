// 서버 자원을 보내는 OpenTelemetry Collector의 명령과 설정. 화면 없이 단위 테스트한다(collectorCommands.test.ts).

/** Linux와 Windows의 패키지, Docker가 함께 쓰는 Collector 버전. 설치 스크립트(handlers/collector_install.sh·ps1)의 version과 같아야 한다. */
export const COLLECTOR_VERSION = '0.167.0';

/** 설치 명령으로 연결했는데 데이터가 오지 않을 때 확인할 것. 서비스 이름은 Linux와 Windows가 같다. */
export const INSTALL_QUESTIONS = ['설치 명령이 끝나고 Done.이 표시됐나요?', 'otelcol-contrib 서비스가 실행 중인가요?', '연결할 서버에서 EveryUp 주소에 접속할 수 있나요?'];

const quotable = (baseUrl: string) => baseUrl.trim().replace(/\/+$/, '').replace(/'/g, '%27');

/** 앱 하나로 보낼 서버의 로그. 없으면 명령은 서버 자원을 보낸다. */
export interface LogSources {
  appId: string;
  kind: 'file' | 'unit' | 'event';
  /** 전체 경로, systemd 서비스 이름, 이벤트 로그 이름. */
  names: string[];
  /** Windows 로그 파일의 인코딩. */
  encoding?: string;
}

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
// PowerShell은 둥근 작은따옴표도 문자열을 끝내는 따옴표로 읽는다.
const powershellQuote = (value: string) => `'${value.replace(/['‘’‚‛]/g, '$&$&')}'`;

/**
 * Linux 서버에 붙여 넣는 명령 하나. 키는 스크립트 앞에 붙여 표준 입력으로 넘긴다: 인자로 넘기면 sudo 기록과 프로세스 목록에 남는다.
 * 주소는 화면이 검사한 http(s) URL이고, 따옴표가 든 주소는 스크립트가 거절한다.
 */
export function linuxInstallCommand(baseUrl: string, apiKey: string, logs?: LogSources): string {
  return linuxCommand(baseUrl, apiKey, logs && `logs ${logs.appId} ${logs.names.map(shellQuote).join(' ')}`);
}

function linuxCommand(baseUrl: string, apiKey: string, options?: string) {
  const url = quotable(baseUrl);
  return `{ echo "EVERYUP_API_KEY='${apiKey}'"; curl -fsSL '${url}/api/v1/collector/install.sh'; } | sudo sh -s -- '${url}'${options ? ` ${options}` : ''}`;
}

/**
 * 관리자 PowerShell에 붙여 넣는 명령 하나. 파일이 아니라 스크립트 블록으로 실행해 실행 정책에 막히지 않는다.
 * TLS 1.2를 먼저 켠다: 옛 Windows Server의 PowerShell 5.1은 기본이 아니다. `-ApiKey`라는 이름은 PSReadLine이 명령 기록에서 빼는 낱말이다.
 */
export function windowsInstallCommand(baseUrl: string, apiKey: string, logs?: LogSources): string {
  const names = logs?.names.map(powershellQuote).join(',');
  const source = !logs ? '' : ` -App '${logs.appId}' ${logs.kind === 'event' ? `-EventLog ${names}` : `-LogFile ${names} -Encoding ${logs.encoding ?? 'utf-8'}`}`;
  return windowsCommand(baseUrl, `-ApiKey '${apiKey}'${source}`);
}

function windowsCommand(baseUrl: string, options: string) {
  const url = quotable(baseUrl);
  return `[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; & ([scriptblock]::Create((irm '${url}/api/v1/collector/install.ps1'))) -Url '${url}' ${options}`;
}

export type ServiceKind = 'systemd' | 'windows' | 'iis' | 'pm2';

/**
 * PM2 앱은 Linux와 Windows가 같은 스크립트를 쓴다. 키가 든 설정은 스크립트 앞에 붙여 표준 입력으로 넘긴다.
 * PowerShell 5.1은 표준 입력을 ASCII로 보내므로 다른 글자는 \u로 적는다.
 */
function pm2Command(os: 'unix' | 'windows', baseUrl: string, settings: Record<string, string>) {
  const url = quotable(baseUrl);
  const line = `globalThis.everyup=${JSON.stringify(settings).replace(/[^ -~]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)};`;
  return os === 'windows'
    ? `[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; ${powershellQuote(line)}, (irm '${url}/api/v1/collector/pm2.js') | node -`
    : `{ printf '%s\\n' ${shellQuote(line)}; curl -fsSL '${url}/api/v1/collector/pm2.js'; } | node -`;
}

/** 서비스나 PM2로 실행 중인 앱. 명령이 앱에 OpenTelemetry를 더하고 한 번 다시 시작한다. */
export interface AppService {
  appId: string;
  appName: string;
  language: string;
  os: 'unix' | 'windows';
  kind: ServiceKind;
  /** systemd나 Windows 서비스 이름, IIS의 응용 프로그램 풀 이름, PM2의 앱 이름. */
  target: string;
  signals: readonly string[];
}

export function connectServiceCommand(baseUrl: string, apiKey: string, app: AppService): string {
  const signals = app.signals.join(',');
  if (app.kind === 'pm2') return pm2Command(app.os, baseUrl, { url: quotable(baseUrl), apiKey, app: app.appId, name: app.appName, pm2: app.target, signals });
  return app.kind === 'systemd'
    ? linuxCommand(baseUrl, apiKey, `app ${app.appId} ${app.language} ${shellQuote(app.target)} ${shellQuote(app.appName)} ${signals}`)
    : windowsCommand(baseUrl, `-ApiKey '${apiKey}' -App '${app.appId}' ${app.kind === 'iis' ? '-PoolName' : '-ServiceName'} ${powershellQuote(app.target)} -Language ${app.language} -AppName ${powershellQuote(app.appName)} -Signals '${signals}'`);
}

/** 앱을 고치거나 다시 시작하지 않고 서버에서 systemd 서비스의 API 요청과 로그를 받는다. */
export function autoCollectCommand(baseUrl: string, apiKey: string, app: { appId: string; appName: string; target: string; signals: readonly string[] }): string {
  return linuxCommand(baseUrl, apiKey, `auto ${app.appId} ${shellQuote(app.target)} ${shellQuote(app.appName)} ${app.signals.join(',')}`);
}

/** 이미 연결한 서비스가 보낼 데이터를 바꾼다. 서비스는 서버에 남긴 앱 ID로 찾으므로 이름을 다시 묻지 않고, 키도 서버에 있는 것을 그대로 쓴다. */
export function updateServiceCommand(baseUrl: string, app: { os: 'unix' | 'windows'; pm2?: boolean; appId: string; signals: readonly string[] }): string {
  const url = quotable(baseUrl);
  const signals = app.signals.join(',');
  if (app.pm2) return pm2Command(app.os, baseUrl, { app: app.appId, signals });
  return app.os === 'windows'
    ? windowsCommand(baseUrl, `-App '${app.appId}' -Signals '${signals}'`)
    : `curl -fsSL '${url}/api/v1/collector/install.sh' | sudo sh -s -- '${url}' signals ${app.appId} ${signals}`;
}

/**
 * 서버의 수집기에 DB를 더하거나 뺀다. 키는 서버에 있는 것을 쓰고, 계정과 비밀번호는 명령이 서버에서 만들어 명령에는 비밀값이 없다.
 * 주소가 없으면 그 서버에 설치한 DB다. 화면과 서버가 공백과 따옴표가 든 주소를 받지 않는다.
 */
const databaseCommand = (baseUrl: string, script: string, options: string) => `curl -fsSL '${quotable(baseUrl)}/api/v1/${script}' | sudo sh -s -- '${quotable(baseUrl)}' ${options}`;
/** 컨테이너의 DB는 그 서버의 Docker Collector가 읽는다. 명령도 따로다(handlers/agent_database.sh). */
const containerDatabase = (baseUrl: string, action: string, { id, kind, container }: CommandDatabase) => databaseCommand(baseUrl, 'agents/database.sh', `${action} '${id}' '${kind}' ${shellQuote(container ?? '')}`);
interface CommandDatabase { id: string; kind: string; address?: string; container?: string; os?: 'linux' | 'windows' }
export function connectDatabaseCommand(baseUrl: string, db: CommandDatabase): string {
  if (db.container) return containerDatabase(baseUrl, 'db', db);
  if (db.os === 'windows') return windowsCommand(baseUrl, `-Database '${db.id}' -Kind '${db.kind}'${db.address ? ` -Address ${powershellQuote(db.address)}` : ''}`);
  return databaseCommand(baseUrl, 'collector/install.sh', `db '${db.id}' '${db.kind}'${db.address ? ` ${shellQuote(db.address)}` : ''}`);
}
export function removeDatabaseCommand(baseUrl: string, db: CommandDatabase): string {
  if (db.container) return containerDatabase(baseUrl, 'remove-db', db);
  return db.os === 'windows' ? windowsCommand(baseUrl, `-Database '${db.id}' -Remove`) : databaseCommand(baseUrl, 'collector/install.sh', `remove-db '${db.id}'`);
}

/**
 * Docker로 실행할 때의 설정 파일. 호스트의 /를 /hostfs로 읽어야 컨테이너가 아니라 호스트를 잰다.
 * file_stats는 네트워크 어댑터의 관계를 보낸다: 본딩이나 브리지의 트래픽을 백엔드가 한 번만 더한다(otlp_infrastructure.go).
 */
export function dockerCollectorConfig(endpoint: string, apiKey: string): string {
  return `receivers:
  host_metrics:
    root_path: /hostfs
    collection_interval: 30s
    scrapers:
      cpu:
        metrics:
          system.cpu.utilization:
            enabled: true
      load:
      memory:
      paging:
      filesystem:
        exclude_fs_types:
          match_type: strict
          fs_types: [squashfs, iso9660, erofs, udf]
      network:
  file_stats:
    include: '/hostfs/sys/class/net/*/{device,master,master/device,bridge,tun_flags,lower_*}'
    collection_interval: 30s
    resource_attributes:
      file.path:
        enabled: true
    metrics:
      file.size:
        enabled: false
exporters:
  otlp_http/everyup:
    endpoint: "${endpoint}"
    headers:
      Authorization: "Bearer ${apiKey}"
service:
  telemetry:
    metrics:
      level: none
  pipelines:
    metrics:
      receivers: [host_metrics, file_stats]
      exporters: [otlp_http/everyup]`;
}

// --network host: /proc/net은 읽는 프로세스의 네트워크를 보여 주므로, 호스트 네트워크에 있어야 호스트 트래픽이 잡힌다.
// label=disable: Docker가 selinux-enabled로 실행되는 서버에서 이 컨테이너가 설정 파일과 호스트의 /를 읽게 한다. 서버의 SELinux는 그대로다.
export const DOCKER_RUN_COMMAND = [
  'docker run -d --name everyup-collector --restart unless-stopped \\',
  '  --network host \\',
  '  --security-opt label=disable \\',
  '  -v /:/hostfs:ro \\',
  '  -v "$PWD/otelcol-contrib.yaml:/etc/otelcol-contrib/config.yaml:ro" \\',
  `  otel/opentelemetry-collector-contrib:${COLLECTOR_VERSION}`,
].join('\n');
