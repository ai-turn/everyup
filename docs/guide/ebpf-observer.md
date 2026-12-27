# API 요청 자동 수집 (eBPF Observer)

Docker Collector를 설치할 때 **API 요청**을 선택하면 `everyup-ebpf` 컨테이너가 함께 설치되어 API 요청의 실제
응답 시간과 트레이스를 수집합니다. 앱 코드, Dockerfile, 앱 컨테이너는 바꾸지 않습니다.

- **Linux 호스트**: 컨테이너마다 응답 시간과 트레이스가 자동으로 연결됩니다.
- **Docker Desktop**: 응답 시간과 트레이스가 컨테이너에 자동으로 연결되지 않을 수 있습니다. 이때는
  [앱에 OpenTelemetry를 연결](./otel-instrumentation)하세요.

## 요구 사항과 제약 {#notes}

- amd64·arm64 서버, Linux 커널 5.8 이상(RHEL 계열은 RHEL 8 이상)과 BTF(`/sys/kernel/btf/vmlinux`)가 필요합니다.
- 설치할 때 사용 가능한 메모리가 600MB 이상 있어야 합니다. `free -m`의 `available` 값으로 확인하세요. 이미 설치한 서버에서 설치 명령을 다시 실행할 때는 확인하지 않습니다.
- 이 조건이 맞지 않는 서버에서는 설치 명령이 `everyup-ebpf`를 제외한 나머지만 설치하고, 마지막에 이유를 표시합니다.
  이런 서버에서는 [상세 수집](./otel-instrumentation)을 설정하거나
  [앱에 OpenTelemetry를 직접 연결](./monitoring-setup#direct-otel)하면 API 요청을 볼 수 있습니다. 커널을 업그레이드하거나 메모리를 확보한 뒤에는 설치 명령을 다시 실행하세요.
- eBPF Observer에는 `privileged`와 `pid: host` 권한이 필요합니다. 권한이 높은 Observer는
  Docker Collector와 별도의 컨테이너로 실행됩니다. 호스트에서 허용할 수 없다면 제거하세요. 나머지
  기능은 그대로 동작합니다.
- Observer는 컨테이너의 프로그램에만 붙습니다. 어느 프로그램이 컨테이너에서 실행 중인지 알아내기 위해 Docker 소켓을 읽습니다.
  서버에서 직접 실행하는 앱의 API 요청을 보려면 [앱에 OpenTelemetry를 직접 연결](./monitoring-setup#direct-otel)하세요.
- 기본 설정의 Observer는 쿼리 문자열, 헤더, 바디를 수집하지 않습니다. 헤더와 바디가 필요하면
  [앱에 OpenTelemetry를 연결](./otel-instrumentation)하세요.
- 새로 시작하거나 재시작한 컨테이너는 Observer가 찾아내기 전까지 처음 몇 초의 요청이 빠질 수 있습니다.
- HTTPS를 직접 받는 Python 앱은 요청이 빠질 수 있습니다. 앱 앞에 있는 nginx 같은 프록시에서 HTTPS를 처리하거나
  [앱에 OpenTelemetry를 직접 연결](./monitoring-setup#direct-otel)하세요.
- 시작 스크립트에서 데이터베이스를 기다리는 등 준비를 마친 뒤 `exec`으로 실행하는 앱은 HTTPS 요청이 빠질 수 있습니다.
  HTTP 요청은 수집됩니다. 앱이 완전히 시작된 뒤 `docker restart everyup-ebpf`로 Observer를 다시 시작하면 HTTPS 요청도 수집됩니다.
  서버를 재부팅하거나 앱을 다시 시작하면 같은 문제가 다시 생길 수 있습니다.
- HTTP 라이브러리가 들어 있는 Go 프로그램이 준비를 마친 뒤 `exec`으로 실행하는 앱은 요청이 모두 빠질 수 있습니다.
  이때도 앱이 완전히 시작된 뒤 Observer를 다시 시작하면 수집됩니다.
- Observer 이미지는 Compose 파일에 검증된 릴리스로 고정되어 있습니다. 다른 버전으로 업그레이드하려면 먼저 대상 커널에서
  응답 시간과 트레이스가 컨테이너에 연결되는지 확인하세요.

## 동작 방식

Docker Collector의 access log 파서는 메서드, 경로, 상태 코드만 읽고 응답 시간은 추출하지 않습니다. 그래서
eBPF가 컨테이너에서 실행 중인 프로세스를 관찰해 트레이스를 만들고, Docker Collector가 각 span을 해당 컨테이너에
연결합니다. Docker 컨테이너에서 실행 중인 프로세스를 자동으로 찾으므로 앱 포트를 따로 설정하지 않아도 됩니다.

`everyup-ebpf` 컨테이너는 [OpenTelemetry eBPF Instrumentation(OBI)](https://opentelemetry.io/docs/zero-code/obi/)을
사용합니다. Go와 HTTPS를 포함해 지원하는 런타임에서 실제 SERVER
span(메서드, 경로, 상태 코드, **응답 시간**)을 수집합니다. span은 요청 처리 과정의 한 작업을 기록한 데이터입니다.

OBI는 `everyup.source=ebpf` 태그를 붙여 span을 Docker Collector의 OTLP 게이트웨이로 보냅니다.
Docker Collector는 span에 들어 있는 컨테이너 ID로 컨테이너를 찾아 span을 연결하고, span의 서비스 이름을 그
[컨테이너의 이름](../reference/collector#container-names)으로 바꿉니다.
컨테이너를 찾을 수 없는 span은 Web으로 보내지 않습니다. 그래서 실제로 없는
컨테이너가 목록에 나타나지 않습니다. 실제 span이 들어오는 컨테이너는 access log에서 요청을 따로 추출하지
않으므로 중복으로 집계되지 않습니다.

## 앱 간 트레이스 연결 {#correlation}

API 요청의 span을 수집하는 것과 여러 앱의 호출을 하나의 분산 트레이스로 연결하는 것은 별개입니다.
앱 간 트레이스 연결 옵션은 기본으로 꺼져 있습니다.
상태는 Docker Collector가 있는 서버의 **개요** 탭, **Docker Collector 설정 가이드**의 **API 요청 자동 수집**
단계에서 확인하세요. 설정을 마쳐 가이드가 접혀 있으면
**설정 단계 보기**를 누르세요.

Docker Collector는 앱 간 트레이스 연결을 확인할 때 옵션이 켜져 있는지, Linux 5.17 이상인지, 커널 Lockdown 상태가
어떤지를 추가로 확인합니다. 이 조건을 모두 충족해도 런타임에 따라 호출이 연결되지 않을 수 있습니다.
