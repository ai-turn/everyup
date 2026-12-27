import type { TelemetrySignal } from '../../services/api';
import type { ServiceKind } from '../infrastructure/collectorCommands';
import { APP_SIGNALS } from './signals';

/** 명령과 환경 변수를 쓰는 방식이 갈리는 두 갈래. */
export type SetupOs = 'unix' | 'windows';
export const OS_OPTIONS = [{ value: 'unix', label: 'Linux · macOS' }, { value: 'windows', label: 'Windows' }] as const satisfies readonly { value: SetupOs; label: string }[];

type PerOs = Record<SetupOs, string>;

export const forOs = (text: string | PerOs, os: SetupOs) => typeof text === 'string' ? text : text[os];

/** 연결 화면의 한 단계. `수신 확인`은 모든 선택지의 마지막 단계라 목록에 적지 않는다. */
export type SetupStep =
  /** 복사해 실행하거나 붙여 넣는 글. files가 둘이면 파일 이름마다 한 상자다. */
  | { kind: 'code'; title: string; blocks: { label: string; text: string | PerOs }[]; note?: string | PerOs }
  /** 이름·주소·형식·키. 바닥의 `환경 변수 복사`가 같은 값을 복사한다. */
  | { kind: 'env'; note: string | PerOs; keepExisting?: boolean };

export interface AppSetup {
  key: string;
  label: string;
  /** 앱의 코드에 넣는 단계. 어떻게 실행하는 앱이든 먼저 한다. */
  code?: SetupStep[];
  /** 터미널에서 직접 시작하는 앱의 단계. */
  steps: SetupStep[];
  /** 서비스나 PM2로 실행하는 앱은 명령 하나로 연결한다. IIS는 .NET만, PM2는 Node.js만 연결한다. */
  services?: Record<SetupOs, readonly ServiceKind[]>;
  /** 이 방법으로 받을 수 있는 데이터가 정해져 있다. 하나뿐이면 고르지 않는다. */
  only?: readonly TelemetrySignal[];
  /** 이 선택지를 골랐을 때 바로 아래에 보이는 말: 이름만으로 알 수 없는 조건이나 다른 선택지. */
  about?: string;
  /** 로그가 아직 오지 않았을 때 `로그` 줄 옆에 보인다: 어떤 로거의 로그가 오는지. */
  logHint?: string;
}

const SERVICES: AppSetup['services'] = { unix: ['systemd'], windows: ['windows'] };

const NEW_ENV: SetupStep = { kind: 'env', note: { unix: '앱 폴더의 .env 파일에 넣으세요.', windows: '앱을 실행할 PowerShell 창에 붙여 넣으세요.' } };

const install = (text: string | PerOs, note?: string | PerOs): SetupStep => ({ kind: 'code', title: '설치', blocks: [{ label: '설치 명령', text }], note });
/** Linux·macOS는 .env를 읽은 셸에서, Windows는 환경 변수를 붙여 넣은 창에서 시작한다. */
const run = (command: string | PerOs, note?: string): SetupStep => ({
  kind: 'code', title: '실행', blocks: [{ label: '실행 명령', text: { unix: `set -a; . ./.env; set +a\n${forOs(command, 'unix')}`, windows: forOs(command, 'windows') } }], note,
});

const JAVA_AGENT = 'https://github.com/open-telemetry/opentelemetry-java-instrumentation/releases/latest/download/opentelemetry-javaagent.jar';

/** .NET 8·9를 지원하는 마지막 판. 다음 판부터는 .NET 10 이상만 지원하고, 이 판은 .NET 11을 지원하지 않는다. */
const DOTNET_AGENT = 'https://github.com/open-telemetry/opentelemetry-dotnet-instrumentation/releases/download/v1.19.1';

const GO_SETUP = `package main

import (
	"context"

	"go.opentelemetry.io/contrib/exporters/autoexport"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/log/global"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/log"
	"go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/trace"
)

func setupOTel(ctx context.Context) (stop func(), err error) {
	spans, err := autoexport.NewSpanExporter(ctx)
	if err != nil {
		return nil, err
	}
	metrics, err := autoexport.NewMetricReader(ctx)
	if err != nil {
		return nil, err
	}
	logs, err := autoexport.NewLogExporter(ctx)
	if err != nil {
		return nil, err
	}
	tp := trace.NewTracerProvider(trace.WithBatcher(spans))
	mp := metric.NewMeterProvider(metric.WithReader(metrics))
	batch := log.NewBatchProcessor(logs)
	lp := log.NewLoggerProvider(log.WithProcessor(batch))
	otel.SetTextMapPropagator(propagation.TraceContext{})
	otel.SetTracerProvider(tp)
	otel.SetMeterProvider(mp)
	global.SetLoggerProvider(lp)
	return func() {
		tp.Shutdown(ctx)
		mp.Shutdown(ctx)
		lp.Shutdown(ctx)
	}, nil
}`;

