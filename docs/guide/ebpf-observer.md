# 자동 eBPF Observer

Docker Collector 설치에서 API 수집을 선택하면 번들 Compose가 `everyup-ebpf`를 실행해 API 요청의 실제
응답 시간과 트레이스를 수집합니다. 앱 코드, Dockerfile, 앱 컨테이너는 바꾸지 않습니다.

- **Linux 호스트**: 컨테이너마다 응답 시간과 트레이스가 자동으로 연결됩니다.
- **Docker Desktop**: PID 변환 제약 때문에 서비스에 자동으로 연결되지 않을 수 있습니다. 이때는
  [앱 측 OpenTelemetry 연동](./otel-instrumentation)을 쓰세요.

## 요구 사항과 제약 {#notes}

- amd64·arm64 서버, Linux 커널 5.8 이상(RHEL 계열은 9 이상)과 BTF(`/sys/kernel/btf/vmlinux`)가 필요합니다.
  커널이나 BTF 조건이 맞지 않는 서버에서는 설치 명령이 `everyup-ebpf`를 빼고 나머지만 설치하고, 마지막에 이유를 알려 줍니다.
  이런 서버에서는 [상세 수집](./otel-instrumentation)을 설정하거나
  [앱에 OpenTelemetry를 직접 연결](./monitoring-setup#direct-otel)하면 API 요청을 볼 수 있습니다. 커널을 올린 뒤에는 설치 명령을 다시 실행하세요.
- 커널 5.10(Debian 11)에서는 Go 앱의 API 요청이 자동으로 수집되지 않습니다. Go 앱에
  [OpenTelemetry를 직접 연결](./monitoring-setup#direct-otel)하거나 Debian 12 이상으로 올리세요. 다른 언어의 앱은 자동으로 수집됩니다.
- Go 1.26 이상에서 심볼을 빼고(`-ldflags="-s"`) 빌드한 Go 앱은 Observer가 함수 위치를 잘못 계산해 앱이 비정상 종료될 수 있습니다.
  `-s`를 빼고 다시 빌드하세요. 디버그 정보만 빼는 `-w`는 그대로 써도 됩니다.
- Docker Desktop VM에서 커널 조건을 만족해도 앞서 설명한 PID 연결 제약이 있습니다.
- 현재 eBPF 배포 방식은 `privileged`와 `pid: host` 권한이 필요합니다. 높은 권한의 Observer는
  일반 Docker Collector와 분리되어 있습니다. 호스트에서 허용할 수 없다면 제거하세요. 나머지
  기능은 그대로 동작합니다.
- 기본 설정의 Observer는 헤더와 바디를 캡처하지 않습니다. 헤더와 바디가 필요하면
  [앱 측 OpenTelemetry](./otel-instrumentation)를 사용하세요.
- 새로 시작하거나 재시작한 서비스는 Collector가 PID 정보를 갱신할 때까지(Collector 체크 주기 1회)
  처음 몇 초의 span이 빠질 수 있습니다.
- Observer 이미지는 Compose 파일에 검증된 릴리스로 고정되어 있습니다. 대상 커널과 PID 연결 동작을
  검증한 뒤에만 올리세요.

## 동작 방식

Docker Collector의 access log 파서는 method, path, status만 읽고 응답 시간은 추출하지 않습니다. 그래서
eBPF가 호스트 프로세스를 관찰해 트레이스를 만들고, Docker Collector가 각 span을 해당 Docker 서비스에
연결합니다. Docker/OCI 컨테이너에서 실행 중인 프로세스를 자동으로 찾으므로 앱 포트를 따로 설정하지 않아도 됩니다.

번들 Compose는 [OpenTelemetry eBPF Instrumentation(OBI)](https://opentelemetry.io/docs/zero-code/obi/)을
쓰는 `everyup-ebpf` 서비스를 시작합니다. Go와 HTTPS를 포함한 지원 런타임에서 실제 SERVER
span(method, path, status, **응답 시간**)을 수집합니다. span은 요청 처리 과정의 한 작업을 기록한 데이터입니다.

OBI는 `everyup.source=ebpf` 태그를 붙여 span을 Docker Collector의 OTLP 게이트웨이로 보냅니다.
Collector는 계측된 프로세스의 PID를 Docker로 확인해 span을 서비스에 연결하고 이름을 바꿉니다.
호스트 프로세스, Observer 자신, 오래된 PID처럼 매칭되지 않는 span은 버려서, 존재하지 않는 서비스가
목록에 생기지 않게 합니다. 실제 span이 들어오는 서비스는 access log로 만든 합성 span을 더 이상
받지 않으므로 중복 집계되지 않습니다.

## 서비스 간 트레이스 연결 {#correlation}

API 요청의 span을 수집하는 것과 여러 서비스의 호출을 하나의 분산 트레이스로 연결하는 것은 별개입니다.
설치기가 만드는 번들은 고급 서비스 간 연결 옵션을 기본으로 끕니다.
상태는 Docker Collector가 있는 서버의 **개요** 탭, **Docker Collector 설정 가이드**의 **API 요청 자동 수집**
단계에서 확인하세요. 서비스 간 연결은 그 안에 **앱 간 트레이스 연결**로 나옵니다. 설정을 마쳐 가이드가 접혀 있으면
**설정 단계 보기**를 누르세요.

Docker Collector는 서비스 간 연결을 진단할 때 옵션이 켜져 있는지, Linux 5.17 이상인지, 커널 Lockdown 상태가
어떤지를 추가로 확인합니다. 진단을 통과해도 런타임에 따라 호출이 연결되지 않을 수 있습니다.
