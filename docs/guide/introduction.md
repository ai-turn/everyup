# EveryUp 소개

EveryUp은 서비스 상태, 로그, API 요청, 서버 자원을 한곳에서 확인하는 셀프호스팅 모니터링 도구입니다.
장애가 난 대상과 수집이 지연된 대상을 먼저 확인하고, 반복 오류와 요청 추이로 원인을 찾을 수 있습니다.

대시보드 서버에서 **Web**을 실행한 뒤, 필요한 기능만 골라 모니터링 대상을 연결하세요. 앱의 로그·트레이스·메트릭은
표준 도구인 OpenTelemetry(OTel)로 수집해 OTLP 프로토콜로 Web에 보냅니다.

| 구성 | 역할 | 실행 위치 |
| --- | --- | --- |
| **Web** | 대시보드, 업타임 체크, OTLP 수신, 알림 규칙·채널, 이력 | 대시보드 서버 |
| **OpenTelemetry SDK** | 앱의 로그·트레이스·메트릭을 Web으로 직접 전송 | 각 앱 |
| **표준 OpenTelemetry Collector** | 서버 CPU·메모리·디스크·네트워크와 서버 로그를 Web으로 전송 | 모니터링할 각 서버 |
| **Docker Collector** (선택) | 앱을 고치지 않고 Docker 컨테이너의 상태와 로그, 호스트 메트릭을 수집 | 모니터링할 각 Docker 호스트 |

![EveryUp 개요 화면. 위쪽 타일 세 개에 진행 중 장애 2건, 90일 최저 업타임 99.94%(Storefront), 24시간 오류 로그 355건이 보입니다. 그 아래 차트는 응답이 없는 Checkout API의 응답 시간을 다른 모니터와 함께 그리고, 6분째 이어진 장애 구간을 붉게 표시합니다.](/images/home/slide-overview-light-1152.webp){.only-light width=1152 height=720}
![EveryUp 개요 화면. 위쪽 타일 세 개에 진행 중 장애 2건, 90일 최저 업타임 99.94%(Storefront), 24시간 오류 로그 355건이 보입니다. 그 아래 차트는 응답이 없는 Checkout API의 응답 시간을 다른 모니터와 함께 그리고, 6분째 이어진 장애 구간을 붉게 표시합니다.](/images/home/slide-overview-dark-1152.webp){.only-dark width=1152 height=720}

## 핵심 기능 {#features}

모니터링하는 호스트는 모두 **서버**로 추가합니다. 서버의 API 요청·DB·로그·메트릭·인프라 탭은 그 서버에 직접 설정한 대상과
Docker Collector가 수집한 데이터를 함께 보여줍니다. 업타임 탭은 직접 추가한 업타임 모니터만 보여주고, Docker Collector가 있는
서버에는 **컨테이너** 탭이 추가로 표시됩니다. 컨테이너 상태와 CPU·메모리 사용량은 컨테이너 탭과 각 컨테이너 페이지에서 확인하세요.
개요와 알림에서도 직접 연결한 대상과 Docker Collector로 수집하는 대상을 서버별로 함께 볼 수 있습니다.

