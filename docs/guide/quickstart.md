# 빠른 시작

대시보드 서버에 Web을 띄우고 업타임 모니터를 하나 추가해 첫 체크 결과를 확인합니다. 2단계에서 모니터가
**정상**으로 표시되면 기본 구성은 끝입니다. 그다음 필요한 기능을 직접 연결하고, Linux Docker 호스트라면
Docker Collector도 설치할 수 있습니다. 두 단계 모두 선택 사항입니다.

## 준비물

- **대시보드 서버**: Docker와 Docker Compose
- **네트워크**: 대시보드 서버에서 확인할 주소나 포트에 접속할 수 있어야 합니다.

## 1. Web 실행 (대시보드 서버)

**대시보드 서버에서** Compose 파일을 받습니다.

```bash
mkdir everyup && cd everyup
BASE=https://raw.githubusercontent.com/ai-turn/everyup/main
curl -fO "$BASE/web/docker-compose.yml"
```

### 공개 주소와 암호화 키 설정 {#public-url}

실행하기 전에 같은 디렉터리의 `.env`에 두 값을 적습니다. 주소는 실제 값으로 바꾸세요.

```bash
echo 'EVERYUP_PUBLIC_URL=http://<대시보드 서버 IP>:3001' > .env
echo "EVERYUP_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env
chmod 600 .env
```

- **`EVERYUP_PUBLIC_URL`**: 사용자와 모니터링할 서버가 Web에 접속하는 주소입니다. 이 주소가 있어야 알림에 대상을 여는 링크와
  장애를 확인하는 링크가 들어갑니다. Docker Collector 설치 명령과 앱의 데이터 전송 주소에도 쓰이므로 모니터링할 서버에서 접속할 수
  있어야 하며, **`localhost`는 쓸 수 없습니다**. 도메인이 있다면 `https://monitor.example.com`처럼 적습니다.
- **`EVERYUP_ENCRYPTION_KEY`**: 알림 채널의 비밀값과 API Key를 암호화하는 키입니다. 만들어진 값은 비밀번호 관리자
  등 대시보드 서버가 아닌 곳에도 저장하세요. 나중에 다른 키로 바꾸면 저장한 비밀값을 읽을 수 없습니다.

