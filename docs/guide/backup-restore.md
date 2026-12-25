# 백업·복원

아래 명령은 **대시보드 서버에서** [Quick Start](./quickstart)로 만든 `everyup` 디렉터리(`docker-compose.yml`이 있는 곳)로
이동해 실행하세요.

백업 파일에는 계정, 서버, 알림 규칙과 채널, 수집한 기록이 모두 들어갑니다. **암호화 키는 들어가지 않습니다.** 키가 없으면
복원한 뒤 알림 채널의 Bot Token·Webhook URL과 API Key를 읽을 수 없으므로 [따로 보관](#encryption-key)해야 합니다.

## 암호화 키 보관 {#encryption-key}

- `.env`에 `EVERYUP_ENCRYPTION_KEY`를 지정했다면 그 값을 비밀번호 관리자처럼 대시보드 서버 밖에 있는 곳에도 저장하세요.
- 지정하지 않았다면 자동으로 생성된 키가 데이터 볼륨에 있습니다. 다음 명령으로 출력한 값을 저장하세요.

```bash
docker compose exec everyup cat /app/data/.encryption_key
```

## 백업 {#backup}

Web을 멈추지 않고 실행합니다. 백업 파일을 만들고, 대시보드 서버로 꺼낸 뒤, 컨테이너 안의 파일을 지웁니다.

```bash
docker compose exec everyup ./server backup /tmp/everyup.db
docker compose cp everyup:/tmp/everyup.db ./everyup-backup.db
docker compose exec everyup rm /tmp/everyup.db
```

첫 명령이 성공하면 파일 경로와 크기, 무결성 검사 결과가 나옵니다.

```text
Backup created: /tmp/everyup.db
Size: 73728000 bytes
Integrity check: ok
```

실패하면 `Backup failed:`로 시작하는 오류를 출력하고 0이 아닌 코드로 끝나며, 만들던 파일은 지웁니다. 같은 이름의 파일이 이미
있으면 덮어쓰지 않고 실패합니다. 백업하는 동안 데이터베이스와 비슷한 크기의 빈 공간이 필요합니다.

::: warning v1.7.5 이하에서는 컨테이너를 멈추고 백업하세요 {#backup-before-1-8}
v1.7.5 이하에는 `backup` 명령이 없습니다. 위 명령을 실행하면 백업이 만들어지지 않고, 같은 데이터베이스로 Web을 하나 더
시작하려고 합니다. v1.8.0으로 업그레이드하기 전에는 다음처럼 백업하세요. 자동으로 생성된 암호화 키도 함께 복사됩니다.

```bash
docker stop everyup
docker cp everyup:/app/data/. ./everyup-data-backup
docker start everyup
```
:::

::: warning 데이터베이스 파일을 직접 복사하지 마세요
실행 중인 `monitoring.db`를 `cp`나 `docker cp`로 복사하면 손상된 백업이 만들어질 수 있습니다.
:::

백업 파일에는 계정 정보와 로그가 들어 있습니다. 다른 사람이 읽을 수 없는 곳에 두세요.

### 매일 백업하기 {#schedule}

호스트의 cron에 등록합니다. 다음은 매일 새벽 3시에 `/var/backups/everyup`에 날짜별로 저장하는 예시입니다. 디렉터리를 먼저 만들고
`sudo crontab -e`에 한 줄로 넣으세요.

```txt
0 3 * * * f=everyup-$(date +\%F).db; docker exec everyup ./server backup /tmp/$f && docker cp everyup:/tmp/$f /var/backups/everyup/$f; docker exec everyup rm -f /tmp/$f
```

만든 파일은 다른 서버나 저장소로 옮기고, 오래된 파일은 직접 지우세요.

## 복원 {#restore}

새 서버라면 먼저 [Quick Start](./quickstart)의 1단계대로 Compose 파일과 `.env`를 준비하되, 아직 실행하지 마세요.

1. `.env`의 `EVERYUP_ENCRYPTION_KEY`에 백업한 설치에서 쓰던 키를 넣습니다. 자동으로 생성된 키를 쓰고 있었다면
   [저장해 둔 값](#encryption-key)을 넣습니다.
2. Web을 멈추고 백업 파일을 데이터 볼륨에 넣은 뒤 시작합니다. 지금 있는 데이터는 백업의 내용으로 **바뀌며 되돌릴 수 없습니다**.
   필요하면 먼저 백업하세요.

```bash
docker compose down
docker compose run --rm -T everyup sh -c \
  'rm -f data/monitoring.db* && cat > data/monitoring.db' < everyup-backup.db
docker compose up -d
```

`docker cp`로 파일을 넣으면 소유자가 Web을 실행하는 사용자와 달라서 Web이 파일을 열지 못하고 재시작을 반복합니다. 위 명령은
Web과 같은 사용자로 파일을 만듭니다.

시작한 뒤 백업한 설치의 계정으로 로그인하고, 알림 채널 목록의 **테스트** 버튼으로 알림이 전송되는지 확인하세요. 키가 맞지 않으면
채널에 저장된 비밀값을 읽지 못해 전송에 실패합니다.
