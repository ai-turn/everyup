# 업그레이드·제거

Web은 `latest` 태그 이미지를 사용합니다. `latest`는 가장 최근 정식 릴리스를
가리키며, 특정 버전에 고정하려면 `aiturn/everyup:1.2.0`처럼 버전 태그를 씁니다. 업그레이드는 새 이미지를 받아
컨테이너를 다시 만드는 것이고, 수집한 데이터와 설정은 그대로 유지됩니다.

모니터링 번들(Docker Collector와 eBPF Observer)은 설치 명령을 만든 Web과 맞는 버전에 고정됩니다. `docker compose pull`로는
바뀌지 않으므로, Web을 업그레이드한 뒤 [그 Web에서 설치 명령을 다시 만들어](#upgrade-bundle) 실행해야 합니다.

## Web 업그레이드 {#upgrade-web}

데이터는 `everyup-data` 볼륨에 있으므로 컨테이너를 다시 만들어도 남아 있습니다. 중요한 운영
환경이라면 업그레이드 전에 [백업](./backup-restore)을 만들어 두세요.

::: warning 업그레이드할 수 있는 버전
`v0.9.0-legacy-ui` 이후 버전에서는 바로 업그레이드할 수 있습니다. 그보다 오래된 빌드에서 그룹을 쓰던
데이터베이스라면 먼저 `aiturn/everyup:1.0.0`으로 한 번 시작해 그룹을 변환한 뒤 최신 버전으로 올리세요. 이 단계를
건너뛰면 Web이 시작하지 않고 로그에 `this database still has groups`가 남습니다.

v1.1.0부터는 남아 있던 그룹 데이터를 데이터베이스에서 지웁니다. v1.1.0 이상으로 올린 뒤에는 v1.0.0 이하로
되돌릴 수 없으며, 되돌리려면 업그레이드 전에 만든 [백업](./backup-restore)을 복원해야 합니다.
:::

::: warning v1.7.0 이하에서 올릴 때는 환경 설정 값을 먼저 적어 두세요 {#keep-settings}
v1.7.0까지는 **환경 설정**에서 바꾼 보존 기간, 연속 실패 횟수, 수집 주기가 컨테이너 안에만 저장됩니다. 업그레이드하면
컨테이너가 새로 만들어지면서 이 값이 기본값으로 돌아갑니다. 환경 변수로 지정한 값은 그대로 유지됩니다.

1. 업그레이드하기 전에 **환경 설정**을 열어 값을 적어 둡니다.
2. 업그레이드한 직후 **환경 설정**에서 같은 값을 다시 선택합니다. 기본값보다 긴 보존 기간을 쓰고 있었다면 다음 자정
   전에 끝내세요. 자정마다 보존 기간이 지난 데이터를 지웁니다. 이 시각은 UTC 기준이며 한국 시각으로는
   오전 9시입니다.
3. 수집 주기를 바꿨다면 `docker compose restart`로 다시 시작해야 적용됩니다.

v1.7.1부터는 이 값이 데이터베이스에 저장되므로 다음 업그레이드부터는 할 필요가 없습니다.
:::

**대시보드 서버에서** 빠른 시작에서 만든 `everyup` 디렉터리로 이동해 실행합니다. 버전을 고정했다면 `docker-compose.yml`의
`image`에 적힌 버전을 먼저 바꾸세요.

```bash
cd everyup
docker compose pull
docker compose up -d
```

이전 버전에서 **Docker 환경**으로 연결한 호스트는 업그레이드 뒤 같은 이름의 서버가 되고, 컨테이너는 서버의
**컨테이너** 탭으로 옮겨집니다. 이전 화면의 주소로 접속해도 새 화면이 열리고, Docker Collector는 다시 설치하지 않아도 됩니다. 같은 호스트를 서버로도 따로
등록해 두었다면 [같은 호스트의 서버 합치기](./monitoring-setup#same-host-merge)를 참고하세요.

## 모니터링 번들 업그레이드 {#upgrade-bundle}

먼저 [Web을 업그레이드](#upgrade-web)한 뒤 서버마다 다음을 합니다.

1. Web에서 그 서버를 열고 서버 페이지 상단의 **Docker Collector 관리**(⋮) 메뉴에서 **다시 설치**를 누릅니다.
2. 나온 설치 명령을 **모니터링할 서버에서** 실행합니다. 명령은 10분 동안 한 번만 쓸 수 있습니다.

새 Web과 맞는 버전의 이미지로 바뀌고, 수집 범위와 이미 수집한 데이터는 그대로입니다. [헤더·바디 상세 수집](./otel-instrumentation)을
적용한 앱은 상세 수집을 다시 적용해야 새 버전의 수집 코드를 씁니다. 적용할 때 앱이 다시 시작됩니다. 다른 앱은 할 일이 없습니다.
설치 스크립트는 기존 `compose.yaml`을 `compose.yaml.bak.<날짜시각>`으로 백업한 뒤 덮어쓰므로, 이 파일을 직접 고쳤다면 고친 내용을 옮겨 적으세요.

바뀐 버전은 다음 명령으로 확인합니다. 이미지 태그가 설치하기 전과 달라야 합니다.

```bash
sudo docker inspect -f '{{.Config.Image}}' everyup-agent
```

## 모니터링 번들 제거 {#uninstall-bundle}

**모니터링할 서버에서** 다음 순서로 실행합니다.

1. [헤더·바디 상세 수집](./otel-instrumentation)을 적용한 앱이 있다면 먼저 해제합니다.
   앱의 Compose 파일마다 실행하세요.

   ```bash
   sudo everyup-otel remove ./docker-compose.yml
   ```

2. 컨테이너, 네트워크, Collector의 로컬 상태 볼륨을 삭제합니다.

   ```bash
   sudo docker compose \
     --env-file /opt/everyup-agent/.env \
     -f /opt/everyup-agent/compose.yaml \
     down -v
   ```

3. 설정 디렉터리와 CLI를 삭제합니다.

   ```bash
   sudo rm -rf /opt/everyup-agent
   sudo rm -f /usr/bin/everyup-otel /usr/local/bin/everyup-otel
   ```

앱의 Compose 파일, 이미지, 컨테이너는 설치할 때 바꾸지 않았으므로 따로 되돌릴 것이 없습니다.

대시보드에서도 정리하려면 그 서버를 열고 서버 페이지 상단의 **Docker Collector 관리**(⋮) 메뉴에서 **Docker Collector 연결 해제**를 누르세요. Collector
연결이 차단되고, 이미 수집한 데이터는 보존됩니다.

## Web 제거 {#uninstall-web}

**대시보드 서버에서** `everyup` 디렉터리로 이동해 실행합니다.

```bash
cd everyup
docker compose down
```

`docker compose down`은 컨테이너만 삭제하고 데이터 볼륨은 남깁니다. 같은 디렉터리에서 다시
`docker compose up -d`를 실행하면 이전 데이터 그대로 시작합니다.

::: danger 데이터까지 삭제하려면
`docker compose down -v`는 `everyup-data` 볼륨을 함께 삭제합니다. 수집한 모든 데이터, 계정,
알림 채널, 암호화 키가 지워지며 되돌릴 수 없습니다. 필요하면 먼저 [백업](./backup-restore)하세요.
:::

## 처음부터 다시 설치하기 {#reinstall}

설치 중 문제가 생겨 깨끗한 상태에서 다시 시작하려면 [모니터링 번들 제거](#uninstall-bundle)를
마친 뒤 Web에서 새 설치 명령을 만들어 실행하세요. 연결 코드는 한 번만 쓸 수 있으므로 이전
명령을 다시 실행하면 실패합니다.