const GO_MAIN = `package main

import (
	"context"
	"log"
	"net/http"

	"go.opentelemetry.io/contrib/bridges/otelslog"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
)

func main() {
	stop, err := setupOTel(context.Background())
	if err != nil {
		log.Fatal(err)
	}
	defer stop()

	logger := otelslog.NewLogger("app")
	mux := http.NewServeMux()
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		logger.InfoContext(r.Context(), "hello")
	})
	log.Print(http.ListenAndServe(":8080", otelhttp.NewHandler(mux, "http")))
}`;

/** 서버의 Collector가 읽는 로그는 명령을 실행하기 전의 것을 보내지 않는다. */
export const COLLECTED_FROM_NOW = '명령을 실행한 뒤에 기록된 로그부터 수집합니다.';

/** 이 방법으로 연결한 앱은 백엔드가 기억한다(`ObservedService.setup`): 환경 변수 대신 설치 명령을 안내한다. */
export const SERVER_LOGS = 'server-logs';

/** 앱을 고치지 않고 서버의 eBPF Observer가 API 요청을, Collector가 로그를 보낸다. Linux의 systemd 서비스만 연결한다. */
export const AUTO_SETUP: AppSetup = {
  key: 'auto', label: '자동 수집', steps: [], only: ['traces', 'logs'],
  about: 'Linux의 systemd 서비스를 언어와 관계없이 연결합니다. 앱을 수정하거나 재시작하지 않습니다. 서버에 사용 가능한 메모리가 1000MB 이상 있어야 합니다.',
  logHint: COLLECTED_FROM_NOW,
};

/** 앱이 아니라 서버의 Collector가 보내는 데이터. 이 데이터의 안내는 환경 변수가 아니라 설치 명령을 말한다. */
export const collectorSignals = (key?: string): readonly TelemetrySignal[] => APP_SETUPS.find(setup => setup.key === key)?.only ?? [];

/** 앱을 실행하는 방법. 서비스와 PM2는 명령 하나로 연결하고, 터미널에서 직접 시작하는 앱은 환경 변수를 넣는다. */
export type RunMethod = ServiceKind | 'terminal';
const RUN_LABEL: Record<RunMethod, string> = { systemd: 'systemd 서비스', windows: 'Windows 서비스', iis: 'IIS', pm2: 'PM2', terminal: '터미널' };

/** 이 언어와 운영체제에서 되는 실행 방법. 첫 값이 처음 고른 값이다. */
export const runMethods = (setup: AppSetup, os: SetupOs) => ([...setup.services?.[os] ?? [], 'terminal'] as RunMethod[]).map(value => ({ value, label: RUN_LABEL[value] }));

/** 실행 방법마다 적는 이름과 명령이 하는 일. */
export const SERVICE_TARGET: Record<ServiceKind, { label: string; placeholder: string; hint: string; how: string | PerOs; restart: string }> = {
  systemd: {
    label: '서비스 이름', placeholder: '예: orders-api', hint: 'systemctl로 시작하고 중지할 때 쓰는 이름입니다.',
    how: '앱이 있는 서버에서 한 번 실행하세요.', restart: '앱을 한 번 재시작합니다.',
  },
  windows: {
    label: '서비스 이름', placeholder: '예: OrdersApi', hint: 'Windows의 서비스 목록에 있는 이름입니다.',
    how: '앱이 있는 서버에서 Windows PowerShell을 관리자 권한으로 열고 한 번 실행하세요.', restart: '앱을 한 번 재시작합니다.',
  },
  iis: {
    label: '응용 프로그램 풀 이름', placeholder: '예: OrdersApi', hint: 'IIS 관리자의 응용 프로그램 풀 목록에 있는 이름입니다. 풀의 사이트가 모두 이 앱으로 수집됩니다.',
    how: '앱이 있는 서버에서 Windows PowerShell을 관리자 권한으로 열고 한 번 실행하세요.', restart: '이 응용 프로그램 풀만 한 번 재시작합니다.',
  },
  pm2: {
    label: 'PM2 앱 이름', placeholder: '예: orders-api', hint: 'pm2 list를 실행하면 name 열에 표시되는 이름입니다.',
    how: { unix: '앱이 있는 서버에서 PM2를 실행하는 계정으로 한 번 실행하세요.', windows: '앱이 있는 서버에서 PM2를 실행하는 계정으로 Windows PowerShell을 열고 한 번 실행하세요.' }, restart: '앱을 한 번 재시작합니다.',
  },
};

