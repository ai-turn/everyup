# 모니터링 설정

연결 방식에 따라 읽을 곳이 다릅니다.

- **[Docker Collector](#collector-guide)**: 설정 가이드로 수집 상태를 확인하고 수집 범위를 넓힙니다.
- **[OpenTelemetry로 직접 연결](#direct-otel)**: Docker 밖의 앱과 서버를 Docker Collector 없이 연결합니다.

Docker Collector를 처음 설치하려면 [빠른 시작](./quickstart#docker)를 참고하세요.

## Docker Collector 설정 가이드 {#collector-guide}

Docker Collector가 있는 서버의 **개요** 탭에 **Docker Collector 설정 가이드**가 있습니다. 설정이 끝나기 전에는 탭 맨 위에
있고, 끝난 뒤에는 아래쪽에 접혀 있습니다. 이 가이드에서
Docker Collector 설치, 기본 수집, API 요청 자동 수집 상태를 순서대로 확인할 수 있습니다. Java·Node.js 컨테이너가 발견되면
같은 가이드에서 선택 기능인 헤더·바디 상세 수집 설정으로 바로 이어집니다.

## 수집 상태 읽는 법

| 표시 | 뜻 |
| --- | --- |
| **설치 대기** | Docker Collector가 아직 데이터를 한 번도 보내지 않았습니다. 서버 목록과 설정 가이드에 같이 보입니다. |
| **수신 대기** | 데이터를 아직 한 번도 받지 않았습니다. |
| **수신 끊김** | 마지막으로 받은 지 10분이 넘었습니다. |

설치한 뒤의 연결 여부는 최근 2분 안에 Web과 통신했는지로, 설정 적용 여부는 Docker Collector가 전달한
설정이 요청한 수집 범위와 일치하는지로 판단합니다. 로그, 트레이스, 메트릭, 인프라는 데이터가 처음 들어온
시각과 마지막으로 들어온 시각을 기록하고, 화면은 이 값을 5초마다 갱신합니다.

대상을 등록하거나 전송 권한을 추가한 것만으로는 데이터가 들어오지 않습니다. 앱이나 Collector에 전송 설정을
적용한 뒤 **데이터 수신 확인**을 보세요. 이 표시는 마지막으로 받은 시각만 보고 판단하므로, **수집 중**이라고 나와도
지금 연결이 정상이라는 뜻은 아닙니다.

::: tip 통신은 되는데 계속 대기 상태라면
구버전 Docker Collector는 Web과 통신하더라도 설정 적용 확인이 대기 상태로 남을 수 있습니다. 최신 설치
명령으로 Docker Collector를 업데이트하세요.
:::

## Docker Collector에 기능 연결

Docker Collector가 있는 서버의 **개요** 탭에서, 설정 가이드의 **Docker로 인프라 수집**·**Docker로 메트릭 수집** 같은 버튼으로
아직 선택하지 않은 기능을 연결하세요. 대화 상자에서 **적용 명령 받기**를 누르면 새 적용 명령이 나옵니다.
ID·키·수집 이력은 유지됩니다. 이 명령을 그 호스트에서 실행하면 선택한 기능이 그 서버의 Docker Collector 전체에
적용되고, 앱은 다시 시작하지 않아도 됩니다.

서버 페이지 상단의 **설치 명령 보기**는 Docker Collector를 설치하기 전에만 보입니다. 설치한 뒤에 다시 설치하려면 같은 자리의
**Docker Collector 관리**(⋮) 메뉴에서 **다시 설치**를 누르세요.

서버의 API 요청·로그·메트릭 탭에 있는 **앱 연결**과 인프라 탭의 **인프라 연결**은 Docker Collector 없이
[직접 연결](#direct-otel)할 때 사용합니다.

### 수집 범위를 선택하기 전에 확인할 것 {#collection-scope}

설치할 때나 나중에 기능을 연결할 때나 똑같이 적용됩니다.

- **앱 메트릭**: 수신을 켠 뒤 앱이나 OpenTelemetry Collector가 메트릭을 보내도록 설정해야 합니다.
- **API 요청, 로그**: 선택하면 컨테이너를 찾는 데 필요한 컨테이너 상태 수집도 함께 켜집니다.
- **API 요청**: 응답 시간과 트레이스를 수집하는 [eBPF Observer](./ebpf-observer)가 함께 설치됩니다. Docker Collector와
  권한이 분리되어 실행되고, 컨테이너 프로세스를 자동으로 찾으므로 포트 목록을 관리할 필요가 없습니다. 커널이 5.8보다 낮은 서버에는 설치되지 않습니다(RHEL 8 계열에는 설치됩니다).
- **인프라**: 이미 OpenTelemetry Collector로 인프라를 연결한 서버라면 [인프라를 수집할 Collector](#host-metrics-source) 하나를 선택합니다.
- **프로그램 버전**: 따로 선택하지 않아도 [버전](./versions) 화면에 모입니다. 호스트에 설치된 패키지는 인프라나 API 요청을, 컨테이너의
  프로그램은 컨테이너 상태를 선택했을 때 수집됩니다.
- **컨테이너 상태를 선택하지 않은 경우**: 앱 데이터를 Docker Collector의 OTLP 게이트웨이(`:4318`)로 보내려면 앱마다 bearer 토큰을
  발급해 `Authorization` 헤더에 설정하세요. 발급 명령과 설정 예시는 [Collector 네트워킹 안내](../reference/collector#networking)에 있습니다.

## 인프라를 수집할 Collector {#host-metrics-source}

서버 하나의 호스트 메트릭(CPU·메모리·디스크)는 한 곳에서만 수집합니다. Docker Collector의 인프라 기능과
OpenTelemetry Collector(**인프라 연결**)가 같은 호스트를 수집하게 되면 둘 중 하나를 선택해야 합니다. 선택하지
않으면 연결되지 않습니다.

| 상황 | 선택하는 곳 |
| --- | --- |
| OpenTelemetry Collector로 인프라를 연결한 서버에 Docker Collector 설치 | 설치 창의 **인프라를 수집할 Collector** (수집 범위가 **기본**이면 묻지 않습니다) |
| Docker Collector가 인프라를 수집하는 서버에서 **인프라 연결** | 인프라 연결 대화 상자 |
| OpenTelemetry Collector로 인프라를 연결한 서버에서 Docker Collector에 인프라 추가 | 설정 가이드의 기능 연결 대화 상자 |
| 두 서버 합치기 | **다른 서버 합치기** 대화 상자 |

- **Docker Collector**를 선택하면 OpenTelemetry Collector 연결을 중지합니다. 이미 수집한 기록은 남습니다.
- **OpenTelemetry Collector**를 선택하면 Docker Collector의 수집 범위에서 인프라를 제외합니다. Docker Collector가 이미 설치되어 있다면 그 호스트에서 명령을 한
  번 더 실행해야 합니다. 서버를 합쳤다면 이어서 열리는 창의 적용 명령을, 인프라를 연결했다면 설정 가이드의 **다시 설치**에서 받은 명령을 실행하세요.

## 같은 호스트의 서버 합치기 {#same-host-merge}

Docker Collector를 설치한 호스트를 서버로도 따로 등록했다면, 같은 호스트가 서버 두 개로 나뉘어 보입니다.
이전 버전에서 Docker 환경으로 연결한 호스트는 업그레이드 뒤 같은 이름의 서버가 됩니다. 같은 이름의 서버가
이미 있으면 새 서버의 이름 뒤에 ` (2)`가 붙습니다. EveryUp은 서버를 자동으로 합치지 않습니다.

서버 이름은 중복될 수 없습니다(대소문자와 앞뒤 공백은 구분하지 않습니다). 이전 버전의 그룹은 없어졌고, 서로 다른 그룹에 있던
같은 이름의 서버는 업그레이드할 때 합쳐지지 않고 이름이 바뀝니다. 가장 먼저 만든 서버가 이름을 그대로 쓰고, 나머지는 이름 뒤에
옛 그룹 이름이 붙습니다(예: `api-server (Staging)`). 그 이름도 이미 있으면 ` (2)`가 더 붙습니다.

Docker Collector가 있는 서버와 직접 등록한 서버의 이름이 ` (2)` 같은 접미사만 빼고 같으면, 사이드바의 **개요** 화면 맨 아래에 **같은 호스트로 보이는 서버**가 나타납니다.
**서버 합치기**를 누르면 직접 등록한 서버가 열리고, 합칠 서버가 선택된 **다른 서버 합치기** 대화 상자가 열립니다.
다른 호스트라면 **다른 호스트**를 누르세요. 이 제안은 모든 사용자의 화면에서 사라지고 다시 나오지 않습니다.
이름이 달라도 서버 페이지 상단의 **서버 설정**(⚙)에서 **다른 서버 합치기**를 눌러 직접 합칠 수 있습니다.

- 선택한 서버의 대상(컨테이너와 Docker Collector 포함)은 모두 **다른 서버 합치기**를 누른 서버로 옮겨지고, 선택한
  서버는 삭제됩니다. 삭제된 서버의 주소로 접속하면 합친 서버가 열립니다.
- Docker Collector의 ID와 API Key는 바뀌지 않으므로 호스트에서 다시 설치하지 않아도 됩니다.
- 서버 하나에는 Docker Collector를 하나만 둘 수 있습니다. 두 서버 모두 Docker Collector가 있으면 합칠 수 없습니다.
- 두 서버가 모두 인프라를 수집하면 [인프라를 수집할 Collector](#host-metrics-source) 하나를 선택합니다.

## OpenTelemetry로 직접 연결 {#direct-otel}

Docker 밖에서 실행되는 앱은 API 요청·로그·메트릭을 OpenTelemetry로 직접 보냅니다.
서버의 CPU·메모리·디스크 사용률은 표준 OpenTelemetry Collector가 수집해 Web으로 보냅니다([Linux 서버](#linux-server), [Windows 서버](#windows-server)).

| 데이터 | 대시보드에서 여는 경로 |
| --- | --- |
| 앱의 API 요청·트레이스, 로그, 메트릭 | **서버** › 연결할 서버 › **API 요청**·**로그**·**메트릭** 탭 › **앱 연결** |
| 앱을 고치지 않고 읽는 [서버 로그](#server-logs) | **서버** › 연결할 서버 › **로그** 탭 › **앱 연결** |
| 서버 자원 | **서버** › 연결할 서버 › **인프라** 탭 › **인프라 연결** |

서버의 **개요** 탭에 있는 같은 이름의 버튼을 눌러도 같은 대화 상자가 열립니다. 트레이스는 따로 연결하지 않아도 됩니다.
**API 요청**을 받으면 앱 페이지의 **트레이스** 탭에도 데이터가 들어옵니다.

### 앱 연결하기 {#connect-app}

1. **앱 연결**을 누르고 앱 이름을 입력한 뒤 연결 방법과 받을 데이터를 선택합니다. 처음에는 API 요청, 로그, 메트릭이 모두 선택되어 있습니다.
   앱을 수정하거나 재시작할 수 없다면 [**자동 수집**](#auto-collect)을 선택하세요.
2. 앱이 있는 서버의 운영체제와 **실행 방법**을 선택하고 화면에 나오는 순서대로 진행합니다. systemd 서비스, Windows 서비스, IIS, PM2로
   실행하는 앱은 서비스 이름이나 PM2 앱 이름을 입력하고 설치 명령을 한 번 실행하면 됩니다. API Key는 이 창을 닫으면 다시 볼 수 없습니다.
3. 앱에 요청을 한 번 보내고 **수신 확인**에서 상태를 확인합니다. 로그와 API 요청은 몇 초 뒤에, 메트릭은 1분쯤 뒤에 **수집 중**으로 바뀝니다.

![앱 연결 대화 상자. 앱 이름 입력란, 연결 방법 선택(Node.js, Python, Java, .NET, Go, 자동 수집, 이미 OpenTelemetry 사용 중, 로그 파일 · 시스템 로그), 모두 켜진 API 요청·로그·메트릭 선택, API Key는 한 번만 표시된다는 안내와 연결 버튼이 있습니다.](/images/monitoring-setup-connect-light.webp){.only-light width=672 height=500}
![앱 연결 대화 상자. 앱 이름 입력란, 연결 방법 선택(Node.js, Python, Java, .NET, Go, 자동 수집, 이미 OpenTelemetry 사용 중, 로그 파일 · 시스템 로그), 모두 켜진 API 요청·로그·메트릭 선택, API Key는 한 번만 표시된다는 안내와 연결 버튼이 있습니다.](/images/monitoring-setup-connect-dark.webp){.only-dark width=672 height=500}

같은 서버에는 이름이 같은 앱을 둘 수 없습니다(대소문자와 앞뒤 공백은 구분하지 않습니다). 이미 있는 이름을 입력하면 그 앱의 페이지로
가는 링크와, 아직 받지 않는 데이터를 연결하는 버튼이 나옵니다. 다른 서버에 있는 앱이라면 그 앱 페이지에서 **다른 서버로 옮기기**로
옮기세요.

연결한 앱에 다른 데이터를 추가로 연결하려면 앱 페이지에서 **연결 전**이라고 표시된 탭을 열거나, 페이지 상단의 **데이터 연결**을 누르세요. API Key는
그대로입니다. 서비스나 PM2로 실행하는 앱은 화면에 나온 명령을 실행하고, 터미널에서 시작하는 앱은 화면에 나온 `OTEL_…_EXPORTER=none` 줄을 환경 변수에서 지우고 다시 시작하면 됩니다.

이 서버에 Docker Collector가 있다면 컨테이너로 실행하는 앱은 [상세 수집 설정](./otel-instrumentation)에서 연결하세요. **앱
연결** 대화 상자에도 **상세 수집 설정** 버튼이 있습니다. 같은 호스트의 Docker Collector가 EveryUp에 다른 서버로 등록되어 있다면 먼저
[두 서버를 합치세요](#same-host-merge).

### 설치 명령이 바꾸는 것 {#install-command}

앱 코드, 시작 명령, 원래 서비스 설정은 바꾸지 않습니다. 앱이 이미 쓰던 환경 변수도 그대로 두고 필요한 값만 더합니다. 앱이 정상으로 다시
시작하지 않으면 바꾼 것을 모두 되돌리고 이유를 표시합니다. 시작이 오래 걸리는 앱은 5분까지 기다립니다. OpenTelemetry는 인터넷에서 내려받습니다.

| 실행 방법 | OpenTelemetry | 환경 변수 |
| --- | --- | --- |
| systemd 서비스 | `/opt/everyup` | `/etc/everyup/apps/<서비스 이름>.env` (root만 읽음) |
| Windows 서비스 | `C:\Program Files\EveryUp` | 그 서비스의 레지스트리 키(관리자와 서비스 계정만 읽음) |
| IIS | `C:\Program Files\EveryUp` | 그 응용 프로그램 풀의 환경 변수 |
| PM2 | `~/.pm2/everyup` | 같은 폴더의 `<PM2 앱 이름>.cjs` (PM2를 실행하는 계정만 읽음) |

PM2에서는 앱의 `node_args`에 위 파일을 읽는 옵션을 더하고 `pm2 save`로 저장합니다. ecosystem 파일에 `node_args`가 있다면 명령이 끝날 때 나오는
값을 그 파일에도 적으세요. 적지 않으면 그 파일로 다시 시작할 때 연결이 끊깁니다.

| 언어 | 지원하는 버전 |
| --- | --- |
| Node.js | 18.19 이상, 20.6 이상, 22 이상 |
| Python | 3.9 이상 |
| Java | 8 이상. Tomcat에서 실행하는 앱도 지원합니다. |
| .NET | .NET 8 이상, .NET Framework 4.6.2 이상. 런타임을 함께 배포한(self-contained) 앱은 지원하지 않습니다. |
| Go | 1.26 이상 |

- 앱을 새 버전으로 배포한 뒤에는 명령을 다시 실행하지 않아도 됩니다. Node.js, Python, .NET 자체의 버전을 바꿨다면 다시 실행하세요. 창을 닫았다면
  **API Key 재발급**으로 명령을 다시 받을 수 있습니다.
- 다른 추적 도구(Scouter, Pinpoint, WhaTap, Elastic APM, Datadog, New Relic 등)를 쓰는 앱은 바꾸지 않고 이유를 표시합니다. 한 앱에 추적
  도구가 둘이면 서로 방해합니다.
- Node.js용 Sentry 패키지(`@sentry/node` 등) 8~10을 쓰는 앱도 바꾸지 않습니다. 함께 쓰면 Sentry의 오류 보고에서 동시에 들어온 요청의 사용자가
  섞입니다. 11로 올린 뒤 연결하세요. **터미널**로 연결할 때도 같습니다.
- Python 앱에 이미 설치된 패키지의 버전은 바꾸지 않습니다. EveryUp 폴더의 패키지는 앱의 패키지에 없는 것만 사용됩니다.

### 앱 연결 끊기 {#app-remove}

언어를 선택해 연결한 앱을 끊는 방법입니다. 앱 이름 대신 서비스 이름이나 응용 프로그램 풀 이름을 넣어 앱이 있는 서버에서 실행하세요. 앱을 한 번 재시작하고, 더 이상 데이터를 보내지 않습니다.

```bash
sudo rm /etc/everyup/apps/<서비스 이름>.env /etc/systemd/system/<서비스 이름>.service.d/zz-everyup.conf
sudo systemctl daemon-reload
sudo systemctl restart <서비스 이름>
```

Windows에서는 관리자 권한으로 연 Windows PowerShell에서 실행합니다. IIS라면 `-ServiceName` 대신 `-PoolName`을 씁니다.

```powershell
& ([scriptblock]::Create((irm 'https://monitor.example.com/api/v1/collector/install.ps1'))) -ServiceName '<서비스 이름>' -Remove
```

PM2로 실행하는 앱은 PM2를 실행하는 계정으로 끊습니다.

```bash
{ echo 'globalThis.everyup={"remove":"<PM2 앱 이름>"}'; curl -fsSL 'https://monitor.example.com/api/v1/collector/pm2.js'; } | node -
```

Windows에서는 PowerShell에서 실행합니다.

```powershell
'globalThis.everyup={"remove":"<PM2 앱 이름>"}', (irm 'https://monitor.example.com/api/v1/collector/pm2.js') | node -
```

이 서버의 앱을 모두 끊었다면 `/opt/everyup`, `C:\Program Files\EveryUp`, `~/.pm2/everyup` 폴더도 지울 수 있습니다.
[프로그램 버전](./versions)을 보내는 서버라면 `/opt/everyup/versions.sh`와 `C:\Program Files\EveryUp\versions`는 남겨 두세요.

### 앱을 고치지 않고 연결하기 {#auto-collect}

앱의 코드나 설정을 바꿀 수 없거나 지금 재시작할 수 없다면 연결 방법에서 **자동 수집**을 선택하세요. Linux의 systemd 서비스라면 Go를
포함해 언어와 관계없이 연결할 수 있습니다. 서비스 이름을 입력하고 앱이 있는 서버에서 설치 명령을 한 번 실행하면 됩니다. 앱은 재시작하지 않습니다.

| 데이터 | 내용 |
| --- | --- |
| API 요청 | 메서드, 경로, 상태 코드, 응답 시간. 앱이 호출한 다른 API와 데이터베이스는 **트레이스** 탭에 나옵니다. |
| 로그 | 이 서비스의 systemd 로그. 앱이 화면(stdout, stderr)에 출력한 내용도 포함됩니다. |

메트릭, 쿼리 문자열, 헤더, 바디는 받지 않습니다. 이 데이터가 필요하면 연결 방법에서 앱의 언어를 선택하세요. 앱 사이의 호출이 하나의 트레이스로
이어지지 않을 수도 있습니다.

- **필요한 것**: amd64·arm64 서버, Linux 커널 5.8 이상(RHEL 계열은 RHEL 8 이상)과 BTF(`/sys/kernel/btf/vmlinux`), 사용 가능한 메모리 600MB 이상(`free -m`의
  `available` 값), `sudo` 권한. 조건이 맞지 않으면 명령이 아무것도 바꾸지 않고 이유를 표시합니다.
- **테스트한 배포판**: Ubuntu 22.04, Ubuntu 24.04, AlmaLinux 8, AlmaLinux 9
- **설치하는 것**: OpenTelemetry Collector와, 요청을 관찰하는 eBPF Observer(`everyup-ebpf` 서비스). 앱이 여러 개여도 서버에 하나씩만 설치합니다.
- **앱이 여는 포트로 앱을 구분합니다.** 앱의 포트를 바꿨다면 명령을 다시 실행하세요. 32768 이상의 포트만 여는 앱은 연결할 수 없습니다.
- 앱을 더 연결하거나 연결을 끊으면 이 방법으로 연결한 다른 앱의 요청도 10초쯤 빠집니다. 앱을 재시작한 직후 몇 초의 요청도 빠질 수 있습니다.
- 이미 OpenTelemetry나 다른 추적 도구를 쓰는 앱은 연결하지 않습니다.
- 앱이 HTTPS를 직접 처리한다면 [HTTPS 요청의 제약](./ebpf-observer#notes)을 확인하세요. 컨테이너로 실행하는 앱은
  [Docker Collector](./quickstart#docker)로 연결하세요.
- 서버의 메모리가 모자라면 eBPF Observer가 먼저 종료됩니다. 하지만 eBPF Observer가 쓰던 메모리(약 120MB)는 1초쯤 뒤에 반환되므로, 그 사이에
  메모리를 많이 요청한 프로그램도 종료될 수 있습니다. eBPF Observer는 사용 가능한 메모리가 300MB 이상이 되면 다시 시작하지만,
  이런 일이 되풀이되면 꺼진 채로 둡니다. 메모리를 확보한 뒤 설치 명령을 다시 실행하거나 `sudo systemctl restart everyup-ebpf`로 켜세요.

::: warning 여러 사람이 로그인하는 서버에서 Node.js 앱을 실행한다면
eBPF Observer는 Node.js 앱에 붙을 때 앱의 디버거 포트(`127.0.0.1:9229`)를 잠깐 엽니다. 그 순간 같은 서버에 로그인한 다른 사용자가 이 포트에 접속하면
앱의 권한으로 코드를 실행할 수 있습니다. 믿을 수 없는 사용자가 있는 서버라면 앱을 연결하기 전에 이 동작을 끄세요. 끄면 요청은 그대로 수집하지만,
Node.js 앱이 호출한 API와 데이터베이스가 그 요청의 트레이스에 이어지지 않을 수 있습니다.

```bash
sudo mkdir -p /etc/systemd/system/everyup-ebpf.service.d
printf '[Service]\nEnvironment=OTEL_EBPF_NODEJS_ENABLED=false\n' | sudo tee /etc/systemd/system/everyup-ebpf.service.d/override.conf
sudo systemctl daemon-reload
```

이미 연결한 앱이 있다면 `sudo systemctl restart everyup-ebpf`도 실행하세요.
:::

연결을 끊으려면 앱이 있는 서버에서 실행하세요. 주소에는 EveryUp 주소를 씁니다. 다른 앱은 계속 수집하고, 마지막 앱을 끊으면 eBPF Observer도 삭제됩니다.

```bash
curl -fsSL 'https://monitor.example.com/api/v1/collector/install.sh' | sudo sh -s -- 'https://monitor.example.com' remove '<서비스 이름>'
```

### 환경 변수를 넣는 곳 {#env-places}

**실행 방법**에서 **터미널**을 선택하면 환경 변수와 실행 명령이 나옵니다. 컨테이너나 작업 스케줄러로 실행하는 앱은 같은 값을 아래 위치에 넣고
다시 시작하세요. `.env`에는 API Key가 들어 있으므로 앱을 실행하는 계정만 읽을 수 있게 하세요(`chmod 600 .env`).

**Docker Compose**: 서비스에 `env_file`을 지정하고 `docker compose up -d`를 실행합니다. 언어별 설치와 실행 명령은 이미지에
넣어야 합니다.

```yaml
services:
  orders-api:
    env_file: .env
```

`docker run --env-file`은 따옴표까지 값으로 읽습니다. 앱 이름이 따옴표로 묶여 있으면 따옴표를 지우세요.

**Windows 배치 파일과 작업 스케줄러**: 배치 파일에서는 `%20`을 `%%20`으로 씁니다. 작업 스케줄러에서는 실행할 프로그램으로 이
배치 파일을 지정하세요.

```bat
set "OTEL_SERVICE_NAME=orders-api"
set "OTEL_EXPORTER_OTLP_ENDPOINT=https://monitor.example.com/api/v1/otlp"
set "OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf"
set "OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%%20<API Key>"
```

**이미 OpenTelemetry를 사용하는 서비스**: 지금 `OTEL_`로 시작하는 값을 넣은 곳에서 값을 바꾸세요. systemd 유닛의 `Environment=`에 적는다면
`Bearer%20`을 `Bearer%%20`으로 씁니다. systemd는 `%`를 특수 문자로 처리하므로, 그대로 두면 그 변수를 무시합니다.

### 데이터가 오지 않을 때 {#no-data}

EveryUp이 데이터를 거부하면 **수신 확인**의 해당 데이터 아래에 이유와 할 일이 표시됩니다. API Key가 틀렸거나 없는 요청은 어느 앱이 보냈는지 알
수 없습니다. 이런 요청은 앱의 데이터가 하나도 들어오지 않은 동안에만, 보낸 곳의 IP 주소와 함께 관리자에게 표시됩니다. 이 기록은 Web을 다시
시작하면 지워집니다. 2분이 지나도 아무것도 오지 않으면 확인할 것과, 앱이 있는 서버에서 주소와 키를 확인하는 명령이 나옵니다.

EveryUp은 OTLP/HTTP의 **protobuf**만 받습니다. JSON으로 보낸 요청은 `400`으로 거부합니다. gRPC는 지원하지 않으며, gRPC로 보냈을 때는 화면에 이유도 표시되지 않습니다. Node.js
코드에서 exporter를 직접 만든다면 `@opentelemetry/exporter-trace-otlp-http`가 아니라 `@opentelemetry/exporter-trace-otlp-proto`처럼
`-proto`로 끝나는 패키지를 쓰세요. `-http` 패키지는 `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`를 지정해도 JSON을 보냅니다.

**재부팅과 정전**: 앱은 EveryUp에 접속할 수 없으면 몇 초에서 수십 초 동안만 다시 시도하고 그 데이터를 버립니다. 서버가 켜지면서 네트워크보다 앱이 먼저 시작하거나,
정전 전의 연결이 방화벽 같은 네트워크 장비에 남아 있으면 처음 몇 초의 요청과 로그가 빠질 수 있습니다. 접속할 수 있게 되면 앱을 다시 시작하지 않아도 이어서 들어옵니다.

### 기존 전송 대상도 유지하려면 {#keep-existing}

이미 OpenTelemetry를 사용하고 있고 기존 전송 대상도 유지하려면 OpenTelemetry Collector에 EveryUp용 exporter를
추가하세요. 앱의 공통 OTLP 주소를 바꾸면 기존 전송 대상이 대체될 수 있습니다.

## Linux 서버 연결 {#linux-server}

Docker를 쓰지 않는 서버도 명령 하나로 연결할 수 있습니다. **서버**에서 서버를 열고 **인프라** 탭의 **인프라 연결**을 누른 뒤
**연결**을 누르면 설치 명령이 나옵니다. 연결할 서버에서 이 명령을 한 번 실행하면 CPU·메모리·디스크·네트워크 값이 30초마다 들어옵니다.

명령은 다음 순서로 실행됩니다.

1. OpenTelemetry Collector의 공식 패키지(`otelcol-contrib` 0.167.0)를 GitHub에서 받아 설치합니다. deb와 rpm, amd64와 arm64를 자동으로 구분합니다.
2. 설정을 `/etc/otelcol-contrib/everyup.yaml`에 따로 저장합니다. API Key가 들어 있어 root와 Collector만 읽을 수 있습니다.
3. 설정을 검사한 뒤 systemd 서비스 `otelcol-contrib`를 시작합니다. 서버를 다시 시작해도 계속 실행됩니다.
4. 설치된 [프로그램 버전](./versions)을 보내고, 50분마다 다시 보내는 systemd 타이머 `everyup-versions`를 등록합니다. 스크립트(`/opt/everyup/versions.sh`)와
   API Key가 든 설정(`/etc/everyup/versions.conf`)은 root만 바꿀 수 있습니다. 이 단계가 실패해도 인프라 연결은 유지됩니다.

- **필요한 것**: systemd를 쓰는 Linux, `sudo` 권한, `curl`, 그리고 이 서버에서 EveryUp 주소로 접속할 수 있는 네트워크. 인바운드 포트는 열지 않아도 됩니다.
- **테스트한 배포판**: Ubuntu 24.04, AlmaLinux 8·9
- **이미 `otelcol-contrib`를 쓰는 서버**: 기존 설정과 버전은 바꾸지 않고 EveryUp 설정만 추가합니다. 설치된 버전이 0.167.0보다 오래되어 설정을 읽지
  못하면 아무것도 바꾸지 않고 멈춥니다. 이때는 패키지를 업그레이드한 뒤 다시 실행하세요.
- **실패한 경우**: 전에 쓰던 설정으로 되돌리고 이유를 표시합니다. 명령은 여러 번 실행해도 됩니다.

실행 상태와 로그는 연결한 서버에서 확인할 수 있습니다.

```bash
systemctl status otelcol-contrib
sudo journalctl -u otelcol-contrib -n 50
```

### 인터넷에 접속할 수 없는 서버 {#linux-offline}

인터넷에 접속할 수 있는 컴퓨터에서 [0.167.0 릴리스](https://github.com/open-telemetry/opentelemetry-collector-releases/releases/tag/v0.167.0)의
`otelcol-contrib_0.167.0_linux_amd64.deb`(또는 `.rpm`, `arm64`)를 받아 서버로 옮긴 다음 설치하세요. 그 뒤에 EveryUp의 설치 명령을 실행하면
패키지를 받지 않고 설정만 적용합니다.

```bash
sudo dpkg -i otelcol-contrib_0.167.0_linux_amd64.deb   # Ubuntu, Debian
sudo rpm -U otelcol-contrib_0.167.0_linux_amd64.rpm    # RHEL, Rocky, AlmaLinux
```

### 업그레이드와 제거 {#linux-upgrade}

EveryUp을 업그레이드한 뒤 **인프라** 탭에서 API Key를 다시 발급받아 새 명령을 실행하면, Collector도 새 EveryUp에 맞는 버전으로 업그레이드됩니다.
다른 설정과 함께 쓰는 Collector는 직접 업그레이드하세요.

EveryUp 설정만 있는 Collector는 패키지를 제거하면 됩니다. [자동 수집](#auto-collect)으로 연결한 앱과 [DB](./databases#disconnect)가 있다면 먼저 연결을 끊으세요.

```bash
sudo dpkg -P otelcol-contrib    # Ubuntu, Debian
sudo rpm -e otelcol-contrib     # RHEL, Rocky, AlmaLinux
sudo rm -rf /etc/otelcol-contrib /var/lib/otelcol-contrib /etc/tmpfiles.d/everyup-logs-*.conf
```

다른 설정과 함께 쓴다면 `/etc/otelcol-contrib/otelcol-contrib.conf`에서 `--config=/etc/otelcol-contrib/everyup.yaml`을 지우고
서비스를 다시 시작한 뒤 `everyup.yaml`을 지우세요.

[프로그램 버전](./versions)을 보내는 타이머는 따로 제거합니다.

```bash
sudo systemctl disable --now everyup-versions.timer
sudo rm -f /etc/systemd/system/everyup-versions.* /etc/everyup/versions.conf /opt/everyup/versions.sh
sudo rmdir --ignore-fail-on-non-empty /etc/everyup /opt/everyup
sudo systemctl daemon-reload
```

## Windows 서버 연결 {#windows-server}

Windows 서버도 명령 하나로 연결합니다. **인프라 연결**에서 **연결**을 누르면 나오는 화면에서 **실행 방법**을 **Windows**로 바꾸고 명령을 복사하세요. 연결할 서버에서
**Windows PowerShell**을 마우스 오른쪽 버튼으로 눌러 **관리자 권한으로 실행**한 뒤 붙여 넣으면 됩니다.

명령은 다음 순서로 실행됩니다.

1. OpenTelemetry Collector의 공식 설치 파일(`otelcol-contrib` 0.167.0 MSI)을 GitHub에서 받아 설치합니다. x64와 arm64를 자동으로 구분합니다.
2. 설정을 `C:\Program Files\OpenTelemetry Collector\everyup.yaml`에 저장합니다. API Key가 들어 있어 SYSTEM과 관리자만 읽을 수 있습니다.
3. 설정을 검사한 뒤 Windows 서비스 `otelcol-contrib`를 시작합니다. 서버를 다시 시작해도 계속 실행됩니다.
4. 설치된 [프로그램 버전](./versions)을 보내고, 50분마다 다시 보내는 예약 작업 `EveryUp versions`를 등록합니다. 스크립트와 API Key는
   `C:\Program Files\EveryUp\versions`에 있고 SYSTEM과 관리자만 열 수 있습니다. 이 단계가 실패해도 인프라 연결은 유지됩니다.

- **필요한 것**: Windows Server 2016 이상, 관리자 권한, 그리고 이 서버에서 EveryUp 주소로 접속할 수 있는 네트워크. 인바운드 포트는 열지 않아도 됩니다.
- **테스트한 버전**: Windows Server 2022, Windows Server 2025
- **이미 `otelcol-contrib`를 쓰는 서버**: 기존 설정과 버전은 바꾸지 않고 EveryUp 설정만 추가합니다.
- **다른 배포판(`otelcol` 등)을 MSI로 설치한 서버**: 두 배포판의 MSI는 함께 설치할 수 없으므로, 명령이 아무것도 바꾸지 않고 멈춥니다.
- **실패한 경우**: 전에 쓰던 설정으로 되돌리고 이유를 표시합니다. 명령은 여러 번 실행해도 됩니다.

Windows에는 load 값이 없어 CPU 차트에 load가 표시되지 않습니다. 실행 상태와 로그는 연결한 서버에서 확인할 수 있습니다.

```powershell
Get-Service otelcol-contrib
Get-WinEvent -MaxEvents 20 -FilterHashtable @{ LogName = 'Application'; ProviderName = 'otelcol-contrib' }
```

### 인터넷에 접속할 수 없는 Windows 서버 {#windows-offline}

인터넷에 접속할 수 있는 컴퓨터에서 [0.167.0 릴리스](https://github.com/open-telemetry/opentelemetry-collector-releases/releases/tag/v0.167.0)의
`otelcol-contrib_0.167.0_windows_x64.msi`를 받아 서버로 옮긴 다음 더블클릭해 설치하세요. 그 뒤에 EveryUp의 설치 명령을 실행하면
파일을 받지 않고 설정만 적용합니다.

### Windows에서 업그레이드와 제거 {#windows-upgrade}

업그레이드 방법은 [Linux와 같습니다](#linux-upgrade). EveryUp 설정만 있는 Collector는 관리자 PowerShell에서 제거하세요.

```powershell
Get-Package 'OpenTelemetry Collector*' | Uninstall-Package
Remove-Item -Recurse 'C:\Program Files\OpenTelemetry Collector'
```

[프로그램 버전](./versions)을 보내는 예약 작업은 따로 제거합니다.

```powershell
Unregister-ScheduledTask -TaskName 'EveryUp versions' -Confirm:$false
Remove-Item -Recurse 'C:\Program Files\EveryUp\versions'
if (-not (Get-ChildItem 'C:\Program Files\EveryUp')) { Remove-Item 'C:\Program Files\EveryUp' }
```

## 서버 로그 연결 {#server-logs}

앱을 고치지 않고도 서버에 이미 쌓이는 로그를 볼 수 있습니다. Linux의 로그 파일과 systemd 서비스, Windows의 로그 파일과 이벤트 로그를
앱마다 나누어 보냅니다. 서버에 OpenTelemetry Collector가 없어도 됩니다.

1. 서버의 **로그** 탭에서 **앱 연결**을 누르고 앱 이름을 입력한 뒤, 연결 방법에서 **로그 파일 · 시스템 로그**를 고릅니다.
2. 운영체제와 로그 종류를 선택하고 수집할 로그를 입력합니다.
3. 화면의 설치 명령을 로그가 있는 서버에서 한 번 실행합니다. 명령을 실행한 뒤에 기록된 로그부터 수집합니다.

| 로그 종류 | 입력하는 값 | 예 |
| --- | --- | --- |
| 로그 파일 | 전체 경로. 이름이 바뀌는 자리에는 `*`를 씁니다 | `/var/log/nginx/*.log`, `C:\inetpub\logs\LogFiles\W3SVC1\*.log` |
| systemd 서비스 | 서비스 이름 | `nginx` |
| Windows 이벤트 로그 | 이벤트 로그 이름 | `Application`, `System` |

앱이 여러 개면 앱마다 연결하세요. 명령을 실행할 때마다 `everyup-logs-<앱 ID>.yaml` 파일이 하나씩 늘고, 이미 연결한 로그와
[인프라 연결](#linux-server)은 그대로입니다.

- **레벨**: 줄의 앞부분(80바이트)에 있는 `ERROR`, `WARN`, `[crit]` 같은 레벨 표시를 따르고, 표시가 없으면 INFO로 기록합니다. JSON 로그는 `level`이나 `severity`
  값을 사용합니다. nginx와 Apache의 접근 로그는 상태 코드가 500 이상이면 ERROR이고, 요청 경로에 포함된 단어는 레벨에 영향을 주지 않습니다. 컨테이너 로그와
  같은 규칙입니다. systemd에 레벨을 지정해 남긴 로그와 Windows 이벤트는 원래 레벨을 그대로 사용합니다.
- **여러 줄 로그**: 파일에서는 한 줄이 로그 하나입니다. 스택 트레이스도 줄마다 나뉩니다.
- **재시작과 로그 교체**: 어디까지 읽었는지 저장하므로 Collector를 다시 시작하거나 로그 파일이 교체되어도 이어서 읽습니다. `app.log.1`,
  `app.log-20270101`처럼 이름 뒤에 번호나 날짜가 붙은 파일도 끝까지 읽습니다. EveryUp에 접속할 수 없는 동안의 로그는 서버에 보관했다가 다시 보냅니다.
  Collector가 꺼진 동안 교체되면서 압축된 파일은 읽지 못하므로, `logrotate`에 `compress`를 사용하면 `delaycompress`도 함께 설정하세요. `copytruncate`를
  사용하면 파일을 비우는 순간에 기록된 로그가 빠질 수 있습니다.
- **Windows 이벤트**: Collector가 직접 남긴 이벤트는 수집하지 않습니다. 서버의 [이벤트 뷰어나 명령](#windows-server)으로 확인하세요. Windows가 메시지를 찾지 못하는
  이벤트는 이벤트에 담긴 값만 표시합니다.
- **재부팅과 정전**: 서버가 켜지면 Collector도 자동으로 시작해 이어서 읽습니다. 다만 systemd 로그는 서버가 종료되는 동안 Collector보다 늦게 꺼진 서비스의
  마지막 로그가 빠질 수 있습니다. 서버가 갑자기 꺼지면 꺼지기 직전과 다시 켜진 직후 몇 초의 파일 로그가 빠지거나,
  꺼지기 직전의 systemd 로그나 Windows 이벤트 일부가 두 번 들어올 수 있습니다.

### Linux의 읽기 권한 {#server-logs-permission}

Collector는 root가 아니라 `otelcol-contrib` 사용자로 실행됩니다. 명령은 이 사용자가 고른 로그를 읽을 수 있게 하고, 바꾼 내용을 화면에 표시합니다.

- systemd 로그는 `systemd-journal` 그룹에, Ubuntu와 Debian의 `/var/log`처럼 `adm` 그룹이 읽는 로그는 `adm` 그룹에 이 사용자를 추가합니다.
- 그 밖의 파일은 로그 폴더에만 읽기 권한(ACL)을 추가합니다. 로그가 교체되어 새로 생기는 파일에도 적용됩니다. RHEL 계열처럼 부팅할 때 로그 폴더의 권한을
  되돌리는 서버에서도 유지되도록 `/etc/tmpfiles.d/everyup-logs-<앱 ID>.conf`를 만듭니다.
- 그래도 읽을 수 없으면 읽지 못한 파일을 알려 주고 아무것도 바꾸지 않습니다. 상위 폴더가 막혀 있는 경우가 많습니다.

### Windows의 로그 파일 {#server-logs-windows}

- **문자 인코딩**: UTF-8, CP949(EUC-KR), UTF-16 중에서 선택합니다. 파일과 다르면 명령이 중단되고 알맞은 인코딩을 안내합니다.
- **이름을 바꾸거나 지우는 앱**: Collector는 1초마다 파일을 잠깐 열어 읽습니다. 그 순간에는 앱이 파일 이름을 바꾸거나 지우지 못할 수 있으므로, 날짜별로 새 파일을
  만드는 방식을 권합니다.
- **IIS**: 로그를 모아서 기록하므로 요청 뒤 1분쯤 지나 들어올 수 있습니다.

### 로그 연결 끊기 {#server-logs-remove}

그 앱의 설정 파일을 빈 설정으로 바꾸고 서비스를 다시 시작하세요. 앱 ID는 앱 페이지 주소의 마지막 부분입니다. 이 Collector가 하는 일이 그것뿐이라면
[패키지를 지우세요](#linux-upgrade).

```bash
echo '{}' | sudo tee /etc/otelcol-contrib/everyup-logs-<앱 ID>.yaml
sudo systemctl restart otelcol-contrib
```

```powershell
Set-Content 'C:\Program Files\OpenTelemetry Collector\everyup-logs-<앱 ID>.yaml' '{}'
Restart-Service otelcol-contrib
```

### API Key 재발급 {#server-logs-rotate}

앱 페이지에서 API Key를 재발급하면 처음 연결할 때와 같은 단계가 새 API Key와 함께 나옵니다. 수집하던 로그를 그대로 입력하고 새 설치 명령을 실행하세요.
재발급한 뒤부터 새 명령을 실행할 때까지의 로그는 서버에 보관했다가 이어서 보냅니다.

## 시간 고르기 {#time-range}

서버, 앱, 컨테이너 화면에서는 탭과 같은 줄의 오른쪽 끝에서 볼 시간을 고릅니다. 탭이 없는 화면에서는 그래프 제목의 오른쪽에 있습니다.
기본은 최근 6시간이고, **로그** 탭은 최근 24시간입니다.

- **최근**: **1시간**·**6시간**·**24시간**·**7일**을 누르거나, 달력 버튼을 눌러 **최근 15분**부터 **어제**까지 목록에서 고릅니다. 서버 자원 화면에는 **최근 1년**까지 나옵니다.
- **지난 시간**: 달력 버튼을 누르고 **시작**과 **끝**을 입력한 뒤 **적용**을 누릅니다.
- **앞뒤로 옮기기**: 양옆의 화살표는 보고 있는 길이만큼 앞뒤로 옮깁니다.
- **그래프에서 확대하기**: 보고 싶은 부분을 마우스로 끌면 화면의 그래프와 목록이 모두 그 시간으로 바뀝니다. 가장 짧은 기간은 5분이고, 끌다가 Esc를 누르면 취소됩니다.
- **그래프에서 한 시각의 로그로 가기**: 그래프의 한 시점을 누르면 그 시각의 값이 고정되고, **이 시각의 로그 보기**와 **이 시각의 API 요청 보기**가 나옵니다. 누르면 그 시각 앞뒤 5분의 기록으로 이동합니다. Docker 서버의 **인프라** 탭에는 **이 시각의 컨테이너 보기**도 있습니다. 키보드에서는 좌우 방향키로 시점을 고르고 Enter를 누릅니다.

지난 시간을 보는 동안에는 자동 갱신과 실시간 로그가 꺼지고, 카드에는 현재 값 대신 그 시간의 평균과 최대가 나옵니다.
**되돌리기**를 누르면 앞에 보던 시간으로, 자동 갱신을 켜면 최근으로 돌아갑니다.

고른 시간은 탭을 옮기거나 컨테이너를 열어도 이어집니다. CPU가 높았던 구간의 원인은 이렇게 찾습니다.

1. 서버의 **인프라** 탭에서 CPU 그래프의 높은 부분을 끌어 확대합니다.
2. **컨테이너별로 보기**를 누릅니다. 그 시간의 평균이 높은 컨테이너부터 나옵니다. 상태와 응답 시간은 지금 값입니다.
3. 컨테이너를 열고 **로그** 탭에서 같은 시간의 로그를 봅니다.

고른 시간은 URL에 남습니다. 지난 시간을 고른 화면의 주소를 보내면 받은 사람도 같은 시간을 봅니다.

7일보다 긴 기간의 서버 자원은 한 시간이나 하루를 점 하나로 묶어 평균과 최대를 그립니다.
기간의 앞부분에 기록이 없으면 그 자리에 데이터를 보관하는 일수가 나옵니다. 일수는 [보존 기간](../reference/web#retention)에서 바꿀 수 있습니다.

## 로그 탐색하기

서버의 **로그** 탭은 그 서버의 앱과 컨테이너 로그를 한 목록에 시간순으로 보여 줍니다. 위쪽 그래프에서 로그가 늘어난 때를,
오른쪽의 **대상별 로그**에서 어느 앱이나 컨테이너의 오류인지 확인합니다. 이름을 누르거나 왼쪽 위 선택 상자에서 고르면 그 대상의 로그만 나옵니다.

그래프의 막대를 누르면 그 시간의 로그만 남고, **대상별 로그**도 그 시간의 건수로 바뀝니다. **자주 발생한 오류·경고**를 누르면 숫자나 ID만 다른 메시지를 하나로 세어 많은 순서로 보여 주고,
한 줄을 누르면 그 메시지의 로그로 이동합니다. 앱과 컨테이너의 페이지에 있는 **로그** 탭에서도 같은 방법으로 찾습니다.

로그가 아주 많으면 긴 기간의 검색이 끝나지 않을 수 있습니다. 그때는 기간을 줄이거나 대상을 하나 고릅니다.

## API 요청 탐색하기

서버의 **API 요청** 탭은 그 서버의 앱과 컨테이너가 받은 요청을 한 화면에 보여 줍니다. **요청 추이**에서 오류가 늘거나 응답이 느려진 때를,
오른쪽의 **대상별 요청**에서 어느 앱이나 컨테이너의 문제인지 확인합니다. 이름 아래의 작은 막대는 그 대상의 요청이고, 빨간 부분이 오류입니다. 이름을 누르거나 왼쪽 위 선택 상자에서 고르면 그 대상의 요청만 나옵니다.

그래프의 한 구간을 누르면 아래의 **오류 유형**, **Endpoint**, **전체 요청**이 그 시간의 것만 남고, **대상별 요청**의 수치도 그 시간의 값으로 바뀝니다. 오류 유형이나 Endpoint 한 줄을 누르면
최근 요청이 그 자리에서 펼쳐지고, 트레이스가 있는 요청은 눌러서 어느 단계가 느렸는지 볼 수 있습니다.

## 메트릭 탐색하기

서버의 **메트릭** 탭은 그 서버의 앱과 컨테이너를 한 화면에 보여 줍니다. 장애가 났거나, 알림 기준을 넘었거나, 메모리가 한도의
90% 이상인 대상은 맨 위에 큰 그래프로 두 개까지 나오고, 나머지는 한 줄씩 나옵니다.
왼쪽 위 선택 상자에서 앱이나 컨테이너를 선택하면 그 대상만 볼 수 있습니다. 앱과 컨테이너의 페이지에도 **메트릭** 탭이 있습니다.
대상이 하나면 문제가 없어도 큰 그래프로 나옵니다. 이때 크게 보이는 것은 API 응답 시간이고, 그 메트릭이 없으면 메모리입니다.

### 메트릭 하나 자세히 보기

작은 그래프를 누르면 그 자리에서 커집니다. 다시 줄이려면 브라우저의 뒤로 가기를 누릅니다. 한 줄이 펼쳐졌으면 **접기**를 눌러도 됩니다.
시리즈가 둘 이상이면 그래프 아래에 시리즈마다 현재, 최소, 최대, 평균이 나옵니다. 제목 옆의 정보 버튼에는 원래 이름과 마지막 수신 시각이 있습니다.

큰 그래프의 한 시점을 누르면 [그 시각의 로그와 API 요청](#time-range)으로 이동할 수 있습니다.

**필터**를 누르면 다음 조건을 조절할 수 있습니다.

- **Attribute 필터**: key, 값, 값 타입을 입력하고 **필터 적용**을 누릅니다. 최대 8개 조건을 모두 만족하는 시리즈를 조회합니다. 문자열 `"1"`과 숫자 `1`은 서로 다릅니다.
- **시리즈 선택**: Attribute 조합으로 검색하고 최대 6개를 선택합니다. 목록은 처음 200개까지 표시하므로, 원하는 시리즈가 없으면 Attribute 필터를 좁히세요. **기본값으로 되돌리기**를 누르면 현재 조건의 첫 6개가 선택됩니다.
- **원본 값·초당 증가량**: sum에서 선택하며, 기본값은 초당 증가량입니다. 단조 증가하는 sum에 한해, delta는 값을 수집 구간의 길이(초)로 나누고 cumulative는 같은 스트림의 연속된 두 값의 차이를 시간 차이로 나눕니다.

대상·크게 본 메트릭·필터·시리즈 선택·값 표시 방식은 [고른 시간](#time-range)과 함께 URL에 남습니다.

### histogram의 분포

histogram의 **선택한 시리즈의 값 분포**에는 차트와 같은 필터·시리즈·조회 기간을 적용합니다.
선은 수신한 포인트마다 계산한 p95이고, 분포의 p50·p95·p99는 저장된 bucket에서 계산합니다.

### 초당 증가량이 나오는 조건

초당 증가량에는 SDK가 보내는 누적 방식, 단조 증가 여부, 누적 시작 시각이 필요합니다.
인스턴스가 여러 개라면 `service.instance.id` 등으로 resource를 서로 다르게 지정해 보내야 합니다.
이 정보를 저장하지 않던 이전 버전에서 받은 sum은 원본 값으로 확인하세요.
누적 시작 정보가 없거나 재시작·겹침이 감지된 포인트는 증가량을 계산하지 않습니다. 알림 임계값은 원본 값과 비교합니다.
데이터 해석의 기준은 [OpenTelemetry 메트릭 모델](https://opentelemetry.io/docs/specs/otel/metrics/data-model/)입니다.

### 표시 한도

포인트가 화면에 그릴 수 있는 수보다 많으면 차트는 짧은 구간마다 가장 낮은 값과 가장 높은 값을 표시합니다.
계속 커지는 누적 값은 구간의 마지막 값을 표시합니다. 차트 요약의 평균도 표시된 포인트로 계산합니다.
분포는 선택한 시리즈의 전체 조회 기간을 사용하지만, 50,000개 포인트를 넘으면 수치를 표시하지 않고 범위를 줄이라는 안내를 보여 줍니다.

Attribute 조합마다 시리즈가 하나씩 생깁니다. 앱 하나가 24시간 동안 새로 만들 수 있는 시리즈는 5,000개이고, 넘으면 이미 있는
시리즈만 계속 저장합니다. 이때 메트릭 탭에 안내가 나오고 Web 로그에도 남습니다. 요청 ID나 사용자 ID처럼 값이 계속 늘어나는
Attribute는 메트릭에 넣지 마세요.

## 헤더·바디 상세 수집

**상세 수집 설정** 창에서 적용할 Java·Node.js 컨테이너를 선택한 뒤, **변경 사항 확인**을 눌러 다시 시작할 컨테이너를 확인합니다.
서버에서 `everyup-otel plan`으로 실제 Compose를 검증하고 적용 명령을 실행하면, 실행할 때마다
적용·검증·복구 결과가 Web에 표시됩니다. 자세한 내용은
[헤더·바디 상세 수집](./otel-instrumentation)을 참고하세요.
