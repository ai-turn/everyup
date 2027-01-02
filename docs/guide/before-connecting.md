# 처음 연결하기 전에 정할 것

나중에 바꾸면 모든 서버의 설정을 고쳐야 하거나 되돌릴 수 없는 항목입니다. 실제 서버를 연결하기 전에 정하세요.
대부분 [빠른 시작](./quickstart)에서 만든 `.env`에 적습니다.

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

이미 실행 중이라면 `.env`를 고친 뒤 `docker compose up -d`를 다시 실행하세요. 바뀐 값으로 컨테이너를 다시 만듭니다.

## 암호화 키와 보관 위치 {#encryption-key}

- **정할 것**: `EVERYUP_ENCRYPTION_KEY`에 `openssl rand -hex 32`로 만든 값을 넣고, 같은 값을 비밀번호 관리자 등 대시보드
  서버가 아닌 곳에도 저장합니다.
- **먼저 정하는 이유**: 나중에 다른 키로 바꾸면 이미 저장한 알림 채널의 비밀값과 API Key를 읽을 수 없습니다.

이미 키 없이 실행했다면 새 키를 만들지 말고 자동으로 생성된 키를 `EVERYUP_ENCRYPTION_KEY`에 그대로 넣으세요. 키는 다음 명령으로 확인할 수 있습니다.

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
- **먼저 정하는 이유**: 비워 두면 감사 로그에 모든 접속자의 IP가 프록시 주소로 남고, 한 사람이 로그인에 여러 번 실패하면 모든
  사용자의 로그인이 함께 차단됩니다. 이미 남은 기록은 고칠 수 없습니다.

## 이미지 버전 고정 {#image-version}