/** 한 줄로 된 이름 하나. 실제로 있는 서비스인지는 서버에서 명령이 확인한다. */
export const serviceNameError = (name: string, kind: ServiceKind) =>
  kind === 'systemd' && !/^[\w:.@\\][\w:.@\\-]*$/.test(name) ? 'orders-api처럼 서비스 이름만 입력하세요' : undefined;

/** 명령으로 연결할 수 있는 언어로 만든 앱인가. API Key 재발급과 데이터 추가가 서비스에 맞는 명령을 보인다. */
export const languageSetup = (key?: string) => APP_SETUPS.find(setup => setup.key === key && setup.services);

/** 서비스를 명령으로 연결했는데 데이터가 오지 않을 때 확인할 것. */
export const SERVICE_QUESTIONS = ['설치 명령이 끝나고 Done.이 표시됐나요?', '앱에 요청을 보냈나요?', '앱이 있는 서버에서 EveryUp 주소에 접속할 수 있나요?'];

/**
 * 앱 연결의 연결 방법. 선택지마다 자기 단계를 가지므로 하나를 더할 때 다른 선택지나 화면을 고치지 않는다.
 * 명령과 코드는 빈 폴더에서 그대로 실행해 세 데이터가 모두 들어온 것만 넣는다. 버전은 최신 판이 지원하지 않는 앱이 있을 때만 고정한다.
 */
export const APP_SETUPS: readonly AppSetup[] = [
  {
    key: 'node', label: 'Node.js', services: { unix: ['systemd', 'pm2'], windows: ['windows', 'pm2'] },
    steps: [
      // 이 판은 Node.js 18.19와 20.6 이상을 모두 지원한다. 다음 판부터는 더 새로운 Node.js가 필요한데, npm은 그것을 확인하지 않고 설치한다.
      install('npm install @opentelemetry/api @opentelemetry/auto-instrumentations-node@0.81.2 @opentelemetry/winston-transport@0.34.0'),
      NEW_ENV,
      // loader가 없으면 import로 불러온 모듈(ES 모듈)의 요청과 로그가 빠진다.
      run('node --experimental-loader=@opentelemetry/instrumentation/hook.mjs --require @opentelemetry/auto-instrumentations-node/register server.js', 'server.js는 앱의 시작 파일로 바꾸세요. 시작할 때 나오는 ExperimentalWarning은 무시해도 됩니다.'),
    ],
    logHint: 'pino, winston, bunyan으로 남긴 로그를 수집합니다. console.log로 출력한 내용은 수집하지 않습니다.',
  },
  {
    key: 'python', label: 'Python', services: SERVICES,
    steps: [
      install('pip install opentelemetry-distro opentelemetry-exporter-otlp\nopentelemetry-bootstrap -a install'),
      NEW_ENV,
      run('opentelemetry-instrument python app.py', 'python app.py는 앱의 시작 명령으로 바꾸세요.'),
    ],
    logHint: 'logging 모듈로 남긴 로그를 수집합니다. print로 출력한 내용은 수집하지 않습니다.',
  },
  {
    key: 'java', label: 'Java', services: SERVICES,
    steps: [
      install({ unix: `curl -LO ${JAVA_AGENT}`, windows: `curl.exe -LO ${JAVA_AGENT}` }),
      NEW_ENV,
      run('java -javaagent:./opentelemetry-javaagent.jar -jar app.jar', 'app.jar는 앱의 jar 파일로 바꾸세요.'),
    ],
    logHint: 'Logback, Log4j 2, java.util.logging으로 남긴 로그를 수집합니다. System.out.println으로 출력한 내용은 수집하지 않습니다.',
  },
  {
    key: 'dotnet', label: '.NET', services: { unix: ['systemd'], windows: ['windows', 'iis'] },
    steps: [
      install({
        unix: `curl -fsSL ${DOTNET_AGENT}/otel-dotnet-auto-install.sh | SKIP_RELEASE_VERIFICATION=true bash`,
        windows: `curl.exe -LO ${DOTNET_AGENT}/OpenTelemetry.DotNet.Auto.psm1\nImport-Module .\\OpenTelemetry.DotNet.Auto.psm1\nInstall-OpenTelemetryCore -SkipReleaseVerification`,
      }, { unix: '.NET 11 앱은 v1.19.1을 v1.21.0으로 바꾸세요.', windows: '관리자 권한으로 연 PowerShell에서 실행하세요. .NET 11 앱은 v1.19.1을 v1.21.0으로 바꾸세요.' }),
      NEW_ENV,
      run({
        unix: '. ~/.otel-dotnet-auto/instrument.sh\ndotnet app.dll',
        windows: 'Register-OpenTelemetryForCurrentSession -OTelServiceName $env:OTEL_SERVICE_NAME\ndotnet app.dll',
      }, 'app.dll은 앱의 dll 파일로 바꾸세요.'),
    ],
    logHint: 'ILogger로 남긴 로그를 수집합니다. .NET Framework에서는 log4net과 NLog 5 이상의 로그를 수집합니다. Console.WriteLine으로 출력한 내용은 수집하지 않습니다.',
  },
  {
    key: 'go', label: 'Go', services: SERVICES,
    about: 'Go는 앱의 코드를 수정해야 합니다. Linux의 systemd 서비스는 자동 수집을 선택하면 코드를 수정하지 않고 연결할 수 있습니다.',
    code: [
      install('go get go.opentelemetry.io/contrib/exporters/autoexport go.opentelemetry.io/contrib/bridges/otelslog go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp'),
      {
        kind: 'code', title: '코드',
        blocks: [{ label: 'otel.go', text: GO_SETUP }, { label: 'main.go', text: GO_MAIN }],
        note: 'otel.go를 앱에 추가하고, main.go 예시처럼 앱이 시작할 때 setupOTel을 호출한 뒤 HTTP 핸들러를 otelhttp로 감싸세요.',
      },
    ],
    steps: [
      NEW_ENV,
      run('go mod tidy\ngo run .'),
    ],
    logHint: 'otelslog로 만든 logger의 로그를 수집합니다. fmt.Println으로 출력한 내용은 수집하지 않습니다.',
  },
  AUTO_SETUP,
  {
    key: 'otel', label: '이미 OpenTelemetry 사용 중',
    steps: [{ kind: 'env', note: '앱의 환경 변수에 넣고 앱을 재시작하세요.', keepExisting: true }],
  },
  // 앱을 고치지 않고 서버에 이미 있는 로그를 읽는다. 단계는 ServerLogSteps가 그린다.
  { key: SERVER_LOGS, label: '로그 파일 · 시스템 로그', steps: [], only: ['logs'] },
];