| 기능 | 확인할 내용 | 필요한 설정 |
| --- | --- | --- |
| 개요 | 진행 중인 장애, 체크 응답 시간, 업타임 모니터, 살펴볼 서버, 최근 장애 | 모니터링 대상 연결 |
| 업타임 | 직접 등록한 업타임 모니터의 웹 주소·포트(SMB, 원격 데스크톱, SSH 등)·Ping 체크와 하트비트 | [업타임 모니터 추가](./uptime-monitors) |
| API 응답 시간·트레이스 | 요청 수·오류율·응답 시간 추이와 span | 앱의 [OpenTelemetry 직접 연결](./monitoring-setup#direct-otel), 앱을 고치지 않는 [자동 수집](./monitoring-setup#auto-collect)(Linux의 systemd 서비스) 또는 Docker Collector와 함께 설치되는 [eBPF Observer](./ebpf-observer) |
| API 상태 | access log에서 추출한 요청 메서드·경로·상태 코드 | Docker Collector가 있는 서버에서 앱이나 프록시의 access log 출력 |
| 헤더·바디 상세 수집 | 요청·응답 헤더와 바디 | [언어별 설정](./otel-instrumentation). 바디 자동 수집은 Node.js에서 따로 켭니다. |
| DB | 응답 시간과 시간을 많이 쓴 쿼리, 막힌 쿼리, 접속 수 | [DB 연결](./databases)(MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, MongoDB, Elasticsearch, Redis) |
| 로그 | 오류·경고 추이, 반복 메시지 묶기, 검색 | 앱의 OTLP 로그 전송, [서버 로그 연결](./monitoring-setup#server-logs)(로그 파일, systemd, Windows 이벤트 로그) 또는 Docker Collector의 stdout/stderr 수집 |
| 앱 메트릭 | 앱이 보낸 메트릭별 수치와 추이 | 앱이나 OpenTelemetry Collector의 OTLP 메트릭 전송 설정 |
| 인프라 | 호스트 CPU·메모리·디스크·네트워크 추이 | [OpenTelemetry Collector로 인프라 연결](./monitoring-setup#direct-otel) 또는 Docker Collector의 인프라 수집 |
| 컨테이너 상태 | 자동 발견한 컨테이너의 실행 상태와 응답 결과 | Docker Collector의 컨테이너 상태 수집 선택 |
| 알림 | 규칙·채널·발송 결과 | [알림 채널 추가](./notifications). 서버 데이터 수신 끊김과 컨테이너 장애 규칙은 처음부터 켜져 있습니다. |
| 버전 | 서버·컨테이너·앱에서 쓰는 프로그램의 버전 | [Docker Collector, 인프라 연결 또는 앱의 OpenTelemetry 연결](./versions#collected). 그 밖의 버전은 직접 입력합니다. |

API 요청 추이는 과거 데이터가 있으면 지난주와 비교할 수 있습니다. 컨테이너의 추이에는 배포·재시작
시점도 함께 표시됩니다. **응답 시간 p95**는 측정한 요청의 95%가 이 시간 안에 끝났다는 뜻입니다.
트레이스의 **span**은 요청 처리 과정의 한 작업을 기록한 데이터입니다.

화면 테마는 **환경 설정 › 내 계정**의 **테마**에서 선택합니다. 선택한 테마는 이 브라우저에만 저장됩니다. **시스템 설정**을 선택하면 운영체제에 맞춰 라이트와 다크가 바뀌고, 그 밖에 8가지 테마가 있습니다.

![환경 설정의 화면 테마 선택. 시스템 설정(선택됨), 라이트, 다크, Catppuccin Latte, Catppuccin Mocha, Dracula, Tokyo Night, Gruvbox Dark, Solarized Light까지 색 견본이 붙은 선택지가 9개 있습니다.](/images/guide/settings-theme-light.webp){.only-light width=671 height=144}
![환경 설정의 화면 테마 선택. 시스템 설정(선택됨), 라이트, 다크, Catppuccin Latte, Catppuccin Mocha, Dracula, Tokyo Night, Gruvbox Dark, Solarized Light까지 색 견본이 붙은 선택지가 9개 있습니다.](/images/guide/settings-theme-dark.webp){.only-dark width=671 height=144}

## 수집되는 데이터

### 직접 연결

| 데이터 | 소스 |
| --- | --- |
| HTTP·TCP·Ping 응답 결과와 응답 시간 | Web이 실행하는 업타임 모니터 체크 |
| 앱 로그·트레이스·메트릭 | 앱의 OpenTelemetry SDK → Web OTLP Endpoint |
| 호스트 CPU, 메모리, 디스크, 네트워크 | 표준 OpenTelemetry Collector |
| 로그 파일, systemd, Windows 이벤트 로그 | 표준 OpenTelemetry Collector |

직접 연결할 때는 대상 서버에 EveryUp 구성 요소를 설치하지 않아도 됩니다. 업타임 모니터는 Web이 대상에 접속해
확인하므로, 대시보드 서버에서 대상 주소에 접속할 수 있어야 합니다.

### 선택: Docker Collector

Docker Collector는 모니터링할 Linux Docker 호스트에 필요한 구성 요소와 함께 **모니터링 번들**로 설치하며, 데이터를 컨테이너 단위로 수집합니다. 서버 하나에 하나만 설치할 수 있고, 같은 호스트의 메트릭은 Docker Collector와 OpenTelemetry Collector 중
한 곳에서만 수집합니다([인프라를 수집할 Collector](./monitoring-setup#host-metrics-source)). 수집 범위가 **기본**이면 컨테이너 상태와 로그를
수집하고, **전체**면 호스트 자원·API 요청 수집과 OTLP 메트릭 수신도 켭니다.

<Topology />

#### 수집 항목 {#docker-collector}

아래는 수집 범위가 **전체**일 때 앱을 수정하지 않고 수집하는 데이터입니다. 설치 스크립트는 선택한 수집
범위에 필요한 경우에만 Docker 소켓과 `/hostfs`를 마운트합니다. Docker Collector는 두 곳에서 데이터를 읽기만 합니다.
다만 Docker 소켓에 접근하는 권한은 서버 관리자 권한과 같습니다. 접근을 제한하려면
[Docker socket proxy](https://github.com/ai-turn/everyup/blob/main/agent/docs/docker-socket-proxy.md)를 사용하세요.

| 데이터 | 소스 |
| --- | --- |
| 컨테이너 실행 여부, 이름, 이미지, 상태 | Docker 소켓 |
| 컨테이너별 CPU·메모리 사용량과 한도 | Docker 소켓 |
| 상태 변화·Docker Collector 이벤트 | Docker Collector가 남긴 이벤트 기록 |
| stdout/stderr 로그 | `docker logs` |
| API 요청 메서드, 경로, 상태 코드 (응답 시간은 추출하지 않음) | access log 파싱 |
| 호스트 CPU, 메모리, 디스크, 네트워크 | `/hostfs` 마운트 |
| [프로그램 버전](./versions): 운영체제, 커널, 호스트와 이미지에 설치된 패키지 | `/hostfs` 마운트, Docker 소켓 |

API 상태 코드는 앱이나 프록시가 access log를 stdout/stderr로 남길 때 표시됩니다.
access log가 없어도 컨테이너 상태, 일반 로그, 호스트 메트릭은 계속 수집됩니다.

#### API 요청 자동 수집 (eBPF Observer)

`everyup-ebpf` 컨테이너가 OpenTelemetry eBPF Instrumentation(OBI)으로 컨테이너의 프로세스를 관찰해, API 요청의
메서드, 경로, 상태 코드와 실제 응답 시간을 트레이스로 남깁니다. Go를 포함한 여러 언어와 HTTPS 서비스를 지원합니다.
지원하는 호스트·런타임과 앱 간 트레이스 연결 조건은 [eBPF 가이드](./ebpf-observer)에서 확인하세요.

### 선택: 앱에 OpenTelemetry 연결

| 데이터 | 소스 |
| --- | --- |
| 요청/응답 헤더 | `http.*.header.*` span attribute |
| 요청/응답 바디 | `*_body_masked` span event |
| 앱 메트릭(JVM 메모리, GC, 커스텀 카운터 등) | 앱 OTel → Web OTLP Endpoint 또는 Docker Collector `:4318` |

메트릭 수신을 켜는 것만으로 앱 메트릭이 생성되지는 않습니다.
Java·Node.js의 헤더 수집은 화면의 **상세 수집 설정**으로 켤 수 있고, 바디 자동 수집은 Node.js에서만 따로 켤 수 있습니다.
Java 바디 수집에는 코드 추가가 필요합니다.

## 다음 단계

[빠른 시작](./quickstart)에서 Web을 실행하고 첫 업타임 모니터를 추가하세요. Docker Collector 설치도 같은
문서에서 이어서 안내합니다.
