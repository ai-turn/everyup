# Notifications

Alerts need two things: a **channel** to receive them ([Telegram](#telegram), [Discord](#discord), [Slack](#slack), a [webhook](#webhook), [email](#email), or [ntfy](#ntfy)) and an
[alert rule](#rules) that sets the conditions for sending them. The rules for a server that stops sending data and for a container that goes down are on from the start, so adding a channel is enough to get those two.

## Telegram

### 1. Create a bot with BotFather

1. Open Telegram and search for **@BotFather** (look for the blue verified checkmark).
2. Send `/newbot` to start the bot creation wizard.
3. Enter a **display name** for your bot (e.g., `EveryUp Alerts`).
4. Enter a **username**. It must be unique and end with `bot` (e.g., `everyup_alerts_bot`).
5. BotFather will respond with your **Bot Token**. Save it; it looks like `123456789:ABCdefGHIjklMNOpqrSTUvwxYZ`.

### 2. Get the Chat ID

The Chat ID tells EveryUp where to deliver messages. It works for private chats, groups, and channels.

#### Private chat (1:1 with your bot)

1. Find your bot in Telegram and send it any message (e.g., `/start`).
2. In your browser, open:
   ```
   https://api.telegram.org/bot<YOUR_BOT_TOKEN>/getUpdates
   ```
3. Find `"chat":{"id": 123456789}` in the JSON. That number is your Chat ID.

#### Group chat

1. Add your bot to the group.
2. Send any message in the group.
3. Visit the `getUpdates` URL above.
4. Find `"chat":{"id": -100123456789}`. Group IDs are negative, so copy the minus sign too.

#### Channel

1. Add your bot as an **Administrator** of the channel (with “Post Messages” permission).
2. Send a message in the channel.
3. Check `getUpdates`. The channel's Chat ID appears there, starting with `-100`.

### 3. Add the channel in EveryUp

1. On the **알림** (Alerts) screen, open the **알림 채널** (Channels) tab, click **채널 추가** (Add channel), and choose **Telegram** as the type.
2. Enter a **채널 이름** (channel name), then paste the **Bot Token** and the Chat ID into **채팅 ID** (Chat ID).
3. Click **테스트 발송** (Send test) to confirm the message arrives, then click **추가** (Add). Sending a test does not save the channel.

### Troubleshooting

| Symptom | Cause & Fix |
|---------|-------------|
| `getUpdates` returns empty `[]` | The bot hasn't received any messages yet. Send it a message and try again. |
| Group messages don't show up in `getUpdates` | Turn off group privacy: in BotFather, send `/mybots`, select your bot, then Bot Settings › Group Privacy › Turn off. |
| `401 Unauthorized` | Bot Token is invalid or revoked. Generate a new one via `/token` in BotFather. |
| Test notification not delivered | Double-check the Chat ID. For groups/channels, make sure the bot has been added and has send permission. After updating the settings, use the **테스트** (Test) button in the channel list to retry. |

## Discord

### 1. Create a webhook

1. In your Discord server, go to **Server Settings** › **Integrations** › **Webhooks**.
2. Click **New Webhook**.
3. Give it a name (e.g., `EveryUp Alerts`) and select the **target channel**.
4. Click **Copy Webhook URL**. The URL looks like `https://discord.com/api/webhooks/1234567890/ABCdefGHIjklMNOpqrSTUvwxYZ`.

::: tip You don't need to be a server admin
The **Manage Webhooks** permission on a channel is enough to create a webhook there.
:::

### 2. Add the channel in EveryUp

1. On the **알림** (Alerts) screen, open the **알림 채널** (Channels) tab, click **채널 추가** (Add channel), and choose **Discord** as the type.
2. Enter a **채널 이름** (channel name) and paste the **Webhook URL**.
3. Click **테스트 발송** (Send test) to confirm the message arrives, then click **추가** (Add).

### Troubleshooting

| Symptom | Cause & Fix |
|---------|-------------|
| `채널이 인증을 거부했습니다(HTTP 401)` (channel rejected the credentials) | The URL is incomplete or malformed. Paste the full URL starting with `https://discord.com/api/webhooks/`. |
| `채널 주소를 찾을 수 없습니다(HTTP 404)` (channel address not found) | The webhook was deleted. Create a new one under Server Settings › Integrations › Webhooks and update the URL in EveryUp. |
| `discord.com으로 시작하는 Discord Webhook URL을 입력하세요` (enter a Discord webhook URL) | EveryUp only accepts official Discord HTTPS Webhook URLs on allowed Discord domains. |
| `채널이 요청이 많다며 거부했습니다(HTTP 429)` (too many requests) | Discord enforces per-webhook rate limits. This is temporary, and EveryUp retries automatically. |

## Slack

### 1. Create a Slack app

1. On the [Slack app management page](https://api.slack.com/apps), click **Create New App**.
2. Choose **From scratch**, give it a name (e.g., `EveryUp Alerts`), and select your workspace.
3. Click **Create App**.

### 2. Turn on Incoming Webhooks

1. In your app's settings, navigate to **Incoming Webhooks** in the left sidebar.
2. Toggle **Activate Incoming Webhooks** to **On**.
3. Click **Add New Webhook to Workspace** at the bottom of the page.
4. Select the **channel** where you want alerts to appear and click **Allow**.
5. Copy the **Webhook URL** that appears. It looks like `https://hooks.slack.com/services/T.../B.../xxxx...`.

::: tip One webhook per channel
One Slack app can have several webhooks, each posting to a different channel. No permissions are needed beyond the initial app installation.
:::

### 3. Add the channel in EveryUp

1. On the **알림** (Alerts) screen, open the **알림 채널** (Channels) tab, click **채널 추가** (Add channel), and choose **Slack** as the type.
2. Enter a **채널 이름** (channel name) and paste the **Webhook URL**.
3. Click **테스트 발송** (Send test) to confirm the message arrives, then click **추가** (Add).

### Troubleshooting

| Symptom | Cause & Fix |
|---------|-------------|
| `채널 주소를 찾을 수 없습니다(HTTP 404)` (channel address not found) | The webhook URL is wrong, or the app or channel was deleted. Re-create the webhook for the right channel in your Slack app settings. |
| Test notification not received | Make sure the bot hasn't been removed from the channel. Check the channel's **Integrations** tab. |
| `hooks.slack.com으로 시작하는 Slack Webhook URL을 입력하세요` (enter a Slack webhook URL) | EveryUp only accepts official Slack HTTPS Webhook URLs on `hooks.slack.com`. |

## Webhook

EveryUp `POST`s a fixed-shape JSON body to your URL for every alert. Use it to hand alerts to automation tools
such as n8n or Zapier, or to your own service.

### Add the channel in EveryUp

1. On the **알림** (Alerts) screen, open the **알림 채널** (Channels) tab, click **채널 추가** (Add channel), and choose **Webhook** as the type.
2. Enter a **채널 이름** (channel name) and the receiving **URL**.
3. If the receiver needs authentication, expand **인증 헤더** (Authentication header) and fill in **헤더 이름** (header name, e.g. `Authorization`) and **헤더 값** (header value, e.g. `Bearer …`).
4. Click **테스트 발송** (Send test) to confirm the request arrives, then click **추가** (Add).

The URL and the header value are stored as secrets and masked in the list and the edit form. Any `2xx` response is
a success. Each request must finish within 10 seconds, and a failed alert is tried up to three times in total.

::: warning Internal addresses are refused by default
URLs that point at `localhost`, private networks (`10.x`, `192.168.x`, …), link-local, or cloud metadata addresses are
refused both when saving and when sending, the same protection uptime monitors use. To use a webhook, SMTP relay, or
ntfy server on an internal network, set `EVERYUP_ALLOW_PRIVATE_NETWORKS=true` on Web
([Checking internal addresses](./uptime-monitors#private-addresses)). Link-local and cloud metadata addresses stay refused.
:::

### Payload {#webhook-payload}

While `version` is `1`, field names and meanings do not change. Fields may be added, so ignore fields you don't know.

```json
{
  "version": 1,
  "event": "alert",
  "status": "firing",
  "alertType": "endpoint",
  "severity": "critical",
  "title": "[심각] prod-server / api-server",
  "message": "응답 시간이 1520ms입니다",
  "ruleId": "6f1c…",
  "target": { "type": "service", "id": "svc-1", "name": "api-server" },
  "metric": "response_time",
  "value": 1520,
  "threshold": 1000,
  "time": "2026-11-30T09:00:00Z",
  "url": "https://monitor.example.com/uptime/svc-1"
}
```

| Field | Meaning |
| --- | --- |
| `event` | `alert`, or `test` for the channel form's test send |
| `status` | `firing`, `resolved` (recovery), or `acknowledged` (the [acknowledgement notice](#acknowledge)) |
| `alertType` | `endpoint` (uptime), `resource` (infrastructure), `log`, `api_request`, `otel_metric`, `system`, `test` |
| `severity` | `critical`, `warning`, `info` (recoveries are `info`) |
| `target` | What the alert is about. `type` is `service`, `host`, `database`, or `system`. |
| `metric`, `value`, `threshold` | Metric name, current value, and threshold for metric rules |
| `logLevel`, `metadata` | Level and extra details for log and API request alerts |
| `startedAt` | Recoveries only: when the problem began. `time` minus this is how long it lasted. |
| `url` | The EveryUp page for the [outage or the target](#message-links). Present only when [`EVERYUP_PUBLIC_URL`](./quickstart#public-url) is set. |
| `ackUrl` | The page that [acknowledges](#acknowledge) this outage (login required). Present only when there is something to acknowledge and `EVERYUP_PUBLIC_URL` is set. |
| `note` | Which send this is in a [repeat](#repeat) series: `최초` (first), `반복 2/6` (repeat 2 of 6), `확인 알림` (acknowledgement notice) |

## Email (SMTP) {#email}

Sends alert mail through an SMTP account you already have (a company mail server, Gmail, Amazon SES, …). Each mail
carries plain text and a simple HTML version.

1. In **채널 추가** (Add channel), choose **이메일** (Email) as the type.
2. Enter the **SMTP 서버** (SMTP server, e.g. `smtp.gmail.com`), **보내는 주소** (From), and **받는 주소** (To). Separate several recipients with commas.
3. If the server requires a login, fill in **사용자 이름** (username) and **비밀번호** (password). Gmail needs an app password, not the account password.
4. The default connection is **STARTTLS · port 587**. Expand **연결 보안** (Connection security) to change it.
5. Click **테스트 발송** (Send test) to confirm the mail arrives, then click **추가** (Add).

| Connection security | Default port | Notes |
| --- | --- | --- |
| STARTTLS | 587 | Connects in plain text, then upgrades to TLS. Nothing is sent if the server doesn't offer STARTTLS. |
| TLS | 465 | Encrypted from the start. |
| 암호화 안 함 (No encryption) | 587 | A password is not allowed. Only for relays that accept mail without authentication. |

The password is stored as a secret and masked. One SMTP conversation must finish within 20 seconds, and a slow mail
server never delays alerts to other channels. Like webhooks, SMTP relays on internal addresses are accepted only with `EVERYUP_ALLOW_PRIVATE_NETWORKS=true`.

## ntfy

Get push notifications on your phone or desktop with the [ntfy](https://ntfy.sh) app.

1. Subscribe to a topic in the ntfy app. Anyone who knows a topic name on `ntfy.sh` can subscribe to it, so pick one that is hard to guess.
2. In **채널 추가** (Add channel), choose **ntfy** and enter the **토픽** (topic): letters, digits, `-`, and `_`, up to 64 characters.
3. For a self-hosted ntfy server, enter its address in **서버** (Server). Empty means `https://ntfy.sh`.
4. If the server uses access control, enter an **Access Token** (`tk_…`). The token is stored as a secret and masked.
5. Click **테스트 발송** (Send test) to confirm the notification arrives, then click **추가** (Add).

Priority follows severity: **심각** (critical) is 5 (max), **경고** (warning) is 4 (high), everything else and recoveries are 3 (default).
With [`EVERYUP_PUBLIC_URL`](./quickstart#public-url) set, tapping the notification opens the matching EveryUp page.

## Alert message {#message}

Alerts carry the same title, sentence, criterion, time, and links in every channel. The text is Korean:

```
[심각] docker-host / orders-api
최근 5분의 오류율이 12.0%입니다

기준: 5% 초과
시각: 2026-12-25 11:20:03 KST
EveryUp에서 보기: https://monitor.example.com/incidents/b-7
확인 처리: https://monitor.example.com/incidents/b-7?ack=1
```

This one reads: “[Critical] docker-host / orders-api. The error rate over the last 5 minutes is 12.0%. Criterion: over 5%.”

A recovery also says how long it lasted (`지속 시간`, here 12 minutes):

```
[복구] docker-host / orders-api
오류율이 정상으로 돌아왔습니다(1.2%)

기준: 5% 초과
지속 시간: 12분
시각: 2026-12-25 11:32:03 KST
EveryUp에서 보기: https://monitor.example.com/incidents/b-7
```

- The title starts with `심각` (critical), `경고` (warning), `정보` (info), `복구` (recovered), `error 로그` or `warn 로그` (error or warn log), followed by `server / target` as on the screens.
- A rule's own **알림 메시지** (Alert message) replaces the sentence only. You can use the variables listed under the field. In a **체크 실패** (Check failure) rule, `{value}` is the status code, or the failure reason when there was no response.
- The links **EveryUp에서 보기** (Open in EveryUp) and **확인 처리** (Acknowledge) need [`EVERYUP_PUBLIC_URL`](./quickstart#public-url). The second one appears only when there is an [outage to acknowledge](#acknowledge).
- A long log is cut to the length the channel accepts and ends with `…`. Email and the [webhook](#webhook-payload) carry all of it.
- A log's metadata goes to the webhook only.

### Open in EveryUp {#message-links}

| Alert | Opens |
| --- | --- |
| Infrastructure and API request rules (error rate, p95 and p99 response time) | The outage: since when, the cause, and the alerts sent, with the infrastructure or API request trend |
| Uptime rules | The monitor |
| Recovery of an uptime **체크 실패** (Check failure) rule | The outage that ended, with the [before and after comparison](#acknowledge), the response time, and the alerts sent |
| Container outage | The container |
| DB needs attention | The [DB tab](./databases) with that database selected |
| Log | The app's logs, filtered to the level that alerted |
| API status code, metric | The app's API requests or metrics |

Log, API status code, metric, and DB-needs-attention alerts open on a [time range](./monitoring-setup#time-range) that includes the moment of the alert.

## Managing channels

![The alert channel list. Four channels, Ops Telegram, #alerts Discord, #incidents Slack and #backoffice Slack, are on, each with its 7-day sent and failed counts, linked rules, last delivery time and 테스트 (Test) button.](/images/guide/notification-channels-light.webp){.only-light width=969 height=451}
![The alert channel list. Four channels, Ops Telegram, #alerts Discord, #incidents Slack and #backoffice Slack, are on, each with its 7-day sent and failed counts, linked rules, last delivery time and 테스트 (Test) button.](/images/guide/notification-channels-dark.webp){.only-dark width=969 height=451}

- Send a test notification with **테스트 발송** (Send test) before adding a channel, or with the **테스트** (Test) button in the channel list afterwards.
- To pause a channel without deleting it, turn it off with its toggle in the channel list.

## Alert rules {#rules}

An alert is sent when an enabled rule's condition is met. Two rules are on from the start, so once you connect a
server and add one channel, alerts arrive without creating a rule:

- **서버 데이터 수신 끊김** (No data from server): nothing has arrived from a server's Collector for 5 minutes. [Details](#no-report)
- **컨테이너 장애** (Container down): a running container stopped, fails its health check, or keeps restarting. [Details](#container-down)

Outages of an uptime monitor are sent by [the monitor's own rule](./uptime-monitors#alerts), created along with it.

To be alerted on other conditions, open the **알림 규칙** (Alert rules) tab on the **알림** (Alerts) screen, click
**규칙 추가** (Add rule), and fill in three steps:

1. **대상** (Target): pick a **유형** (type) and a **지표** (metric), and name the rule in
   **규칙 이름** (rule name). Leaving **대상** empty applies the rule to every target of that type.
   The **API 요청** (API requests) type requires a target.
2. **조건** (Condition): set the **연산자** (operator) and **임계값** (threshold). Click
   **권장값 채우기** (Fill recommended) to use the type’s recommended values.
3. **알림** (Notify): set the **심각도** (severity) and choose the **알림 채널** (channels). Several
   channels all receive the alert; choosing none sends it to every enabled channel.

| Type | Metrics | Example |
| --- | --- | --- |
| **업타임** (Uptime) | 체크 실패 (check failure), 응답 시간 (response time), 인증서 남은 기간 (certificate days left), 컨테이너 장애 (container down) | A container or [uptime monitor](./uptime-monitors) stops responding, or an HTTPS certificate is about to expire. |
| **API 요청** (API requests) | 오류율 (error rate), 응답 시간 p95, 응답 시간 p99 (p95/p99 response time) | An app's error rate crosses a threshold. |
| **로그** (Logs) | 로그 레벨 (log level), API 상태 코드 (API status code) | An `error` log arrives. |
| **메트릭** (Metrics) | The name of an OpenTelemetry metric your app sends | `jvm.memory.used` crosses a threshold. |
| **인프라** (Infrastructure) | CPU, 메모리 (memory), 디스크 (disk), 디스크 남은 시간 (time until the disk is full), 수신 끊김 (no data), DB 확인 필요 (DB needs attention) | Disk usage goes above 90%, a disk will be full within a day, a server stops sending data, or queries are blocked in a database. |

Five infrastructure rules (**CPU 사용률 높음** (High CPU usage), **메모리 사용률 높음** (High memory usage), **디스크 공간 부족** (Low disk space), **디스크가 곧 가득 참** (Disk full soon), **DB 확인 필요** (DB needs attention)) and the uptime rule
**인증서 만료 14일 이내** (Certificate expires within 14 days) exist from the start but are turned off.
Turn them on with their toggles in the rule list if you want them. For the certificate rule, see
[Certificate expiry alerts](./uptime-monitors#cert-expiry).

### No data from server {#no-report}

The rule alerts once when the set time has passed since the last report of a Docker Collector or an OpenTelemetry
Collector, and sends a recovery when it reports again. The time starts at 5 minutes; change it to 2-60 minutes in the rule's
**수신이 없는 시간 (분)** (Minutes without data). Leaving **대상** (Target) empty covers every server, including ones added later.

- Servers that never reported, and servers that were deleted or disconnected, do not alert.
- Time while EveryUp was not running is not counted. After a restart, the count starts from that moment.
- Nothing is sent during a [maintenance window](./maintenance-windows) that silences alerts. If the server still does not
  report for the set time after the window, the alert goes out.
- Logs, API requests, or metrics from an app stopping is not covered.
- If a server has both Collectors, each is judged separately. The message ends with the Collector's name.

The server screen changes to **확인 필요** (Needs attention) earlier, after 2 minutes without a report.

### Container down {#container-down}

The rule alerts once when a container shown as **장애** (Down) on screen stays that way for 3 checks in a row, and sends a
recovery when it is healthy again. You can change the count in the rule. It does not apply to uptime monitors. A container is down
in any of these cases, and the screens use the same names:

| Down | How it is judged | Example of the reason in the alert |
| --- | --- | --- |
| **종료됨** (Exited) | The container is not running. | `Exited (137) About a minute ago (OOMKilled)` |
| **healthcheck 실패** (Failing health check) | The `HEALTHCHECK` set in the image or in Compose fails and Docker marks the container `unhealthy`. It counts as healthy during `start_period`. | `Up 8 minutes (unhealthy)` |
| **재시작 반복** (Restart loop) | In 15 minutes, at least 3 checks saw the restart count rise. Only restarts by the restart policy count. | `컨테이너가 재시작을 반복합니다(15분 동안 6번)` (keeps restarting, 6 times in 15 minutes) |
| **비정상** (Abnormal) | Any other state that is not running, such as paused (`Paused`) or created but never started (`Created`). | `Up 8 minutes (Paused)` |

- `(OOMKilled)` at the end of the reason means the container ran out of memory. Exit code 137 alone does not tell it from `docker kill`. It is missing when Docker itself did not record the out-of-memory kill.
- After a restart loop stops, the recovery follows within 15 minutes. Recreating the container or running `docker restart` starts the count
  over, so the next check sends the recovery.
- If a container that alerted ends with exit code 0, the message is `컨테이너가 정상 종료됐습니다(종료 코드 0)` (exited normally with code 0) instead of a recovery.
- Failing health checks and `(OOMKilled)` need a Docker Collector version that has this feature. After you upgrade Web,
  [upgrade the Docker Collector](./upgrade-uninstall#upgrade-bundle) too.

These do not alert:

- Containers that have never been healthy since they were first connected or started, or that stopped before the rule was created
- Containers that ended with exit code 0 (`Exited (0)`), such as a migration that finished its job. A server program you
  stop by hand can also exit with 0; to be alerted on that too, create a **체크 실패** (Check failure) rule for that container.
- Containers that are gone from the list (removed)
- Containers that an enabled **체크 실패** rule already judges. A container rule with an empty **대상** skips them so
  that one outage does not alert twice.

### Uptime rule targets

For check failure and response time rules, leaving **대상** (Target) empty applies the rule to every uptime monitor and container; picking one monitor or container
applies it to that target only. A check failure rule looks only at whether the check passed or failed; set how many failures in
a row alert in **연속 체크 횟수** (Consecutive checks). For containers without an HTTP check, it follows whether the container is
healthy. Containers that have not been checked yet are not evaluated.

### Duration of CPU, memory, and disk rules {#resource-duration}

The alert goes out with the first report that arrives once the set time has passed since the first report over the
threshold, whatever the report interval. One normal value in between starts the count over, and gaps of more than
2 minutes between reports are not counted. The alert carries the server name shown on screen.

With an empty **대상** (Target), the rule also judges the server EveryUp Web runs on, and those alerts name it `EveryUp 서버` (EveryUp server).
If a Collector is installed on that server too, two alerts can arrive for it: one as `EveryUp 서버` and one with the server's name.
Pick a single server as the rule's **대상** to get only one.

### Disk full soon {#disk-forecast}

The rule works out when a disk will be full if it keeps growing as fast as it has lately, and alerts when the time left is at or
under the limit. The limit is 24 hours; change it to 1-168 hours in the rule's **가득 찰 때까지 남은 시간** (Time until full).
Each disk is judged on its own, so one that fills quickly alerts even when another disk is fuller.

The title names the server, the disk, and the time left; the body gives the usage and how fast it grows:

> [경고] web-01: /data 디스크가 약 5시간 뒤 가득 찹니다
>
> 현재 사용률은 86.2%이고, 시간당 2.4GB씩 늘고 있습니다

(Warning, web-01: the /data disk will be full in about 5 hours. Usage is 86.2% and grows 2.4 GB an hour.)

- Usage over the last 6 hours is checked every 10 minutes. For the first hour and a half after you connect a server, nothing is judged.
- A disk under 60%, a disk that grew in one burst and stopped, and a disk whose logs are written and deleted in turn do not alert.
  If the deletes are more than 6 hours apart, an alert can still arrive while the disk grows.
- Each disk alerts once. The recovery follows when files are deleted, the disk is enlarged, or it stops growing. A nearly full disk
  (95% or more) does not count as recovered just because it stopped growing.

### DB needs attention {#db-attention}

Alerts when a [connected database](./databases) has needed attention for the set time. The criteria are the ones
[the screen uses](./databases#attention). The time is 2 minutes by default; set 1-60 minutes. The **대상** (Target) is every
database, every database on one server, or one database.

> [경고] db-primary-01 / orders-db
>
> 막힌 쿼리 2개, 3분째(막고 있는 사용자: batch) · 접속 수 96개(한도 100개)

(Warning, db-primary-01 / orders-db: 2 blocked queries for 3 minutes, blocked by user batch; 96 connections of a limit of 100.)

- Each database alerts once. Several reasons share one alert, and a change of reason does not send another. The recovery follows
  when none is left.
- The text of the queries is not in the alert. The link opens the DB tab at that time, where you can read them.
- **수집기가 응답하지 않음** (Collector not responding) is left to the [No data from server](#no-report) rule. Meanwhile, a
  database that already alerted does not count as recovered.

### Firing state in the rule list

Uptime, infrastructure, and API request rules show **발동 중** (Firing) from their first alert until the recovery, with the
elapsed time below. Log and metric rules are evaluated each time matching data arrives, so they never show
**발동 중**; the list shows only when they last fired.

Select **알림 규칙** (Alert rules) on a server, app, container, or monitor to see only the rules that apply to it,
including rules that cover every target.

### API request rule evaluation

Error-rate, p95, and p99 rules check the requests in the rule's **평가 구간** (evaluation window) **once a minute**.
Error-rate rules need at least 20 requests in that window; p95 and p99 rules need at least 20
requests with measured response times. With fewer requests, these rules do not send an alert
even if individual requests cross a threshold.

## Acknowledging an outage {#acknowledge}

**확인 처리** (Acknowledge) tells the team that someone has taken an open outage. Click **확인 처리** to the right of an
uptime monitor's title: your name and `12:41, EveryUp 화면` (“12:41, on the EveryUp screen”) then appear under **담당자** (Assignee), and the outage's [repeat alerts](#repeat) stop.
The **장애 이력** (Outage history) keeps who acknowledged it, when, and from where (the screen or an alert link); an outage that ended
without one reads `확인 처리 없이 복구` (recovered without acknowledgement). The overview's **살펴볼 서버** (Servers to check)
list shows `담당자 없음` (no one on it) or `담당자 <name>`. Acknowledge from the monitor page.

While an outage is open, a card at the top of the monitor page shows how long it has lasted and since when, its cause,
the last alert sent, and who is on it. Channels that could not be reached are listed under **알림** (Alerts). Select
**기록 N건 보기** (Show N records) for the full record: the start, each alert sent (channels and rule, plus channels that failed), repeat n, who acknowledged and
from where, the acknowledgement notice, and the recovery, one line each in time order. There is nothing to set up.

The lower half of the card, **장애 전후 비교** (Before and after the outage), shows how the same server's API error rate,
error logs, CPU, and memory changed once the checks began to fail. Only the data you have connected appears, and with
several apps it shows the one that got worst. Select a name to open that data for the same period.

Once the outage has ended, select it in the monitor's **장애 이력** (Outage history) to open the same comparison and its record.

- It compares the time before the last successful check with the same length of time after the first failed one. An outage
  opens only after enough failures in a row, so the first failure can be earlier than the start time on the card.
- Values appear two minutes after the first failure. For an outage longer than an hour, the first hour is compared.
  An outage that ends within two minutes is not compared.
- The values changed around the same time; that alone does not make any of them the cause.

![The Checkout API uptime monitor during an outage. The 확인 처리 (Acknowledge) button is to the right of the title, and the card below shows, side by side, the 6-minute duration and start time, the cause, the alert sent to Ops Telegram and #incidents Slack, and that no one is on it. The lower half compares the API error rate, error logs, CPU, and memory before and after the outage began.](/images/guide/incident-ack-light.webp){.only-light width=969 height=347}
![The Checkout API uptime monitor during an outage. The 확인 처리 (Acknowledge) button is to the right of the title, and the card below shows, side by side, the 6-minute duration and start time, the cause, the alert sent to Ops Telegram and #incidents Slack, and that no one is on it. The lower half compares the API error rate, error logs, CPU, and memory before and after the outage began.](/images/guide/incident-ack-dark.webp){.only-dark width=969 height=347}

- **Read-only accounts can acknowledge** ([Users and roles](./users-roles)).
  An acknowledgement made with an API token is recorded as `토큰 <name>` (token &lt;name&gt;).
- Only the person who acknowledged and admins see **확인 처리 취소** (Withdraw), which undoes the acknowledgement
  and restarts the repeats.
- An outage that has recovered cannot be acknowledged.

### The 확인 처리 link in alert messages

When [`EVERYUP_PUBLIC_URL`](./quickstart#public-url) is set, alerts about something that can be acknowledged carry a
**확인 처리** (Acknowledge) link: in Slack, Telegram, Discord, email, as an ntfy button, and as `ackUrl` in webhooks. The link is
`<public address>/incidents/<id>?ack=1` and **requires a login**. Signed in, one click acknowledges and opens the monitor (the outage page for infrastructure and API request rules);
signed out or with an expired session, you sign in and land back on the same link, which then acknowledges. The link
holds only the outage number, no token or signature, so a forwarded message lets nobody acknowledge without an EveryUp account.

Infrastructure and API request rule alerts carry the link too. CPU, memory, disk, and API request rules re-alert every cooldown while the breach lasts;
once acknowledged they **stay quiet until it recovers**. Log and metric rules have nothing to acknowledge and get no link.

### Acknowledgement notice

When someone acknowledges, each channel that got the alert receives `박지호 님이 장애를 확인 처리했습니다` (“Park Jiho acknowledged the outage”)
once, even when the rule does not repeat, its repeats are over, a maintenance window is on, or EveryUp restarted after the
alert. It is on by default; turn it off for all rules with **확인 처리한 사람을 채널에 알리기** (Tell the channels who acknowledged) under **환경 설정 › 모니터링** (Settings › Monitoring).
Repeats stop either way.

## Repeat alerts {#repeat}

An uptime rule and the **DB 확인 필요** (DB needs attention) rule alert once when an outage starts and stay quiet until it recovers. To keep alerting until someone
acknowledges, open the folded **반복 알림** (Repeat alerts) section in step 3 **알림** of the rule and turn on
**확인 처리할 때까지 다시 보내기** (Resend until acknowledged). It is off by default.

| Field | Default | Meaning |
| --- | --- | --- |
| **주기** (Interval) | 10 minutes | Resend once this long has passed since the last send (1 minute to 24 hours). |
| **최대 횟수** (Max count) | 6 | How many repeats at most. `0` repeats until recovery. |

The folded line reads `확인 처리할 때까지 10분마다, 최대 6회` (“every 10 minutes until acknowledged, at most 6”) or `끔` (off).
A repeat is the first message with `반복 알림 2/6, 아직 확인한 사람 없음` (“repeat alert 2/6, no one has acknowledged yet”) below it, sent to the same channels.
During an outage, **알림** (Alerts) on the monitor page reads `10분마다, 2/6회 발송` (“every 10 minutes, 2/6 sent”).

Repeats stop when any of these happens:

- someone acknowledges the outage
- the outage recovers
- the max count is reached
- the rule, or its repeat setting, is turned off
- a [maintenance window](./maintenance-windows) that silences alerts starts (if the outage is still there afterwards, it alerts again and the repeats start over)

**알림 › 발송 이력** (Delivery history) shows under each message which send it was and why repeats stopped. An alert sent to several channels is one row.
Click a row to open its outage. Alerts without an outage page, such as metric and container alerts, open their target at the time of the alert.

| Note | Meaning |
| --- | --- |
| `최초` | First alert of a rule that repeats |
| `반복 2/6` | Repeat 2 (of at most 6). The last one adds `, 최대 횟수 도달` (max count reached). |
| `박지호 님의 확인 처리로 반복 알림 중지 (1/6회 발송)` | Acknowledgement notice: stopped by Park Jiho's acknowledgement after repeat 1/6. With the notice turned off, or when another rule already told the same channels, this is added to the last send's note. |
| `복구되어 반복 알림 중지 (2/6회 발송)` | The recovery alert: stopped by recovery |
| `점검 시작으로 반복 알림 중지` | Stopped because a maintenance window that silences alerts started; added to the last send's note |
| `확인 알림` | Acknowledgement notice when the rule does not repeat or its repeats had already stopped |

Other rules do not repeat: CPU, memory, disk, and API request rules already re-alert every cooldown, the no-report
and disk-full-soon rules alert once, and log and metric rules send the same content at most once per window.

**Restarting or upgrading EveryUp** does not interrupt an ongoing outage. An outage that was already sent is not sent
again, its cooldown and acknowledgement carry over, and if it recovered in the meantime the recovery is sent. Only
the repeat count starts over. An uptime rule with repeats sends an outage that goes on afresh once the consecutive count is
met. An acknowledged outage is not.