/** 끈 데이터를 보내지 않게 하는 줄. 나중에 켤 때 지울 줄도 이 값이다. */
export const exporterOff = (signal: TelemetrySignal) => `OTEL_${signal.toUpperCase()}_EXPORTER=none`;

// 셸과 env_file, EnvironmentFile이 따옴표 없이 같은 값으로 읽는 글자만 그대로 둔다.
const PLAIN = /^[\w.:/@%+=-]+$/;

/**
 * 앱에 넣을 환경 변수. 키의 공백은 `%20`이다: 공백으로 두면 셸에서 .env를 읽을 때 키가 잘린다.
 * PowerShell은 줄마다 `$env:이름 = '값'`이고, 작은따옴표(둥근 따옴표도 같은 뜻이다)는 두 번 쓴다.
 */
export function envText({ name, endpoint, apiKey, signals, os }: { name: string; endpoint: string; apiKey: string; signals: readonly string[]; os: SetupOs }): string {
  const values: [string, string][] = [
    ['OTEL_SERVICE_NAME', name],
    ['OTEL_EXPORTER_OTLP_ENDPOINT', endpoint],
    ['OTEL_EXPORTER_OTLP_PROTOCOL', 'http/protobuf'],
    ['OTEL_EXPORTER_OTLP_HEADERS', `Authorization=Bearer%20${apiKey}`],
    ...APP_SIGNALS.filter(signal => !signals.includes(signal)).map(signal => exporterOff(signal).split('=') as [string, string]),
  ];
  return values.map(([key, value]) => os === 'windows'
    ? `$env:${key} = '${value.replace(/['‘’‚‛]/g, '$&$&')}'`
    : `${key}=${PLAIN.test(value) ? value : `'${value.replace(/'/g, '')}'`}`).join('\n');
}

/** 앱이 있는 서버에서 주소와 키를 확인하는 명령. PowerShell 5.1의 `curl`은 다른 명령의 별칭이라 `curl.exe`로 쓴다. */
export const checkCommand = ({ endpoint, apiKey = '<API Key>', signal, os }: { endpoint: string; apiKey?: string; signal: string; os: SetupOs }) =>
  `${os === 'windows' ? 'curl.exe' : 'curl'} -i -X POST -H 'Authorization: Bearer ${apiKey}' ${endpoint}/v1/${signal}`;