`10.0.0.5`나 `192.168.0.10`처럼 사설망에 있는 서버를 확인하려면 `.env`에 한 줄을 더 추가하세요. 기본 설정에서는 내부 주소를 거부합니다
([내부 주소 허용하기](./uptime-monitors#private-addresses)).

```bash
echo 'EVERYUP_ALLOW_PRIVATE_NETWORKS=true' >> .env
```

실제 서버를 연결할 계획이라면 [처음 연결하기 전에 정할 것](./before-connecting)에서 HTTPS, 보존 기간, 백업도 함께 정하세요.
다른 환경 변수도 `.env`에 적으면 적용됩니다([전체 목록](../reference/web#env)). `.env` 없이도 실행되므로 시험해 보기만 한다면 이
단계를 건너뛰어도 됩니다.

### 실행하기

```bash
docker compose up -d
```

브라우저에서 `http://<대시보드 서버 IP>:3001`을 열고 첫 관리자 계정을 만듭니다.
열리지 않으면 [대시보드가 열리지 않습니다](./troubleshooting#web-not-reachable)를 확인하세요.

## 2. 업타임 모니터 추가 (브라우저)

1. **서버** 화면에서 **서버 추가**를 누르고, 옆에 열린 패널에 **이름**을 입력한 뒤 **서버 추가**를 누릅니다. 2. 추가가
끝나면 **서버 보기**를 누릅니다. 3. 열린 서버 페이지에서 **업타임 모니터 추가**를 누릅니다. **방식**은 **웹 주소 (HTTP)**로 두고, **이름**과 확인할 공개 **URL**(예: `https://api.example.com/health`)을
입력한 뒤 **모니터 추가**를 누릅니다. 나머지 값은 기본값으로 두어도 됩니다.

체크는 Web이 수행하므로 대상에 아무것도 설치하지 않아도 됩니다. 첫 체크는 추가하자마자 실행되고, 이후
30초마다 반복됩니다. 응답 코드가 200이면 모니터가 **정상**으로 표시됩니다.

`localhost`나 사설망 같은 내부 주소는 기본 설정에서 거부합니다. 확인하려면
[내부 주소 허용하기](./uptime-monitors#private-addresses)를 따르세요. 입력 항목과 포트로 확인하는 방법은
[업타임 모니터](./uptime-monitors)를 참고하세요.

## 3. 기능별 직접 연결 (선택)

앱의 API 요청·로그·메트릭은 OpenTelemetry로 Web에 직접 보내고, 서버의 CPU·메모리·디스크 사용률은 표준 OpenTelemetry
Collector가 수집해 Web으로 보냅니다([Linux 서버](./monitoring-setup#linux-server), [Windows 서버](./monitoring-setup#windows-server)). Docker를 쓰지 않아도 연결할 수 있고, 필요한 기능만 골라 연결하면 됩니다. **서버** 화면에서 서버를 열고 다음 탭에서 연결 버튼을 누르세요.

| 데이터 | 탭과 버튼 |
| --- | --- |
| 앱의 API 요청·트레이스, 로그, 메트릭 | **API 요청**·**로그**·**메트릭** 탭 › **앱 연결** |
| [서버 로그](./monitoring-setup#server-logs)(로그 파일, systemd, Windows 이벤트 로그) | **로그** 탭 › **앱 연결** › **로그 파일 · 시스템 로그** |
| 서버 자원 | **인프라** 탭 › **인프라 연결** |

서버의 **개요** 탭에 있는 같은 이름의 버튼을 눌러도 같은 대화 상자가 열립니다. 서비스로 실행하는 앱은 **앱 연결** 대화
상자에 나온 명령을 한 번 실행하면 연결되고, 데이터가 들어오는지도 같은 창에서 확인할 수 있습니다. 자세한 내용은
[OpenTelemetry로 직접 연결](./monitoring-setup#direct-otel)에 있습니다.

## 4. Docker Collector 설치 (선택) {#docker}

Linux Docker 호스트에 모니터링 번들(Docker Collector와 필요한 구성 요소)을 설치하면, 앱을 고치지 않고
컨테이너 상태·API 요청·로그·호스트 자원을 한 번에 수집합니다. Docker Collector는 서버 하나에 하나만 둘 수 있습니다. 수집한 데이터는 그 서버의 **컨테이너** 탭과 API 요청·로그·인프라 탭에
표시됩니다. 서버가 한 대라면 Web과 같은 서버에 설치해도 됩니다. Docker를 쓰지 않는 Linux·Windows 서버는
[직접 연결](./monitoring-setup#direct-otel)을 사용하세요.

모니터링할 서버에는 다음이 필요합니다.

- Linux, Docker Engine, Docker Compose 2.23.1 이상, `curl`, `sudo` 권한.
  Compose 버전은 `docker compose version`으로 확인하세요.
- API 요청을 자동으로 수집하려면 사용 가능한 메모리 400MB 이상. 부족하면 나머지 기능만 설치합니다.
  커널 조건은 [eBPF Observer 요구 사항](./ebpf-observer#notes)에 있습니다.
- [`EVERYUP_PUBLIC_URL`](#public-url)로 지정한 주소(지정하지 않았다면 대시보드 서버의 `3001` 포트)에 접속할 수
  있는 네트워크

### 설치 명령 만들기 (브라우저)

새 서버인지, 이미 추가한 서버인지에 따라 시작하는 곳이 다릅니다.

- **새 서버**: **서버** 화면에서 **서버 추가**를 누르면 목록 옆에 패널이 열립니다. 이름을 입력하고 **연결 방식**에서
  **Docker Collector 설치**를 선택한 뒤, 수집 범위를 선택하고 **서버 추가**를 누릅니다. 설치 명령은 같은 패널에 이어서 나오고, 새 서버는 연결될 때까지 옆 목록에 **대기**로 표시됩니다.
- **이미 있는 서버**: 그 서버의 **개요** 탭에서 **Docker Collector 설치**를 누릅니다. 설치 창에서 수집 범위를 선택합니다.

![서버 목록 옆에 열린 서버 추가 패널. 이름과 설명 입력란, 연결 방식(직접 연결 또는 Docker Collector 설치) 선택지가 있고, 왼쪽 목록은 장애와 확인 필요 서버를 그대로 보여 줍니다.](/images/guide/server-add-panel-light.webp){.only-light width=1016 height=620}
![서버 목록 옆에 열린 서버 추가 패널. 이름과 설명 입력란, 연결 방식(직접 연결 또는 Docker Collector 설치) 선택지가 있고, 왼쪽 목록은 장애와 확인 필요 서버를 그대로 보여 줍니다.](/images/guide/server-add-panel-dark.webp){.only-dark width=1016 height=620}

수집 범위는 다음 중 하나입니다.

| 수집 범위 | 수집·수신 기능 | 설치되는 구성 요소 |
|---|---|---|
| **전체** | 컨테이너 상태·API 요청·로그·인프라 수집, OTLP 메트릭 수신 | Docker Collector, [eBPF Observer](./ebpf-observer) |
| **기본** | 컨테이너 상태, 로그 | Docker Collector |
| **사용자 지정** | 선택한 기능만 (필요한 권한만 사용) | Docker Collector(API 요청을 고르면 eBPF Observer 포함) |

**사용자 지정**을 선택하거나 이미 OpenTelemetry Collector로 인프라를 연결한 서버라면
[수집 범위를 선택하기 전에 확인할 것](./monitoring-setup#collection-scope)을 먼저 확인하세요.

선택을 마치면 다음과 같은 설치 명령이 표시됩니다.

```bash
curl -fsSL 'https://<Web 주소>/api/v1/agents/install.sh' |
  sudo sh -s -- 'https://<Web 주소>' '<연결 코드>'
```

::: warning 연결 코드는 10분 동안 한 번만 쓸 수 있습니다
코드가 만료되었거나 이미 사용했다면 설치 화면에서 **새 코드 받기**를 눌러 다시 발급하세요.
API Key는 브라우저에 표시하지 않고, 설치할 때 대상 서버에 직접 전달합니다.
:::

### 모니터링 번들 설치 (모니터링할 서버)

화면에 표시된 명령을 복사해 **모니터링할 Linux Docker 서버에서** 실행합니다.

설치 스크립트는 Docker와 Compose 버전을 확인한 뒤 `/opt/everyup-agent`에 설정을 만들고, 선택한 수집
범위에 필요한 구성 요소만 시작합니다. 기존 설정이 있으면 `compose.yaml.bak.<날짜시각>`으로
백업한 뒤 덮어씁니다. 앱의 Compose 파일, 이미지, 포트, 컨테이너는 바꾸지 않습니다.
경로와 컨테이너 이름에 들어가는 `everyup-agent`는 Docker Collector의 내부 이름입니다.

설치가 끝나면 마지막에 다음과 같이 출력됩니다.

```text
EveryUp Docker collector installation complete.
Configuration: /opt/everyup-agent/compose.yaml
Check status: docker compose --env-file /opt/everyup-agent/.env \
  -f /opt/everyup-agent/compose.yaml ps
```

중간에 멈췄다면 마지막 오류 줄로 [문제 해결](./troubleshooting)에서 해당 항목을 찾으세요.

설치 스크립트 없이 직접 구성하려면
[`agent/docker-compose.yml`](https://github.com/ai-turn/everyup/blob/main/agent/docker-compose.yml)과
[Docker Collector 설정](../reference/collector)을 참고하세요.

### 연결 확인 (브라우저)

설치가 끝나면 **브라우저에서** **서버** 화면을 확인하세요. 연결 방식 필터를 **Docker Collector**로 두면
Docker Collector가 있는 서버만 보입니다. 약 30초 안에 그 서버의 상태가 **대기**(Docker Collector 설치 대기)에서
바뀌고, 서버 이름 아래에 컨테이너 개수가 나타납니다. 컨테이너 상태 수집을 선택했다면 서버의 **컨테이너** 탭에
컨테이너가 나타납니다.

![연결 방식을 Docker Collector로 필터링한 서버 목록. prod-server는 장애, db-primary-01과 worker-cluster는 확인 필요, edge-node는 정상이고, staging-api는 아직 Docker Collector가 연결되지 않아 대기입니다. 연결된 서버는 이름 아래에 컨테이너 수가, 오른쪽 열에 CPU·메모리 사용률이 보입니다.](/images/quickstart-docker-servers-light.webp){.only-light width=969 height=412}
![연결 방식을 Docker Collector로 필터링한 서버 목록. prod-server는 장애, db-primary-01과 worker-cluster는 확인 필요, edge-node는 정상이고, staging-api는 아직 Docker Collector가 연결되지 않아 대기입니다. 연결된 서버는 이름 아래에 컨테이너 수가, 오른쪽 열에 CPU·메모리 사용률이 보입니다.](/images/quickstart-docker-servers-dark.webp){.only-dark width=969 height=412}

<p class="screenshot-caption">컨테이너 개수가 보이면 연결된 것이고, <strong>대기</strong>면 아직 Docker Collector가 연결되지 않은 것입니다.</p>

시간이 지나도 계속 **설치 대기**로 표시된다면 [문제 해결](./troubleshooting#not-collecting)을 확인하세요.

연결되었어도 선택한 데이터가 모두 들어오는지는 따로 확인해야 합니다. 서버의 **개요** 탭에 있는 **Docker Collector 설정 가이드**에서
설정이 적용되었는지, **데이터 수신 확인**에 수신 기록이 있는지 확인하세요. 앱에 요청을 보내 로그·트레이스를 발생시키고, 앱 메트릭은
전송 설정을 적용한 뒤 수집 주기가 지났을 때 수신 기록을 확인하세요.

## 다음 단계

모니터링 대상을 연결했다면 Telegram, Slack, 이메일 같은 [알림 채널](./notifications)을 추가하세요. 서버의 데이터가 끊기거나 컨테이너에
장애가 생기면 규칙을 만들지 않아도 알림이 옵니다. 다른 조건으로도 알림을 받으려면 [알림 규칙](./notifications#rules)을 추가하세요.

그 밖의 가이드:

- [처음 연결하기 전에 정할 것](./before-connecting): 실제 서버를 연결하기 전에 정할 값과 이유
- [업타임 모니터](./uptime-monitors): 웹 주소·포트·Ping 체크와 하트비트, 일시정지와 체크 기록
- [모니터링 설정](./monitoring-setup): OpenTelemetry 직접 연결, 수집 상태 확인, Docker Collector에 기능 추가
- [헤더·바디 상세 수집](./otel-instrumentation): 요청이 실패한 이유까지 확인
- [API 요청 자동 수집](./ebpf-observer): Docker 호스트에서 API 응답 시간과 트레이스 수집
- [업그레이드·제거](./upgrade-uninstall): 새 버전 적용, 설치한 구성 요소 제거
