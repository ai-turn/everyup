---
outline: [2, 3]
pageClass: reference-page
---

# Web 설정

EveryUp Web은 대시보드이자 API 서버입니다. 모니터링 이력을 저장하고, 사용자를 관리하며,
Docker Collector 데이터와 OTLP 데이터를 받고, 설정한 알림 규칙에 따라 알림을 보냅니다.

## 설치 {#install}

저장소를 복제하지 않고 Compose 파일만 받아 실행할 수 있습니다.

```bash
mkdir everyup && cd everyup
curl -fO \
https://raw.githubusercontent.com/ai-turn/everyup/main/web/docker-compose.yml
docker compose up -d
```

브라우저에서 `http://<대시보드 서버 IP>:3001`(같은 서버라면 `http://localhost:3001`)을 열고 첫 관리자 계정을 만드세요. 이 Compose 파일은 Web만
실행합니다. 모니터링할 Docker 호스트에는 [빠른 시작](../guide/quickstart#docker)의 안내대로
Docker Collector를 설치하세요.

## 환경 변수 {#env}

기본 구성은 환경 변수 없이 동작합니다. 아래 변수는 운영 배포, 네트워크, 자동화에 필요할 때
지정합니다. 우선순위는 환경 변수 > **환경 설정** 화면에서 바꾼 값 >
`config.json` > 기본값입니다.

보존 기간, 업타임 장애로 기록할 연속 실패 횟수, EveryUp이 설치된 서버의 CPU·메모리 수집 주기는 **환경 설정** 화면에서도 바꿀 수 있습니다.
캡처한 바디의 보존 기간만 화면에 없고 [환경 변수](#retention)나 `config.json`으로 바꿉니다.
연속 실패 횟수를 화면에서 바꾸면 같은 횟수를 쓰던 업타임 모니터의 장애 알림 규칙도 새 횟수로 함께 바뀝니다. 횟수를 따로 설정한 규칙은 바뀌지 않습니다.
화면에서 바꾼 값은 데이터베이스에 저장되므로 업그레이드하면서 컨테이너를 다시 만들어도 유지됩니다. 환경 변수로 설정한
항목은 화면에 `환경 변수로 설정됨`이라고 표시되며 화면에서 바꿀 수 없습니다. API로 바꾸더라도 다시 시작하면 환경 변수 값으로 되돌아갑니다. `config.json`을 직접 마운트했다면, 화면에서 바꾼 항목은 파일을
고쳐도 화면에서 바꾼 값이 쓰입니다.

v1.7.0까지는 바꾼 값이 컨테이너 안에 저장되어 컨테이너를 다시 만들면 사라졌습니다. v1.7.0 이하에서 업그레이드한다면
[업그레이드 전에 설정 값을 적어 두세요](../guide/upgrade-uninstall#keep-settings).

### 설정하는 방법 {#how-to-set}

[빠른 시작](../guide/quickstart)의 Compose 파일은 아래에 있는 모든 변수를 컨테이너에 전달합니다. `docker-compose.yml`과 같은
디렉터리의 `.env`에 적고 `docker compose up -d`를 실행하면 바뀐 값으로 컨테이너를 다시 만듭니다.

```bash
# .env
EVERYUP_PUBLIC_URL=https://everyup.example.com
EVERYUP_ENCRYPTION_KEY=<openssl rand -hex 32 출력값>
EVERYUP_RETENTION_LOGS=7d
```

적지 않은 변수와 값을 비워 둔 변수에는 기본값이 쓰입니다. 값에 `$`나 `#`이 있으면 `'pa$word'`처럼 작은따옴표로 감싸세요.
비밀값이 들어 있는 `.env`는 다른 사용자가 읽지 못하게 `chmod 600 .env`로 권한을 제한하세요.

### 서버

- **`EVERYUP_PUBLIC_URL`**\
  사용자와 모니터링 대상 서버가 Web에 접속하는 외부 주소. 초대·비밀번호 재설정 링크(지정하지 않으면 관리자가 접속한 주소), 알림 메시지의 대상 링크와 확인 처리 링크, Docker Collector 설치 명령, 직접 OTLP 연결, OpenTelemetry Collector로 인프라를 연결하는 설정에 사용합니다. 사용자 이름·비밀번호, 쿼리, fragment가 없는 http(s) 주소여야 합니다(예: `https://monitor.example.com`).
- **`EVERYUP_SERVER_HOST`** · 기본값 `0.0.0.0`\
  바인딩 주소
- **`EVERYUP_SERVER_PORT`** · 기본값 `3001`\
  대시보드·API 포트. Compose 파일로 실행하면 호스트에서 여는 포트도 함께 바뀝니다.
- **`EVERYUP_SERVER_MODE`** · 기본값 `production`\
  운영 환경에서는 `production`을 유지하세요. `development`에서는 약한 관리자 비밀번호와 CORS `*`를 막지 않습니다.
- **`EVERYUP_SERVER_ALLOWORIGINS`**\
  CORS 허용 origin. 프론트엔드를 다른 도메인에서 제공할 때 지정합니다(예: `https://app.example.com`).
- **`EVERYUP_TRUSTED_PROXIES`**\
  접속자 IP 헤더를 신뢰할 리버스 프록시의 IP·CIDR(쉼표로 구분). 비어 있으면 헤더를 신뢰하지 않습니다. 설정 예시는 [리버스 프록시](../guide/reverse-proxy.md)에 있습니다.
- **`EVERYUP_PROXY_HEADER`** · 기본값 `X-Forwarded-For`\
  신뢰 프록시가 접속자 IP를 넣는 헤더(`X-Forwarded-For` 또는 `X-Real-IP`)
- **`EVERYUP_DATABASE_PATH`** · 기본값 `./data/monitoring.db`\
  SQLite 파일 경로. Docker 이미지는 `/app/data`를 보존합니다.

### 보안과 계정

- **`EVERYUP_ENCRYPTION_KEY`** · 기본값 자동 생성\
  비밀값(Docker Collector API Key, 알림 채널, 모니터 요청 헤더)을 암호화하는 64자 hex(32바이트) AES 키. **운영 환경에서는 지정하세요.** 지정하지 않으면 키를 생성해 데이터 디렉터리에 저장하므로, DB만 복원하면 비밀값을 복호화할 수 없습니다 ([백업·복원](../guide/backup-restore)). 이미 운영 중이라면 새 키를 만들지 말고 데이터 디렉터리(`EVERYUP_DATABASE_PATH`의 DB 파일과 같은 위치, Docker 이미지는 `/app/data`)에 있는 `.encryption_key`의 값을 그대로 지정하세요. 다른 키를 지정하면 이미 저장한 비밀값을 읽지 못합니다.
- **`EVERYUP_ADMIN_USERNAME`**\
  시작할 때 초기 설정 화면 없이 이 로그인 ID로 관리자 계정을 만듭니다. 이미 있는 계정이면
  시작할 때마다 비밀번호를 `EVERYUP_ADMIN_PASSWORD` 값으로 다시 설정하고, 관리자 역할·활성 상태로 되돌리며 로그인 잠금을 풉니다
  (관리자 계정 복구, [사용자와 역할](../guide/users-roles)). 저장된 비밀번호가 이 값과 다르거나 계정이 비활성화되어 있었으면
  모든 기기에서 로그아웃되고, 쓰지 않은 초대·재설정 링크도 쓸 수 없게 됩니다. 비밀번호가 같은 활성 계정은 다시 시작해도 로그인이 유지됩니다.
- **`EVERYUP_ADMIN_PASSWORD`**\
  `EVERYUP_ADMIN_USERNAME`과 함께 필요합니다. `production` 모드(기본값)에서는 8자 미만이거나
  `admin`·`password`·`changeme`이면 Web이 시작되지 않습니다.

### 보존 기간 {#retention}

값의 형식은 변수 이름에 따라 다릅니다. 이름이 `DAYS`로 끝나는 변수는 일수를 정수로 적고(`14`),
나머지 세 변수는 `7d`, `12h`, `30m`, `1y`처럼 단위를 붙여 적습니다. 단위를 생략하면 일수로 처리합니다.

기간이 지난 데이터는 매일 UTC 자정(한국 시각 오전 9시)에 지웁니다. 보존 기간을 줄이면
그보다 오래된 데이터가 다음 자정에 지워지고 되돌릴 수 없습니다. **환경 설정** 화면에는 데이터가 지워지는 시각이 브라우저의
시간대로 표시됩니다. 화면과 API에서는 1일보다 짧은 기간으로 바꿀 수 없습니다.

- **`EVERYUP_RETENTION_METRICS`** · 기본값 `7d`\
  업타임 모니터의 체크 기록. 이름은 `METRICS`지만 메트릭에는 적용되지 않습니다. 메트릭의 보존 기간은 아래
  `SYSTEMMETRICS`와 `OTELMETRICSDAYS`입니다. 업타임은 이 기간과 관계없이 90일까지 계산합니다.
- **`EVERYUP_RETENTION_LOGS`** · 기본값 `3d`\
  로그
- **`EVERYUP_RETENTION_SYSTEMMETRICS`** · 기본값 `7d`\
  1분마다 기록한 서버의 CPU·메모리·디스크·네트워크. 환경 설정 화면에서는 이름이 **인프라 기록**이며 1일, 3일, 7일 중에서
  선택합니다.
- **`EVERYUP_RETENTION_APIREQUESTSDAYS`** · 기본값 `14`\
  API 요청과 [DB](../guide/databases)의 기록(일). 환경 설정 화면에서는 1일, 3일, 7일, 14일 중에서 선택합니다.
- **`EVERYUP_RETENTION_SPANSDAYS`** · 기본값 `7`\
  트레이스(일). 환경 설정 화면에서는 1일, 3일, 7일 중에서 선택합니다.
- **`EVERYUP_RETENTION_BODYCAPTUREDAYS`** · 기본값 `7`\
  캡처한 요청/응답 바디(일). 기간이 지나면 바디만 지우고 트레이스는 남깁니다.
- **`EVERYUP_RETENTION_AUDITDAYS`** · 기본값 `90`\
  감사 로그(일). 환경 설정 화면에서는 30일, 90일, 180일, 1년 중에서 선택합니다.
- **`EVERYUP_RETENTION_OTELMETRICSDAYS`** · 기본값 `7`\
  앱이 OTLP로 보낸 메트릭과 30초마다 기록한 컨테이너의 CPU·메모리(일). 환경 설정 화면에서는 이름이 **메트릭**이며 1일, 3일, 7일 중에서 선택합니다.

업타임 모니터의 체크 수, 성공 수, 응답 시간은 한 시간 단위로 합쳐 100일 동안 보관하며, 이 기간은 바꿀 수 없습니다.
30일·90일 업타임과 90일 이력을 이 값으로 계산하므로, 체크 기록이 지워져도 업타임은 그대로입니다. 모니터를 삭제하면 함께
지웁니다.

서버의 CPU·메모리·디스크·네트워크와 컨테이너의 CPU·메모리는 한 시간마다 평균과 최댓값을 계산해 13개월 동안 보관하며, 이
기간은 바꿀 수 없습니다. 위의 기간이 지나 원래 기록이 지워져도 이 값은 남습니다. 컨테이너를 다시 배포해도 이름이 같으면
이어지고, 서버의 연결을 해제하면 함께 지웁니다.

컨테이너 상태 기록은 100일 동안 보관하며, 이 기간은 바꿀 수 없습니다. 컨테이너 응답률과 장애 이력을 이 기록으로
계산합니다. 화면에서 사라진 컨테이너와 Docker Collector 연결을 해제한 서버의 기록도 100일이 지나면 지웁니다.

지운 데이터는 되돌릴 수 없습니다. 더 오래 보관하려면
[백업](../guide/backup-restore)해 두세요. 데이터를 지워도 데이터베이스 파일 크기는 줄지 않고, 비워진 공간은 새 기록을 저장할
때 다시 사용합니다.

### 시간대 {#time-zone}

Web 컨테이너에는 `TZ`를 지정하지 말고 기본값인 UTC를 유지하세요. 도중에 바꾸면 이미 저장한 기록과 새 기록의 시각이
어긋납니다. 화면의 시각은 브라우저의 시간대로, 알림의 시각은 한국 시각(KST)으로 표시됩니다.
업타임도 한국 시각 0시부터 24시까지를 하루로 계산합니다.

### 알림

- **`EVERYUP_ALERTS_CONSECUTIVEFAILURES`** · 기본값 `3`\
  장애로 판정하기 전 연속 실패 횟수
- **`EVERYUP_ALERTS_LOGALERTCOOLDOWN`** · 기본값 `5`\
  같은 로그 알림을 다시 보내기까지의 최소 간격(분)

### 내부 주소

- **`EVERYUP_ALLOW_PRIVATE_NETWORKS`** · 기본값 `false`\
  `true`면 업타임 모니터(웹 주소·포트·Ping)와 알림 채널의 Webhook·이메일(SMTP)·ntfy 주소에
  `localhost`와 사설망 주소를 쓸 수 있습니다. 링크 로컬과 클라우드
  메타데이터 주소는 켜도 항상 거부합니다. Telegram·Discord·Slack은 이 설정과 관계없이 공식 주소만 받습니다
  ([내부 주소 허용하기](../guide/uptime-monitors#private-addresses)).

### Web 호스트 메트릭

Web이 실행 중인 호스트 자체의 메트릭 수집 설정입니다. 다른 서버의 자원은 Docker Collector나
[직접 연결한 표준 OpenTelemetry Collector](../guide/monitoring-setup#direct-otel)로 수집합니다.

- **`EVERYUP_SYSTEM_ENABLED`** · 기본값 `true`\
  수집 여부
- **`EVERYUP_SYSTEM_COLLECTINTERVAL`** · 기본값 `5`\
  수집 주기(초). 이 변수를 지정하지 않고 화면에서 바꾼 값은 Web을 다시 시작해야 적용됩니다.
- **`EVERYUP_SYSTEM_STOREINTERVAL`** · 기본값 `60`\
  저장 주기(초)

## 민감 정보 마스킹 {#masking}

Web은 로그, 트레이스, API 요청, 메트릭의 attribute를 저장하기 전에 비밀값을 `***`로 바꿉니다. Docker Collector가 보낸 데이터와
앱이 직접 보낸 데이터에 똑같이 적용하고, 알림에 들어가는 로그도 가린 값입니다. 끄는 설정은 없습니다.

**이름이 다음으로 끝나면 그 값을 마스킹합니다.** 대소문자와 `-`, `_`, `.`는 구분하지 않으므로 `DB_PASSWORD`, `clientSecret`,
`x-custom-token`도 가립니다.

- `password`, `passwd`, `passphrase`, `pwd`, `secret`, `token`, `credential`, `credentials`
- `authorization`, `cookie`
- `apikey`, `authkey`, `accesskey`, `secretkey`, `privatekey`, `signingkey`, `encryptionkey`, `masterkey`, `accountkey`,
  `subscriptionkey`
- 서명된 주소의 `X-Amz-Signature`, `X-Goog-Signature`, `sig`

| 마스킹하는 곳 | 저장되는 모습 |
| --- | --- |
| attribute와 헤더 | `http.request.header.x-custom-token` → `***` |
| 로그 본문과 오류 메시지 | `password=***`, `token: ***`, `Authorization: Bearer ***` |
| JSON | `{"user":"kim","password":"***"}` |
| 주소의 쿼리와 비밀번호 | `/callback?access_token=***&page=2`, `postgres://app:***@db/shop` |
| SQL | `SET password = '***' WHERE id = 3` |

다음은 마스킹하지 않습니다. 이런 값이 로그에 남는다면 앱에서 먼저 지우세요.

- `key`, `auth`, `session`처럼 흔한 이름과 `tokenCount`, `passwordHint`처럼 비밀값 이름으로 끝나지 않는 이름의 값
- `the password is abc`, `--password abc`처럼 `=`나 `:` 없이 적은 값과 `VALUES ('abc')`처럼 이름이 떨어져 있는 SQL 값
- 따옴표 없이 적은 값에서 공백, 쉼표, `;`, `&` 뒤에 이어지는 부분
- `invalid token: expired`처럼 이름 뒤에 짧은 영어 소문자 단어가 오는 문장(비밀번호 이름은 이때도 가립니다)
- 이메일, 전화번호, 카드 번호 같은 개인정보
- 이 기능이 없는 버전에서 이미 저장한 기록

## API 개요 {#api}

기본 prefix는 `/api/v1`입니다.

| 영역 | 예시 |
| --- | --- |
| Health·인증 | `GET /health`<br>`POST /auth/login`<br>`GET /auth/me` |
| API 토큰 (관리자 로그인만) | `GET /api-tokens`<br>`POST /api-tokens`<br>`PUT /api-tokens/:id`<br>`DELETE /api-tokens/:id` |
| 모니터링 | `GET /services`<br>`GET /hosts`<br>`GET /dashboard/timeline` |
| 로그·트레이스 | `GET /logs`<br>`POST /otlp/v1/logs`<br>`POST /otlp/v1/traces` |
| 알림 | `GET /notifications`<br>`GET /alert-rules` |
| Docker Collector 동기화 (`/agents` 호환 API) | `POST /agents/enroll`<br>`POST /agents/:agentId/services`<br>`POST /agents/:agentId/events`<br>`POST /agents/:agentId/metrics`<br>`POST /inventory` |
| 서버 | `GET /servers` (`?include=docker`면 Docker Collector가 있는 서버도)<br>`POST /servers/:id/merge`<br>`GET /same-host-dismissals` |
| 버전 | `GET /versions` (`?q=`, `?serverId=`)<br>`POST /versions`<br>`PUT /versions/:id`<br>`DELETE /versions/:id` |
| DB | `GET /databases` (`?serverId=`)<br>`POST /databases`<br>`PUT /databases/:id`<br>`DELETE /databases/:id`<br>`GET /databases/:id/trends`<br>`GET /databases/:id/queries`<br>`GET /databases/:id/blocks` |
| 컨테이너 상세 | `GET /agents/services/all`<br>`GET /agents/:agentId/services/:key/history`<br>`GET /agents/:agentId/services/:key/uptime`<br>`GET /agents/:agentId/services/:key/logs`<br>`GET /agents/:agentId/services/:key/requests` |

스크립트·CI는 [API 토큰](../guide/api-tokens)을 `Authorization: Bearer eu_…` 헤더로 보내 같은 API를 씁니다.

Docker Collector의 동기화와 OTLP 전송에는 Docker Collector마다 발급되는 API Key를 사용합니다. 키는
**Docker Collector 설치**로 설치 명령을 만들 때 발급되고, 설치 스크립트가 대상 호스트에 직접 전달합니다. 수동으로 설치할 때는
그 서버를 열고 서버 페이지 상단의 **Docker Collector 관리**(⋮) 메뉴에서 **API Key 보기**를 눌러 확인하세요. 서버를 합쳐도 키는 바뀌지 않습니다. 이 키는 Collector에만 두고, 모니터링 대상
앱에는 설정하지 마세요.

[직접 연결한 앱](../guide/monitoring-setup#direct-otel)은 그 앱의 API Key를 사용합니다.
수집 범위에서 컨테이너 상태를 선택하지 않은 Docker Collector로 데이터를 보내는 앱은 [앱별 bearer 토큰](./collector#networking)을 사용합니다.
