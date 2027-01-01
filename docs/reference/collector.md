---
outline: [2, 3]
pageClass: reference-page
---

# Docker Collector 설정

EveryUp Docker Collector는 모니터링할 Docker 호스트에서 실행합니다.
선택한 수집 범위에 따라 컨테이너 상태, stdout/stderr 로그, 호스트 메트릭을 수집해 Web으로 보냅니다.
앱이나 프록시가 access log를 stdout/stderr로 남기면 요청 메서드·경로·상태 코드도 추출합니다.

알림 규칙, 알림 채널, 대시보드 동작은 Web에서 설정합니다. Docker Collector는 데이터를
수집하고 전달하기만 합니다. 바이너리, 환경 변수, 저장 경로, 호환 API에는 내부 이름인
`agent`가 그대로 남아 있습니다.

설치는 [빠른 시작](../guide/quickstart#docker)에, 포트와 토큰은 [네트워킹](#networking)에, 설정 값은
[Compose 환경 변수](#compose-env)에 있습니다.

## 로그와 API 요청

### 로그 {#logs}

Docker Collector는 Docker stdout/stderr를 읽어 Web에 로그로 저장합니다. Collector가 볼 수
있는 로그는 다음 명령으로 확인할 수 있습니다.

```bash
docker logs <container-name> --tail 100
```

실행 중인 컨테이너가 쓴 로그는 몇 초 안에 Web으로 보냅니다. 컨테이너를 다시 만들거나 삭제해도 마지막 줄까지 보냅니다.
Collector를 시작하기 전에 만든 컨테이너는 처음 읽을 때 `EVERYUP_DOCKER_LOGS_TAIL_LINES`(기본 100)만큼만 과거 로그를
가져옵니다. Collector가 실행되는 동안 만든 컨테이너는 첫 줄부터 읽습니다. 한 번 읽은 뒤에는 마지막으로 읽은 위치부터 제한 없이 모두 읽습니다. 읽은 위치는 replica마다 따로
저장됩니다. 수집한 로그는 Web의 요청 크기 제한을 넘지 않게 나눠 보냅니다. 로그 한 건의 본문은 앞쪽 약 8 KiB만
보관하며, 글자 중간에서 자르지 않습니다. 재시작과 보존 동작은
[local state](https://github.com/ai-turn/everyup/blob/main/agent/docs/local-state.md)를
참고하세요.

로그를 컨테이너 안의 파일에만 쓰면 `docker logs`에 나오지 않고 Docker Collector도 수집하지 못합니다. 앱이나 리버스 프록시가 로그를 stdout으로 쓰도록 설정하세요.

### API 요청

API 상태 코드는 같은 로그에서 추출합니다. Nginx, Apache, 구조화 JSON 형식의 access
log 줄에서 요청 정보를 추출하고, Web은 이를 **API 요청** 탭에 표시합니다.
현재 파서는 메서드·경로·상태 코드만 추출하므로, 로그에 응답 시간이 있어도 이 수집 경로에서는
API 응답 시간으로 반영하지 않습니다. access log가 없으면 이 경로의 API 요청은 표시되지 않지만,
일반 로그와 설정한 메트릭 수집은 계속됩니다. eBPF나 앱의 OpenTelemetry로 실제 span을 게이트웨이에 보내는 컨테이너는 중복 집계를 막기 위해 access log에서 요청을 추출하지 않습니다.

앱 코드 변경 없이 실제 응답 시간을 보려면 모니터링 번들에 포함된
[API 요청 자동 수집](../guide/ebpf-observer) 기능을 사용하세요. 요청/응답 **헤더·바디**가
필요하면 앱에 OpenTelemetry를 설정해 데이터를 Docker Collector의 OTLP 게이트웨이
(`http://everyup-agent:4318`)로 보내세요. 자세한 내용은
[헤더·바디 상세 수집](../guide/otel-instrumentation)에 있습니다.

## 컨테이너 CPU와 메모리 {#container-usage}

Docker Collector는 실행 중인 컨테이너의 CPU와 메모리 사용량을 30초마다 Web으로 보냅니다.

- 서버의 **컨테이너** 탭에는 컨테이너마다 지금 값과 최근 6시간의 추이가 나옵니다. **CPU**나 **메모리** 열 이름을 누르면 많이 쓰는 순서로 정렬됩니다.
- 컨테이너 페이지의 **개요** 탭에는 지금 값이, **인프라** 탭에는 고른 기간의 차트가 한도, 재시작 시각과 함께 나옵니다.

CPU는 서버의 모든 코어를 100%로 본 비율입니다. 메모리 사용량이 한도의 90% 이상이면 노란색으로 표시됩니다.

메트릭 알림 규칙에는 아래 이름을 쓸 수 있습니다.

| 메트릭 | 값 |
| --- | --- |
| `container.cpu.usage` | 30초 동안 평균으로 사용한 CPU 코어 수 |
| `container.memory.usage` | 메모리 사용량(바이트). `docker stats`처럼 파일 캐시(`inactive_file`)를 뺀 값입니다. |
| `container.cpu.throttled` | CPU 한도에 걸려 실행이 멈춘 구간의 비율(%). CPU 한도를 정한 컨테이너만 보냅니다. |

Compose 서비스 하나에 컨테이너가 여러 개면 CPU와 메모리는 합계를, CPU 제한 비율은 가장 높은 값을 보냅니다.
컨테이너를 다시 시작하거나 새로 만들면 CPU 사용량은 측정을 두 번 한 뒤부터 나옵니다.

## 네트워킹 {#networking}

Docker Collector는 마운트된 Docker 소켓으로 컨테이너를 발견합니다. 앱과 같은 Compose
파일에서 실행해도 되고, 같은 Docker 호스트의 별도 Compose 프로젝트에서 실행해도 됩니다.
빠른 시작 설치 스크립트는 앱과 별도의 Compose 프로젝트에 Collector를 설치합니다.

컨테이너 자동 발견이 켜져 있으면 OTLP 게이트웨이는 Docker Collector가 발견한 컨테이너 중 실행 중인 컨테이너가 보낸
데이터만 받습니다. SDK가 다른 `service.name`을 보내더라도 각 앱 데이터에는 데이터를 보낸 컨테이너의
이름을 붙입니다. eBPF 표시가 붙은 트레이스는 `everyup-ebpf` 컨테이너만 보낼 수 있습니다.

데이터는 압축하지 않거나 gzip으로 압축해 보냅니다. 요청 하나는 압축을 푼 크기로 4MiB까지 받습니다.

수집 범위에서 컨테이너 상태를 선택하지 않았다면(예: 메트릭만 선택) 모든 OTLP 요청에 앱별 bearer 토큰이
필요합니다. Docker 호스트에서 앱마다 토큰을 발급하세요. 마지막 인자에는 그 앱의 서비스 이름(예:
`checkout`)을 넣습니다.

```bash
sudo docker compose \
  --env-file /opt/everyup-agent/.env \
  -f /opt/everyup-agent/compose.yaml \
  exec -T everyup-agent everyup-agent gateway-token <서비스 이름>
```

해당 앱의 OTLP exporter가 `http://everyup-agent:4318`로
`Authorization: Bearer <토큰>`을 보내도록 설정합니다. OTLP/HTTP를 쓰는
OpenTelemetry SDK라면 다음과 같이 지정합니다.

```text
OTEL_EXPORTER_OTLP_ENDPOINT=http://everyup-agent:4318
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20<토큰>
```

게이트웨이는 데이터에 담긴 이름과 상관없이 토큰에 들어 있는 이름을 `service.name`으로 씁니다. 토큰은
해당 앱의 자격 증명과 함께 보관하고, 앱마다 다른 토큰을 발급하세요. Docker Collector의 API Key를
재발급하면 이미 발급한 앱 토큰은 모두 쓸 수 없게 됩니다.

## 컨테이너 이름 {#container-names}

Compose로 실행한 컨테이너의 이름은 `프로젝트/서비스`입니다. `shop` 프로젝트의 `api` 서비스는 `shop/api`로 표시되므로,
한 서버에서 여러 프로젝트가 같은 서비스 이름을 써도 로그·API 요청·메트릭이 섞이지 않습니다. 알림과 로그의
`service.name`에도 같은 이름을 씁니다. Compose를 쓰지 않는 컨테이너는 Docker의 컨테이너 이름을 그대로 씁니다.

## Compose 환경 변수 {#compose-env}

**필수**로 표시한 세 개만 지정하면 되고, 나머지는 기본값으로 동작합니다.

### Web 연결 (connected mode)

- **`EVERYUP_WEB_SYNC_ENABLED`** · **필수**, 기본값 `false`\
  Web 등록과 동기화를 켭니다.
- **`EVERYUP_WEB_BASE_URL`** · **필수**\
  Docker 호스트에서 접근 가능한 EveryUp Web 주소
- **`EVERYUP_AGENT_API_KEY`** · **필수**\
  Docker Collector의 API Key. Web에서 그 서버를 열고 서버 페이지 상단의 **Docker Collector 관리**(⋮) 메뉴에서 **API Key 보기**를 누르면 확인하거나 재발급할 수 있습니다 (이전 이름: `EVERYUP_WEB_ENROLLMENT_TOKEN`).
- **`EVERYUP_WEB_AGENT_ID`**\
  Web에 등록된 Docker Collector의 ID. 등록할 때 자동으로 설정됩니다.
- **`EVERYUP_WEB_SYNC_INTERVAL_SECONDS`** · 기본값 `30`\
  컨테이너·이벤트·호스트 메트릭을 Web에 동기화하는 주기(초). 120 이하로 두세요. 더 길면 CPU·메모리·디스크 알림 규칙의
  [지속 시간](../guide/notifications#resource-duration)이 쌓이지 않아 알림이 오지 않고, 서버가 **확인 필요**로 보입니다.
- **`EVERYUP_WEB_OTLP_ENDPOINT`**\
  생성하는 OpenTelemetry Collector 설정에 넣을 Web의 OTLP 주소(예: `https://everyup.example.com/api/v1/otlp`). `EVERYUP_OTEL_CONFIG_ENABLED`를 켤 때 지정합니다.

### 일반

- **`EVERYUP_AGENT_NAME`** · 기본값 `everyup-agent`\
  Docker Collector 이름. 설치 스크립트는 Web에 등록된 이름을 넣습니다.
- **`EVERYUP_SERVICE_NAME`** · 기본값 `local-service`\
  `EVERYUP_HEALTH_URL`로 확인하는 대상과 Collector 자체 이벤트에 붙는 서비스 이름
- **`EVERYUP_DATA_DIR`** · 기본값 `/data`\
  Collector 상태(`agent-state.json`, `audit.jsonl`) 저장 위치
- **`EVERYUP_CHECK_INTERVAL_SECONDS`** · 기본값 `30`\
  컨테이너 상태를 확인하는 주기(초)
- **`EVERYUP_HTTP_TIMEOUT_SECONDS`** · 기본값 `5`\
  HTTP 요청 타임아웃(초)
- **`EVERYUP_ALERT_COOLDOWN_SECONDS`** · 기본값 `300`\
  같은 대상의 실패를 `audit.jsonl`에 다시 기록하기까지의 최소 간격(초). Web 알림의 반복 간격과는 관계없습니다.
- **`EVERYUP_HEALTH_URL`**\
  응답을 확인할 대상 하나의 절대 URL. 보통은 컨테이너 자동 발견을 쓰므로 지정하지 않아도 됩니다.

### 컨테이너 자동 발견과 로그

- **`EVERYUP_DOCKER_DISCOVERY_ENABLED`** · 기본값 `true`\
  Docker 컨테이너 자동 발견
- **`EVERYUP_DOCKER_SOCKET_PATH`** · 기본값 `/var/run/docker.sock`\
  컨테이너 안의 Docker 소켓 경로
- **`EVERYUP_DOCKER_LOGS_ENABLED`** · 기본값 `true`\
  컨테이너 stdout/stderr 로그를 Web으로 전달
- **`EVERYUP_DOCKER_LOGS_TAIL_LINES`** · 기본값 `100`\
  Collector를 시작하기 전에 만든 컨테이너를 처음 수집할 때 읽는 과거 로그 줄 수. 이후에는 읽지 않은 로그를 모두 읽습니다.
- **`EVERYUP_EXCLUDE`**\
  자동 발견에서 제외할 이름(쉼표로 구분). [컨테이너 이름](#container-names)에 이 값이 들어 있으면 제외합니다. 이름에는 Compose 프로젝트 이름도 포함되므로 `shop`을 입력하면 `shop` 프로젝트의 컨테이너가 모두 제외됩니다.
- **`EVERYUP_EBPF_CONTEXT_PROPAGATION_ENABLED`** · 기본값 `false`\
  [앱 간 트레이스 연결](../guide/ebpf-observer#correlation) 옵션이 켜져 있다고 설정 가이드에 표시합니다. 이 값만으로 기능이 켜지지는 않으므로, eBPF Observer의 `OTEL_EBPF_BPF_CONTEXT_PROPAGATION`도 함께 설정하세요.

### 호스트 메트릭 (CPU·메모리·디스크·네트워크)

- **`EVERYUP_HOST_METRICS_ENABLED`** · 기본값 `true`\
  `/hostfs` 마운트에서 호스트 CPU·메모리·디스크·네트워크 수집
- **`EVERYUP_HOST_METRICS_ROOT`** · 기본값 `/hostfs`\
  호스트 파일시스템 마운트 위치. CPU와 메모리는 이 아래의 `/proc`, 네트워크는 `/sys/class/net`에서 읽습니다.
  본딩, 브리지, VLAN을 지나는 트래픽은 한 번만 계산하고, 네트워크를 읽을 수 없으면 0이 아니라 빈 값으로 기록합니다.
- **`EVERYUP_HOST_DISK_PATH`**\
  디스크 하나만 잴 때 그 경로(예: `/hostfs/data`). 비워 두면 [서버의 디스크를 모두](#host-disks) 잽니다.
- **`EVERYUP_HOST_CPU_PERCENT`** · 기본값 `0`\
  호스트 CPU 사용률(%)이 이 값 이상이면 Collector가 `audit.jsonl`에 기록합니다. 알림은 보내지 않습니다. `0`이면 끕니다(수집에는 영향 없음).
- **`EVERYUP_HOST_MEMORY_PERCENT`** · 기본값 `0`\
  호스트 메모리 사용률(%)이 이 값 이상이면 기록합니다. `0`이면 끕니다.
- **`EVERYUP_HOST_DISK_PERCENT`** · 기본값 `0`\
  가장 많이 찬 디스크의 사용률(%)이 이 값 이상이면 기록합니다. `0`이면 끕니다.

호스트 자원 알림은 Web의 [인프라 알림 규칙](/guide/notifications#rules)으로 받습니다.

#### 측정하는 디스크 {#host-disks}

`/`와 `/data`처럼 서버에 마운트된 디스크를 모두 잽니다. **인프라** 탭에는 가장 많이 찬 디스크가 나오고, **디스크가 곧 가득 참** 알림은
디스크마다 따로 판정합니다.

- 네트워크 디스크(NFS, CIFS), 메모리 파일시스템(tmpfs), 읽기 전용 이미지(squashfs 등), 컨테이너의 파일시스템은 재지 않습니다.
  같은 디스크를 여러 곳에 마운트했으면 한 번만 잽니다.
- 나중에 붙인 디스크도 자동으로 잽니다. systemd를 쓰지 않는 서버에서 새 디스크가 나오지 않으면 `docker restart everyup-agent`로 다시
  시작하세요.
- 다른 사용자가 들어갈 수 없는 폴더 안에 마운트한 디스크는 재지 못합니다. Docker Collector는 root로 실행되지 않기 때문입니다.

### 프로그램 버전 {#versions}

환경 변수 없이 20분마다 호스트와 컨테이너 이미지의 프로그램 버전을 Web으로 보냅니다. 호스트의 운영체제와 패키지는 `/hostfs`에서,
이미지의 프로그램은 Docker API에서 읽습니다. 무엇을 수집하는지는 [버전](../guide/versions#collected)을 참고하세요.

### OpenTelemetry Collector와 텔레메트리 게이트웨이

- **`EVERYUP_OTEL_CONFIG_ENABLED`** · 기본값 `false`\
  시작할 때 OpenTelemetry Collector 설정 생성
- **`EVERYUP_OTEL_CONFIG_PATH`** · 기본값 `/etc/everyup/generated/otel-config.yaml`\
  생성한 OTel 설정 파일 위치
- **`EVERYUP_OTEL_CONF_DIR`** · 기본값 `/etc/everyup/conf.d`\
  사용자 OpenTelemetry 설정을 위해 남겨 둔 디렉터리. 현재는 여기에 넣은 설정이 적용되지 않습니다.
- **`EVERYUP_OTEL_FILELOG_PATHS`**\
  OTel filelog receiver가 읽을 파일 경로(쉼표로 구분)
- **`EVERYUP_TELEMETRY_GATEWAY_ENABLED`** · 기본값 `true`\
  텔레메트리를 Web으로 전달하는 OTLP 게이트웨이 실행
- **`EVERYUP_TELEMETRY_GATEWAY_LISTEN_ADDR`** · 기본값 `:4318`\
  OTLP 게이트웨이 listen 주소

### 하트비트

- **`EVERYUP_HEARTBEAT_URL`**\
  주기적으로 신호를 보낼 외부 하트비트(dead-man's switch) URL
- **`EVERYUP_HEARTBEAT_TOKEN`**\
  하트비트 신호에 함께 보내는 토큰
- **`EVERYUP_HEARTBEAT_INTERVAL_SECONDS`** · 기본값 `60`\
  하트비트 신호를 보내는 주기(초)
