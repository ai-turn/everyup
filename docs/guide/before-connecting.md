# 처음 연결하기 전에 정할 것

나중에 바꾸면 모든 서버의 설정을 고쳐야 하거나 되돌릴 수 없는 항목입니다. 실제 서버를 연결하기 전에 정하세요.
대부분 [Quick Start](./quickstart)에서 만든 `.env`에 적습니다.

```bash
# .env
EVERYUP_PUBLIC_URL=https://everyup.example.com
EVERYUP_ENCRYPTION_KEY=<openssl rand -hex 32 출력값>
EVERYUP_TRUSTED_PROXIES=172.18.0.0/16
EVERYUP_RETENTION_LOGS=7d
EVERYUP_RETENTION_APIREQUESTSDAYS=7
EVERYUP_RETENTION_SPANSDAYS=3
EVERYUP_RETENTION_OTELMETRICSDAYS=3
```

이미 실행 중이라면 고친 뒤 `docker compose up -d`를 다시 실행하세요. 바뀐 값으로 컨테이너를 다시 만듭니다.

## 암호화 키와 보관 위치 {#encryption-key}

- **정할 것**: `EVERYUP_ENCRYPTION_KEY`에 `openssl rand -hex 32`로 만든 값을 넣고, 같은 값을 비밀번호 관리자처럼 대시보드 서버
  밖에 있는 곳에도 저장합니다.
- **먼저 정하는 이유**: 나중에 다른 키로 바꾸면 이미 저장한 알림 채널의 비밀값과 API Key를 읽을 수 없습니다.

이미 키 없이 시작했다면 새 키를 만들지 말고 자동으로 생성된 키를 그대로 옮기세요. 다음 명령으로 볼 수 있습니다.

```bash
docker compose exec everyup cat /app/data/.encryption_key
```

## 공개 주소와 HTTPS {#public-address}

- **정할 것**: 앞으로 바뀌지 않을 도메인을 정하고 [리버스 프록시](./reverse-proxy)로 HTTPS를 적용한 뒤, 그 주소를
  `EVERYUP_PUBLIC_URL`에 적습니다.
- **먼저 정하는 이유**: 이 주소가 모든 서버의 Collector와 앱 설정에 들어가므로 나중에 바꾸면 서버마다 고쳐야 합니다. HTTP로
  접속하면 비밀번호와 API Key가 암호화되지 않은 채 전송됩니다.

## 신뢰할 프록시 {#trusted-proxies}

- **정할 것**: 리버스 프록시를 쓴다면 그 IP나 대역을 `EVERYUP_TRUSTED_PROXIES`에 적습니다. 쓰지 않으면 비워 둡니다.
- **먼저 정하는 이유**: 비워 두면 감사 로그에 모든 접속자의 IP가 프록시 주소로 남고, 한 사람이 로그인을 여러 번 틀려도
  모두가 함께 막힙니다. 이미 남은 기록은 고칠 수 없습니다.

## 이미지 버전 고정 {#image-version}

- **정할 것**: `docker-compose.yml`의 `image`에서 `latest`를 [릴리스](https://github.com/ai-turn/everyup/releases)의 버전
  번호로 바꿉니다(예: `aiturn/everyup:1.7.5`).
- **먼저 정하는 이유**: `latest`로 두면 이미지를 새로 받을 때 준비 없이 업그레이드되고, 문제가 생겼을 때 어느 버전으로
  되돌려야 하는지 알기 어렵습니다.

## 신호별 보존 기간 {#retention}

- **정할 것**: 아래 권장값으로 시작하고, 며칠 뒤 디스크 사용량을 보며 늘립니다. 디스크는 50GB 이상 비워 두세요.
- **먼저 정하는 이유**: 데이터가 쌓인 뒤 보존 기간을 줄이면 기록은 지워지지만 데이터베이스 파일의 크기는 줄지 않습니다.

| 신호 | 환경변수 | 기본값 | 권장값 | 권장하는 이유 |
| --- | --- | --- | --- | --- |
| 로그 | `EVERYUP_RETENTION_LOGS` | `3d` | `7d` | 금요일 밤에 생긴 문제를 다음 주에도 확인할 수 있습니다. |
| API 요청 | `EVERYUP_RETENTION_APIREQUESTSDAYS` | `14` | `7` | 요청 수에 비례해 늘어납니다. |
| 트레이스 | `EVERYUP_RETENTION_SPANSDAYS` | `7` | `3` | 요청이 많은 앱에서 용량을 가장 많이 차지합니다. |
| 앱 메트릭 | `EVERYUP_RETENTION_OTELMETRICSDAYS` | `7` | `3` | 시계열 수에 비례해 늘어납니다. |

나머지 신호는 기본값으로 두어도 됩니다. 전체 목록은 [보존 기간](../reference/web#retention)에 있습니다.

## 백업 주기와 위치 {#backup}

- **정할 것**: 하루에 한 번 [백업](./backup-restore#schedule)하고, 백업 파일은 대시보드 서버가 아닌 다른 서버나 저장소로
  옮깁니다. 연결하기 전에 [복원](./backup-restore#restore)도 한 번 해 보세요.
- **먼저 정하는 이유**: 볼륨을 잃으면 계정, 알림 규칙, 이력이 모두 사라지고, 백업이 없으면 되살릴 수 없습니다.

## 시간대 {#time-zone}

- **정할 것**: Web과 Docker Collector 컨테이너에 `TZ`를 지정하지 말고 기본값인 UTC를 유지합니다. 화면의 시각은 브라우저의
  시간대로 표시됩니다.
- **먼저 정하는 이유**: 기록한 시각의 시간대가 섞이면 진행 중인 장애와 차트가 실제와 어긋나고, 이미 저장한 기록은 바뀌지
  않습니다.

## 켜 둘 인프라 규칙 {#infra-rules}

- **정할 것**: **알림** 화면의 **알림 규칙** 탭에서 **CPU 사용률 높음**, **메모리 사용률 높음**, **디스크 공간 부족**을
  켜고 [알림 채널](./notifications)을 연결합니다.
- **먼저 정하는 이유**: 이 규칙들은 처음에 꺼져 있어서, 켜지 않으면 디스크가 가득 차도 알림이 오지 않습니다.