- **정할 것**: `docker-compose.yml`의 `image`에서 `latest`를 [릴리스](https://github.com/ai-turn/everyup/releases)의 버전
  번호로 바꿉니다(예: `aiturn/everyup:1.14.2`).
- **먼저 정하는 이유**: `latest`로 두면 이미지를 새로 받을 때 준비 없이 업그레이드되고, 문제가 생겼을 때 어느 버전으로
  되돌려야 하는지 알기 어렵습니다.

## 데이터별 보존 기간 {#retention}

- **정할 것**: 아래 권장값으로 시작하고, 며칠 뒤 디스크 사용량을 보며 늘립니다. 디스크는 50GB 이상 비워 두세요.
- **먼저 정하는 이유**: 데이터가 쌓인 뒤 보존 기간을 줄이면 기록은 지워지지만 데이터베이스 파일의 크기는 줄지 않습니다.

| 데이터 | 환경 변수 | 기본값 | 권장값 | 권장하는 이유 |
| --- | --- | --- | --- | --- |
| 로그 | `EVERYUP_RETENTION_LOGS` | `3d` | `7d` | 금요일 밤에 생긴 문제를 다음 주에도 확인할 수 있습니다. |
| API 요청 | `EVERYUP_RETENTION_APIREQUESTSDAYS` | `14` | `7` | 요청 수에 비례해 늘어납니다. |
| 트레이스 | `EVERYUP_RETENTION_SPANSDAYS` | `7` | `3` | 요청이 많은 앱에서 용량을 가장 많이 차지합니다. |
| 앱 메트릭 | `EVERYUP_RETENTION_OTELMETRICSDAYS` | `7` | `3` | 시리즈 수에 비례해 늘어납니다. |

나머지 데이터는 기본값으로 두어도 됩니다. 전체 목록은 [보존 기간](../reference/web#retention)에 있습니다.

## 백업 주기와 위치 {#backup}

- **정할 것**: 하루에 한 번 [백업](./backup-restore#schedule)하고, 백업 파일은 대시보드 서버가 아닌 다른 서버나 저장소로
  옮깁니다. 연결하기 전에 [복원](./backup-restore#restore)도 한 번 해 보세요.
- **먼저 정하는 이유**: 볼륨을 잃으면 계정, 알림 규칙, 이력이 모두 사라지고, 백업이 없으면 복구할 수 없습니다.

## 시간대 {#time-zone}

- **정할 것**: Web 컨테이너에 `TZ`를 지정하지 말고 기본값인 UTC를 유지합니다. 화면의 시각은 브라우저의 시간대로 표시됩니다.
- **먼저 정하는 이유**: 도중에 바꾸면 이미 저장한 기록과 새 기록의 시각이 어긋납니다.

## 켜 둘 인프라 규칙 {#infra-rules}

- **정할 것**: **알림** 화면의 **알림 규칙** 탭에서 **CPU 사용률 높음**, **메모리 사용률 높음**, **디스크 공간 부족**,
  **디스크가 곧 가득 참**을 켜고 [알림 채널](./notifications)을 연결합니다.
- **먼저 정하는 이유**: 이 규칙들은 처음에 꺼져 있어서, 켜지 않으면 디스크가 가득 차도 알림이 오지 않습니다.

## EveryUp이 멈췄을 때의 알림 {#everyup-down}

- **정할 것**: 모니터링할 서버 중 한 대가 1분마다 EveryUp을 확인하고, 세 번 연속 응답이 없으면 알림을 보내게 합니다.
- **먼저 정하는 이유**: EveryUp이 멈추면 알림도 오지 않습니다. 그동안 다른 서버에 생긴 장애도 알 수 없습니다.

아래 명령은 [ntfy](./notifications#ntfy)로 멈췄을 때 한 번, 다시 응답할 때 한 번 알림을 보냅니다. `https://everyup.example.com`과
`<토픽>`을 바꿔 실행하세요. 스크립트에 적힌 토픽은 관리자만 볼 수 있습니다.

**Linux** (cron):

```bash
sudo sh -c 'umask 077; cat > /usr/local/sbin/everyup-check; chmod 700 /usr/local/sbin/everyup-check' <<'EOF'
#!/bin/sh
everyup='https://everyup.example.com'
ntfy='https://ntfy.sh/<토픽>'
state=/var/lib/everyup-check

# 주소를 명령 인자로 넘기면 다른 사용자가 프로세스 목록에서 볼 수 있습니다.
send() { printf 'url = "%s"\n' "$ntfy" | curl -fs -m 10 -o /dev/null -K - -d "$1"; }

fails=$(cat "$state" 2>/dev/null)
fails=${fails:-0}
if curl -fsL -m 10 "$everyup/api/v1/health" | grep -q '"status":"healthy"'; then
  if [ "$fails" -ge 3 ]; then send 'EveryUp이 다시 응답합니다.' || exit 1; fi
  fails=0
else
  fails=$((fails + 1))
  if [ "$fails" -eq 3 ]; then send 'EveryUp이 3분째 정상 응답하지 않습니다. 그동안 다른 알림도 오지 않습니다.' || exit 1; fi
fi
# 알림을 보내지 못했으면 위에서 끝나 횟수가 그대로이므로, 1분 뒤에 다시 보냅니다.
echo "$fails" > "$state"
EOF
echo '* * * * * root /usr/local/sbin/everyup-check' | sudo tee /etc/cron.d/everyup-check
```

**Windows** (작업 스케줄러, 관리자 권한 PowerShell):

```powershell
$folder = "$env:ProgramFiles\EveryUpCheck"
New-Item -ItemType Directory -Force $folder | Out-Null
icacls $folder /inheritance:r /grant '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
[IO.File]::WriteAllText("$folder\check.ps1", @'
$everyup = 'https://everyup.example.com'
$ntfy = 'https://ntfy.sh/<토픽>'
$state = "$PSScriptRoot\fails.txt"
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'

function Send($text) {
    Invoke-RestMethod $ntfy -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($text)) -TimeoutSec 10 | Out-Null
}

$fails = 0
if (Test-Path $state) { $fails = [int](Get-Content $state) }
try { $up = (Invoke-RestMethod "$everyup/api/v1/health" -TimeoutSec 10).data.status -eq 'healthy' } catch { $up = $false }
if ($up) {
    if ($fails -ge 3) { Send 'EveryUp이 다시 응답합니다.' }
    $fails = 0
} else {
    $fails++
    if ($fails -eq 3) { Send 'EveryUp이 3분째 정상 응답하지 않습니다. 그동안 다른 알림도 오지 않습니다.' }
}
# 알림을 보내지 못했으면 위에서 끝나 횟수가 그대로이므로, 1분 뒤에 다시 보냅니다.
Set-Content $state $fails
'@, [Text.Encoding]::UTF8)
$action = New-ScheduledTaskAction -Execute powershell.exe -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$folder\check.ps1`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'EveryUp check' -Action $action -Trigger $trigger -User SYSTEM -Force
```

등록한 뒤 `docker compose stop everyup`으로 EveryUp을 멈춰 알림이 오는지 확인하고, `docker compose start everyup`으로 다시 시작하세요.
