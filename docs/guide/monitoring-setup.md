# 모니터링 설정

연결 방식에 따라 읽을 곳이 다릅니다.

- **[Docker Collector](#collector-guide)**: 설정 가이드로 수집 상태를 확인하고 수집 범위를 넓힙니다.
- **[OpenTelemetry로 직접 연결](#direct-otel)**: Docker 밖의 앱과 서버를 Docker Collector 없이 연결합니다.

Docker Collector를 처음 설치하려면 [Quick Start](./quickstart#docker)를 참고하세요.

## Docker Collector 설정 가이드 {#collector-guide}

Docker Collector가 있는 서버의 **개요** 탭에 **Docker Collector 설정 가이드**가 있습니다. 설정이 끝나기 전에는 탭 맨 위에,
끝난 뒤에는 아래쪽에 접혀 있습니다. 이 가이드가
Docker Collector 설치, 기본 수집, API 요청 자동 수집을 순서대로 진단합니다. Java·Node.js 컨테이너가 발견되면
같은 가이드에서 선택 기능인 헤더·바디 상세 수집 설정으로 바로 이어집니다.

## 수집 상태 읽는 법

| 표시 | 뜻 |
| --- | --- |
| **설치 대기** | Docker Collector가 아직 한 번도 보고하지 않았습니다. 서버 목록과 설정 가이드에 같이 보입니다. |
| **수신 대기** | 데이터를 아직 한 번도 받지 않았습니다. |
| **수집 지연** | 마지막으로 받은 지 10분이 넘었습니다. |

설치한 뒤의 연결 여부는 최근 2분 안에 Web과 통신했는지로, 설정 적용 여부는 Docker Collector가 보고한
설정이 요청한 수집 범위와 일치하는지로 판단합니다. 로그, 트레이스, 메트릭, 인프라는 데이터가 처음 들어온
시각과 마지막으로 들어온 시각을 기록하고, 화면은 이 값을 5초마다 갱신합니다.

대상을 등록하거나 전송 권한을 추가한 것만으로는 데이터가 들어오지 않습니다. 앱이나 Collector에 전송 설정을
적용한 뒤 **데이터 수신 확인**을 보세요. **수신 대기**와 **수집 지연**은 수신 이력으로 판단하므로, 지금
연결이 정상이라는 뜻은 아닙니다.

::: tip 통신은 되는데 계속 대기 상태라면
구버전 Docker Collector는 Web과 통신하더라도 설정 적용 확인이 대기 상태로 남을 수 있습니다. 최신 설치
명령으로 Docker Collector를 업데이트하세요.
:::

## Docker Collector에 기능 연결

Docker Collector가 있는 서버의 **개요** 탭에서, 설정 가이드의 **Docker로 인프라 수집**·**Docker로 메트릭 수집** 같은 버튼으로
아직 선택하지 않은 기능을 연결하세요. 대화 상자에서 **적용 명령 받기**를 누르면 새 적용 명령이 나옵니다.
ID·키·수집 이력은 유지됩니다. 이 명령을 그 호스트에서 실행하면 선택한 기능이 그 서버의 Docker Collector 전체에
적용되고, 앱은 다시 시작하지 않아도 됩니다.

서버 머리말의 **설치 명령 보기**는 Docker Collector를 설치하기 전에만 보입니다. 설치한 뒤에 다시 설치하려면 머리말의
**Docker Collector 관리**(⋮) 메뉴에서 **다시 설치**를 누르세요.

서버의 API 요청·로그·메트릭 탭에 있는 **앱 연결**과 인프라 탭의 **인프라 연결**은 [직접 연결](#direct-otel)만 다룹니다.

### 수집 범위를 고를 때 알아 둘 것 {#collection-scope}

설치할 때나 나중에 기능을 연결할 때나 똑같이 적용됩니다.

- **앱 메트릭**: 수신을 켠 뒤 앱이나 OpenTelemetry Collector가 메트릭을 보내도록 설정해야 합니다.
- **API 요청, 로그**: 고르면 Docker 탐색에 필요한 컨테이너 상태 수집도 함께 켜집니다.
- **API 요청**: 응답 시간과 트레이스를 수집하는 [eBPF Observer](./ebpf-observer)가 함께 설치됩니다. Docker Collector와
  권한이 분리되어 실행되고, 컨테이너 프로세스를 자동으로 찾으므로 포트 목록을 관리할 필요가 없습니다. 커널이 5.8보다 낮은 서버에는 설치되지 않습니다(RHEL 8 계열에는 설치됩니다).
- **인프라**: 이미 OpenTelemetry Collector로 인프라를 연결한 서버라면 [호스트 지표 출처](#host-metrics-source)를 하나 고릅니다.
- **컨테이너 상태를 뺀 경우**: 앱 데이터를 Docker Collector의 OTLP 게이트웨이(`:4318`)로 보내려면 앱마다 bearer 토큰을
  발급해 `Authorization` 헤더에 설정하세요. 발급 명령과 설정 예시는 [Collector 네트워킹 안내](../reference/collector#networking)에 있습니다.

## 호스트 지표 출처 {#host-metrics-source}

서버 하나의 호스트 지표(CPU·메모리·디스크)는 한 곳에서만 수집합니다. Docker Collector의 인프라 기능과
OpenTelemetry Collector(**인프라 연결**)가 같은 호스트를 수집하게 되는 경우, EveryUp은 둘 중 하나를 고르게 합니다.
고르지 않으면 연결하지 않습니다.

| 상황 | 고르는 곳 |
| --- | --- |
| OpenTelemetry Collector로 인프라를 연결한 서버에 Docker Collector 설치 | 설치 창의 **호스트 지표 출처** (수집 범위가 **기본**이면 묻지 않습니다) |
| Docker Collector가 호스트 지표를 수집하는 서버에서 **인프라 연결** | 인프라 연결 대화 상자 |
| OpenTelemetry Collector로 인프라를 연결한 서버에서 Docker Collector에 인프라 추가 | 설정 가이드의 기능 연결 대화 상자 |
| 두 서버 합치기 | **다른 서버 합치기** 대화 상자 |

- **Docker Collector**를 남기면 OpenTelemetry Collector 인프라 리소스의 연결을 중지합니다. 이미 수집한 기록은 남습니다.
- **OpenTelemetry Collector**를 남기면 Docker Collector의 수집에서 인프라를 뺍니다. Docker Collector가 이미
  설치되어 있다면 화면에 나오는 적용 명령을 그 호스트에서 실행하세요.

## 같은 호스트의 서버 합치기 {#same-host-merge}

Docker Collector를 설치한 호스트를 서버로도 따로 등록했다면, 같은 호스트가 서버 두 개로 나뉘어 보입니다.
이전 버전에서 Docker 환경으로 연결한 호스트는 업그레이드 뒤 같은 이름의 서버가 됩니다. 같은 이름의 서버가
이미 있으면 새 서버의 이름 뒤에 ` (2)`가 붙습니다. EveryUp은 서버를 자동으로 합치지 않습니다.

서버 이름은 전체에서 하나입니다(대소문자와 앞뒤 공백은 구분하지 않습니다). 이전 버전의 그룹은 없어졌고, 그룹이 달라 이름이
같았던 서버는 업그레이드할 때 합쳐지지 않고 이름이 바뀝니다. 가장 먼저 만든 서버가 이름을 그대로 쓰고, 나머지는 이름 뒤에
옛 그룹 이름이 붙습니다(예: `api-server (Staging)`). 그 이름도 이미 있으면 ` (2)`가 더 붙습니다.

Docker Collector가 있는 서버와 직접 등록한 서버의 이름이 ` (2)` 같은 접미사만 빼고 같으면, 사이드바의 **개요** 화면 맨 아래에 **같은 호스트 후보**가 나타납니다.
**합치기**를 누르면 직접 등록한 서버가 열리고, 합칠 서버가 선택된 **다른 서버 합치기** 대화 상자가 열립니다.
다른 호스트라면 **다른 호스트**를 누르세요. 이 답은 모든 사용자에게 적용되므로 다시 묻지 않습니다.
이름이 달라도 서버 머리말의 **서버 설정**(⚙)에서 **다른 서버 합치기**를 눌러 직접 합칠 수 있습니다.

- 선택한 서버의 대상(컨테이너와 Docker Collector 포함)은 모두 지금 서버로 옮겨지고, 선택한 서버는 삭제됩니다.
  삭제된 서버의 주소로 들어오면 남은 서버로 이동합니다.
- Docker Collector의 ID와 API Key는 바뀌지 않으므로 호스트에서 다시 설치하지 않아도 됩니다.
- 서버 하나에는 Docker Collector를 하나만 둘 수 있습니다. 두 서버 모두 Docker Collector가 있으면 합칠 수 없습니다.
- 두 서버가 모두 호스트 지표를 수집하면 [호스트 지표 출처](#host-metrics-source)를 하나 고릅니다.

## OpenTelemetry로 직접 연결 {#direct-otel}

Docker 밖에서 실행되는 앱은 API 요청·로그·메트릭을 OpenTelemetry로 직접 보냅니다.
서버 자원은 표준 OpenTelemetry Collector로 보냅니다([Linux 서버](#linux-server), [Windows 서버](#windows-server)).

| 데이터 | 대시보드에서 여는 경로 |
| --- | --- |
| 앱의 API 요청·트레이스, 로그, 메트릭 | **서버** › 서버 › **API 요청**·**로그**·**메트릭** 탭 › **앱 연결** |
| 앱을 고치지 않고 읽는 [서버 로그](#server-logs) | **서버** › 서버 › **로그** 탭 › **앱 연결** |
| 서버 자원 | **서버** › 서버 › **인프라** 탭 › **인프라 연결** |

서버의 **개요** 탭에 있는 같은 이름의 버튼을 눌러도 같은 대화 상자가 열립니다. 트레이스는 따로 연결하지 않습니다.
**API 요청**을 받으면 앱 페이지의 **트레이스** 탭에도 데이터가 들어옵니다.

### 앱 연결하기 {#connect-app}

1. **앱 연결**을 누르고 앱 이름, 연결 방법, 받을 데이터를 고릅니다. 데이터는 세 가지 모두 켜져 있습니다.
2. 앱을 실행하는 운영체제를 고르고 화면의 순서대로 설치, 환경 변수, 실행을 진행합니다. **환경 변수 복사**로 전송 주소와
   API Key를 한 번에 복사할 수 있습니다. API Key는 이 창을 닫으면 다시 볼 수 없습니다.
3. 앱에 요청을 한 번 보내고 **수신 확인**을 봅니다. 로그와 API 요청은 몇 초, 메트릭은 1분쯤 뒤에 **수집 중**이 됩니다.

![앱 연결 대화 상자. 앱 이름 입력란, 연결 방법 선택(Node.js, Python, Java, Go, 이미 OpenTelemetry 사용 중, 로그 파일 · 시스템 로그), 모두 켜진 API 요청·로그·메트릭 선택, API Key는 한 번만 표시된다는 안내와 연결 버튼이 있다.](/images/monitoring-setup-connect-light.webp){.only-light width=672 height=462}
![앱 연결 대화 상자. 앱 이름 입력란, 연결 방법 선택(Node.js, Python, Java, Go, 이미 OpenTelemetry 사용 중, 로그 파일 · 시스템 로그), 모두 켜진 API 요청·로그·메트릭 선택, API Key는 한 번만 표시된다는 안내와 연결 버튼이 있다.](/images/monitoring-setup-connect-dark.webp){.only-dark width=672 height=462}

같은 서버에는 이름이 같은 앱을 둘 수 없습니다(대소문자와 앞뒤 공백은 구분하지 않습니다). 이미 있는 이름을 입력하면 그 앱으로
가는 링크와, 아직 받지 않는 데이터를 켜는 버튼이 나옵니다. 다른 서버에 있는 앱이라면 그 앱 페이지에서 **다른 서버로 옮기기**로
옮기세요.

연결한 앱에 데이터를 더하려면 그 앱의 페이지에서 **연결 전** 탭을 열거나, 연결 줄의 **연결 추가**를 누르세요. API Key는
그대로입니다. 화면에 나온 `OTEL_…_EXPORTER=none` 줄을 앱의 환경 변수에서 지우고 앱을 다시 시작하면 됩니다.

이 서버에 Docker Collector가 있다면 컨테이너로 실행하는 앱은 [상세 수집 설정](./otel-instrumentation)에서 연결하세요. 대화
상자에도 그 버튼이 있습니다. 같은 호스트의 Docker Collector가 다른 서버에 설치되어 있다면 먼저
[두 서버를 합치세요](#same-host-merge).

### 환경 변수를 넣는 곳 {#env-places}

대화 상자는 터미널에서 앱을 실행하는 방법을 보여 줍니다. 서비스나 컨테이너로 실행한다면 같은 값을 아래 위치에 넣고 다시
시작하세요. `.env`에는 API Key가 들어 있으므로 앱을 실행하는 계정만 읽을 수 있게 하세요(`chmod 600 .env`).

**systemd**: 서비스의 `[Service]`에 파일을 지정합니다.

```ini
[Service]
EnvironmentFile=/opt/orders-api/.env
```

```bash
sudo systemctl daemon-reload
sudo systemctl restart orders-api
```

`Environment=`에 직접 적는다면 `Bearer%20`을 `Bearer%%20`으로 바꾸세요. systemd는 `%`를 특수 문자로 읽어 그대로 두면
그 변수를 버립니다.

**Docker Compose**: 서비스에 `env_file`을 지정하고 `docker compose up -d`를 실행합니다. 언어별 설치와 실행 명령은 이미지에
넣어야 합니다.

```yaml
services:
  orders-api:
    env_file: .env
```

`docker run --env-file`은 따옴표까지 값으로 읽습니다. 앱 이름이 따옴표로 묶여 있으면 따옴표를 지우세요.

**Windows 배치 파일과 작업 스케줄러**: 배치 파일에서는 `%20`을 `%%20`으로 씁니다. 작업 스케줄러에는 이 배치 파일을 실행할
프로그램으로 지정하세요.

```bat
set "OTEL_SERVICE_NAME=orders-api"
set "OTEL_EXPORTER_OTLP_ENDPOINT=https://monitor.example.com/api/v1/otlp"
set "OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf"
set "OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%%20<API Key>"
```

**Windows 서비스**: 관리자 PowerShell에서 그 서비스에만 환경 변수를 지정합니다. 이미 있던 `Environment` 값은 이 목록으로 바뀝니다.

```powershell
$values = @(
  'OTEL_SERVICE_NAME=orders-api'
  'OTEL_EXPORTER_OTLP_ENDPOINT=https://monitor.example.com/api/v1/otlp'
  'OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf'
  'OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20<API Key>'
)
New-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\OrdersApi' -Name Environment -PropertyType MultiString -Value $values -Force
Restart-Service OrdersApi
```

**IIS**: 관리자 PowerShell에서 응용 프로그램 풀에 변수마다 한 번씩 추가하고 풀을 재생합니다.

```powershell
$appcmd = "$env:WINDIR\System32\inetsrv\appcmd.exe"
& $appcmd set config -section:system.applicationHost/applicationPools "/+[name='OrdersApi'].environmentVariables.[name='OTEL_SERVICE_NAME',value='orders-api']" /commit:apphost
& $appcmd recycle apppool OrdersApi
```

### 데이터가 오지 않을 때 {#no-data}

**수신 확인**은 EveryUp이 데이터를 받지 않은 이유와 할 일을 그 데이터 옆에 보여 줍니다. API Key가 틀렸거나 없으면 어느
앱인지 알 수 없으므로, 아무 데이터도 오지 않은 동안 보낸 곳의 IP 주소와 함께 관리자에게만 보입니다. 이 기록은 Web을 다시
시작하면 지워집니다. 2분이 지나도 아무것도 오지 않으면 확인할 것과, 앱이 있는 서버에서 주소와 키를 확인하는 명령이 나옵니다.

EveryUp은 OTLP/HTTP의 **protobuf**만 받습니다. JSON은 `400`으로 거절하고, gRPC는 받지 않으며 이유도 표시하지 못합니다. Node.js
코드에서 exporter를 직접 만든다면 `@opentelemetry/exporter-trace-otlp-http`가 아니라 `@opentelemetry/exporter-trace-otlp-proto`처럼
`-proto`로 끝나는 패키지를 쓰세요. `-http` 패키지는 `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`를 지정해도 JSON을 보냅니다.

### 다른 곳에도 보내고 있을 때 {#keep-existing}

이미 OpenTelemetry를 사용하고 있고 기존 전송 대상도 유지하려면 OpenTelemetry Collector에 EveryUp용 exporter를
추가하세요. 앱의 공통 OTLP 주소를 바꾸면 기존 전송 대상이 대체될 수 있습니다.

## Linux 서버 연결 {#linux-server}

Docker를 쓰지 않는 서버도 명령 하나로 연결할 수 있습니다. **서버**에서 서버를 열고 **인프라** 탭의 **인프라 연결**을 누른 뒤
**연결**을 누르면 설치 명령이 나옵니다. 연결할 서버에서 이 명령을 한 번 실행하면 CPU·메모리·디스크·네트워크 값이 30초마다 들어옵니다.

명령은 다음 순서로 실행됩니다.

1. OpenTelemetry Collector의 공식 패키지(`otelcol-contrib` 0.167.0)를 GitHub에서 받아 설치합니다. deb와 rpm, amd64와 arm64를 스스로 구분합니다.
2. 설정을 `/etc/otelcol-contrib/everyup.yaml`에 따로 저장합니다. API Key가 들어 있어 root와 Collector만 읽을 수 있습니다.
3. 설정을 검사한 뒤 systemd 서비스 `otelcol-contrib`를 시작합니다. 서버를 다시 시작해도 계속 실행됩니다.

- **필요한 것**: systemd를 쓰는 Linux, `sudo` 권한, `curl`, 그리고 이 서버에서 EveryUp 주소로 접속할 수 있는 네트워크. 외부에서 들어오는 포트는 열지 않습니다.
- **확인한 배포판**: Ubuntu 24.04, AlmaLinux 9
- **이미 `otelcol-contrib`을 쓰는 서버**: 기존 설정과 버전은 바꾸지 않고 EveryUp 설정만 더합니다. 설치된 버전이 0.167.0보다 오래되어 설정을 읽지
  못하면 아무것도 바꾸지 않고 멈춥니다. 이때는 패키지를 올린 뒤 다시 실행하세요.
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

### 버전 올리기와 제거 {#linux-upgrade}

EveryUp을 업그레이드한 뒤 **인프라** 탭에서 API Key를 다시 발급받아 새 명령을 실행하면, Collector도 그 EveryUp이 쓰는 버전으로 올라갑니다.
다른 설정과 함께 쓰는 Collector의 버전은 직접 올리세요.

EveryUp만 쓰던 Collector는 패키지를 지우면 됩니다.

```bash
sudo dpkg -P otelcol-contrib    # Ubuntu, Debian
sudo rpm -e otelcol-contrib     # RHEL, Rocky, AlmaLinux
sudo rm -rf /etc/otelcol-contrib /var/lib/otelcol-contrib /etc/tmpfiles.d/everyup-logs-*.conf
```

다른 설정과 함께 쓴다면 `/etc/otelcol-contrib/otelcol-contrib.conf`에서 `--config=/etc/otelcol-contrib/everyup.yaml`을 지우고
서비스를 다시 시작한 뒤 `everyup.yaml`을 지우세요.

## Windows 서버 연결 {#windows-server}

Windows 서버도 명령 하나로 연결합니다. **인프라 연결**의 결과 화면에서 **실행 방법**을 **Windows**로 바꾸고 명령을 복사하세요. 연결할 서버에서
**Windows PowerShell**을 마우스 오른쪽 버튼으로 눌러 **관리자 권한으로 실행**한 뒤 붙여 넣으면 됩니다.

명령은 다음 순서로 실행됩니다.

1. OpenTelemetry Collector의 공식 설치 파일(`otelcol-contrib` 0.167.0 MSI)을 GitHub에서 받아 설치합니다. x64와 arm64를 스스로 구분합니다.
2. 설정을 `C:\Program Files\OpenTelemetry Collector\everyup.yaml`에 저장합니다. API Key가 들어 있어 SYSTEM과 관리자만 읽을 수 있습니다.
3. 설정을 검사한 뒤 Windows 서비스 `otelcol-contrib`를 시작합니다. 서버를 다시 시작해도 계속 실행됩니다.

- **필요한 것**: Windows Server 2016 이상, 관리자 권한, 그리고 이 서버에서 EveryUp 주소로 접속할 수 있는 네트워크. 외부에서 들어오는 포트는 열지 않습니다.
- **확인한 버전**: Windows Server 2022, Windows Server 2025
- **이미 `otelcol-contrib`을 쓰는 서버**: 기존 설정과 버전은 바꾸지 않고 EveryUp 설정만 더합니다.
- **다른 배포판(`otelcol` 등)을 MSI로 설치한 서버**: 두 배포판의 MSI는 함께 설치할 수 없으므로, 명령이 아무것도 바꾸지 않고 멈춥니다.
- **실패한 경우**: 전에 쓰던 설정으로 되돌리고 이유를 표시합니다. 명령은 여러 번 실행해도 됩니다.

Windows에는 Load 값이 없어 CPU 그래프에 표시하지 않습니다. 실행 상태와 로그는 연결한 서버에서 확인할 수 있습니다.

```powershell
Get-Service otelcol-contrib
Get-WinEvent -MaxEvents 20 -FilterHashtable @{ LogName = 'Application'; ProviderName = 'otelcol-contrib' }
```

### 인터넷에 접속할 수 없는 Windows 서버 {#windows-offline}

인터넷에 접속할 수 있는 컴퓨터에서 [0.167.0 릴리스](https://github.com/open-telemetry/opentelemetry-collector-releases/releases/tag/v0.167.0)의
`otelcol-contrib_0.167.0_windows_x64.msi`를 받아 서버로 옮긴 다음 두 번 눌러 설치하세요. 그 뒤에 EveryUp의 설치 명령을 실행하면
파일을 받지 않고 설정만 적용합니다.

### Windows에서 버전 올리기와 제거 {#windows-upgrade}

버전은 [Linux와 같은 방법](#linux-upgrade)으로 올립니다. EveryUp만 쓰던 Collector는 관리자 PowerShell에서 지우세요.

```powershell
Get-Package 'OpenTelemetry Collector*' | Uninstall-Package
Remove-Item -Recurse 'C:\Program Files\OpenTelemetry Collector'
```

## 서버 로그 연결 {#server-logs}

앱을 고치지 않고도 서버에 이미 쌓이는 로그를 볼 수 있습니다. Linux의 로그 파일과 systemd 서비스, Windows의 로그 파일과 이벤트 로그를
앱마다 나누어 보냅니다. 서버에 OpenTelemetry Collector가 없어도 됩니다.

1. 서버의 **로그** 탭에서 **앱 연결**을 누르고 앱 이름을 입력한 뒤, 연결 방법에서 **로그 파일 · 시스템 로그**를 고릅니다.
2. 운영체제와 로그 종류를 고르고 수집할 로그를 입력합니다.
3. 화면의 설치 명령을 로그가 있는 서버에서 한 번 실행합니다. 명령을 실행한 뒤에 기록된 로그부터 수집합니다.

| 로그 종류 | 입력하는 값 | 예 |
| --- | --- | --- |
| 로그 파일 | 전체 경로. 이름이 바뀌는 자리에는 `*`를 씁니다 | `/var/log/nginx/*.log`, `C:\inetpub\logs\LogFiles\W3SVC1\*.log` |
| systemd 서비스 | 서비스 이름 | `nginx` |
| Windows 이벤트 로그 | 이벤트 로그 이름 | `Application`, `System` |

앱이 여러 개면 앱마다 연결하세요. 명령을 실행할 때마다 `everyup-logs-<앱 ID>.yaml` 파일이 하나씩 늘고, 이미 연결한 로그와
[인프라 연결](#linux-server)은 그대로입니다.

- **레벨**: 줄의 앞부분(80바이트)에 있는 `ERROR`, `WARN`, `[crit]` 같은 레벨 표시로 정하고, 없으면 INFO입니다. JSON 로그는 `level`이나 `severity`
  값을 씁니다. nginx와 Apache의 접근 로그는 상태 코드가 500 이상이면 ERROR이고, 요청 경로에 든 단어는 레벨에 영향을 주지 않습니다. 컨테이너 로그와
  같은 규칙입니다. systemd에 레벨을 정해서 남긴 로그와 Windows 이벤트는 그 레벨을 씁니다.
- **여러 줄 로그**: 파일에서는 한 줄이 로그 하나입니다. 스택 트레이스도 줄마다 나뉩니다.
- **재시작과 로그 교체**: 어디까지 읽었는지 저장하므로 Collector를 다시 시작하거나 로그 파일이 교체되어도 이어서 읽습니다. `app.log.1`,
  `app.log-20270101`처럼 이름 뒤에 번호나 날짜가 붙은 파일도 끝까지 읽습니다. EveryUp에 접속할 수 없는 동안의 로그는 서버에 보관했다가 다시 보냅니다.
  Collector가 꺼진 동안 교체되면서 압축된 파일은 읽지 못하므로, `logrotate`에 `compress`를 쓰면 `delaycompress`도 함께 쓰세요. `copytruncate`를
  쓰면 파일을 비우는 순간에 기록된 로그가 빠질 수 있습니다.
- **재부팅과 정전**: 서버가 켜지면 Collector도 자동으로 시작해 이어서 읽습니다. 다만 systemd 로그는 서버가 종료되는 동안 Collector보다 늦게 꺼진 서비스의
  마지막 로그가 빠질 수 있습니다. 서버가 갑자기 꺼지면 꺼지기 직전과 다시 켜진 직후 몇 초의 파일 로그가 빠지거나,
  꺼지기 직전의 systemd 로그 일부가 두 번 들어올 수 있습니다.

### Linux의 읽기 권한 {#server-logs-permission}

Collector는 root가 아니라 `otelcol-contrib` 사용자로 실행됩니다. 명령은 이 사용자가 고른 로그를 읽을 수 있게 하고, 바꾼 내용을 화면에 표시합니다.

- systemd 로그는 `systemd-journal` 그룹에, Ubuntu와 Debian의 `/var/log`처럼 `adm` 그룹이 읽는 로그는 `adm` 그룹에 이 사용자를 추가합니다.
- 그 밖의 파일은 로그 폴더에만 읽기 권한(ACL)을 추가합니다. 로그가 교체되어 새로 생기는 파일에도 적용됩니다. RHEL 계열처럼 부팅할 때 로그 폴더의 권한을
  되돌리는 서버에서도 유지되도록 `/etc/tmpfiles.d/everyup-logs-<앱 ID>.conf`를 만듭니다.
- 그래도 읽을 수 없으면 읽지 못한 파일을 알려 주고 아무것도 바꾸지 않습니다. 상위 폴더가 막혀 있는 경우가 많습니다.

### Windows의 로그 파일 {#server-logs-windows}

- **문자 인코딩**: UTF-8, CP949(EUC-KR), UTF-16 중에서 고릅니다. 파일과 다르면 명령이 멈추고 알맞은 인코딩을 안내합니다.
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

앱 페이지에서 API Key를 재발급하면 연결할 때와 같은 단계가 새 키와 함께 나옵니다. 수집하던 로그를 그대로 입력하고 새 설치 명령을 실행하세요.
재발급한 뒤부터 새 명령을 실행할 때까지의 로그는 서버에 보관했다가 이어서 보냅니다.

## 메트릭 탐색하기

서버의 **메트릭** 탭은 그 서버의 앱과 컨테이너가 보낸 메트릭을 대상별 차트로 모두 보여 줍니다. 임계값을 넘은 메트릭이 맨 앞에 옵니다.
왼쪽 위 선택 상자에서 앱이나 컨테이너를 고르면 그 대상만 볼 수 있습니다. 앱과 컨테이너의 페이지에도 **메트릭** 탭이 있습니다.

### 메트릭 하나 자세히 보기

차트 오른쪽 위의 상세 보기 버튼을 누르면 메트릭 하나를 크게 열고 다음 조건을 조절할 수 있습니다.

- **Attribute 필터**: key, 값, 값 타입을 입력하고 **필터 적용**을 누릅니다. 최대 8개 조건을 모두 만족하는 시리즈를 조회합니다. 문자열 `"1"`과 숫자 `1`은 서로 다릅니다.
- **시리즈 선택**: Attribute 조합으로 검색하고 최대 6개를 선택합니다. 목록은 처음 200개까지 표시하므로, 원하는 시리즈가 없으면 Attribute 필터를 좁히세요. **기본 선택**은 현재 조건의 첫 6개를 선택합니다.
- **원값·초당 증가량**: sum의 상세 보기에서 고릅니다. 처음에는 초당 증가량입니다. 단조 증가하는 sum에 한해, delta는 값을 수집 구간의 초로 나누고 cumulative는 같은 스트림의 연속된 두 값의 차이를 시간 차이로 나눕니다.

기간·대상·상세 보기·필터·시리즈 선택·값 표시 방식은 URL에 남습니다. 기간은 접속 시점을 기준으로 다시 계산합니다.

### histogram의 분포

histogram의 **선택한 시리즈의 기간 분포**에는 차트와 같은 필터·시리즈·조회 기간을 적용합니다.
선은 수신한 포인트마다 계산한 p95이고, 분포의 p50·p95·p99는 저장된 bucket에서 계산합니다.

### 초당 증가량이 나오는 조건

초당 증가량에는 SDK가 보내는 누적 방식, 단조 증가 여부, 누적 시작 시각이 필요합니다.
여러 인스턴스는 `service.instance.id` 등으로 서로 다른 resource를 보내야 합니다.
이 정보를 저장하지 않던 이전 버전에서 받은 sum은 원값으로 확인하세요.
누적 시작 정보가 없거나 재시작·겹침이 감지된 포인트는 증가량을 계산하지 않습니다. 알림 임계값은 원값 기준입니다.
데이터 해석의 기준은 [OpenTelemetry 메트릭 모델](https://opentelemetry.io/docs/specs/otel/metrics/data-model/)입니다.

### 표시 한도

차트는 선택한 시리즈의 최근 5,000개 포인트까지 표시하고, 차트 요약의 평균도 표시된 포인트로 계산합니다.
한도를 넘으면 기간이나 Attribute 필터를 좁히세요.
분포는 선택한 시리즈의 전체 조회 기간을 사용하지만, 50,000개 포인트를 넘으면 수치를 표시하지 않고 범위를 줄이라는 안내를 보여 줍니다.

## 헤더·바디 상세 수집

적용할 Java·Node.js 컨테이너를 직접 고른 뒤 **변경 사항 확인**으로 재시작 범위를 확인합니다.
서버에서 `everyup-otel plan`으로 실제 Compose를 검증하고 적용 명령을 실행하면, 실행할 때마다
적용·검증·복구 결과가 Web에 표시됩니다. 자세한 내용은
[헤더·바디 상세 수집](./otel-instrumentation)을 참고하세요.
