# Notifications

Alerts need two things: a **channel** to receive them (Telegram, Discord, Slack, a webhook, email, or ntfy) and an
[alert rule](#rules) that decides when to send them. A channel on its own sends nothing.

## Telegram

### 1. Create a bot with BotFather

1. Open Telegram and search for **@BotFather** (look for the blue verified checkmark).
2. Send `/newbot` to start the bot creation wizard.
3. Enter a **display name** for your bot (e.g., `EveryUp Alerts`).
4. Enter a **username**. It must be unique and end with `bot` (e.g., `everyup_alerts_bot`).
5. BotFather will respond with your **Bot Token**. Save it; you'll need it in EveryUp.

> **Example Token:** `123456789:ABCdefGHIjklMNOpqrSTUvwxYZ`

### 2. Get the Chat ID

The Chat ID tells EveryUp where to deliver messages. It works for private chats, groups, and channels.

#### Private Chat (1:1 with your bot)

1. Find your bot in Telegram and send it any message (e.g., `/start`).
2. In your browser, open:
   ```
   https://api.telegram.org/bot<YOUR_BOT_TOKEN>/getUpdates
   ```
3. Find `"chat":{"id": 123456789}` in the JSON. That number is your Chat ID.

#### Group Chat

1. Add your bot to the group.
2. Send any message in the group.
3. Visit the `getUpdates` URL above.
4. Find `"chat":{"id": -100123456789}`. Group IDs always start with `-100`.

#### Channel

1. Add your bot as an **Administrator** of the channel (with "Post Messages" permission).
2. Send a message in the channel.
3. Check `getUpdates`. The channel's Chat ID appears there, starting with `-100`.

### 3. Add the channel in EveryUp

1. On the **알림** (Alerts) screen, open the **알림 채널** (Channels) tab, click **채널 추가** (Add channel), and choose **Telegram** as the type.
2. Enter a **표시 이름** (display name), then paste the **Bot Token** and the Chat ID into **채팅 ID** (Chat ID).
3. Click **테스트 전송** (Send test) to confirm the message arrives, then click **추가** (Add). Sending a test does not save the channel.

### Troubleshooting

| Symptom | Cause & Fix |
|---------|-------------|
| `getUpdates` returns empty `[]` | The bot hasn't received any messages yet. Send it a message and try again. |
| Bot doesn't respond in a group | Enable group access: in BotFather, send `/mybots`, select your bot, then Bot Settings → Group Privacy → Turn off. |
| `401 Unauthorized` | Bot Token is invalid or revoked. Generate a new one via `/token` in BotFather. |
| Test notification not delivered | Double-check the Chat ID. For groups/channels, make sure the bot has been added and has send permission. After updating the settings, use the **테스트** (Test) button in the channel list to retry. |

## Discord

### 1. Create a webhook

1. In your Discord server, go to **Server Settings** → **Integrations** → **Webhooks**.
2. Click **New Webhook**.
3. Give it a name (e.g., `EveryUp Alerts`) and select the **target channel**.
4. Optionally upload a custom avatar.
5. Click **Copy Webhook URL** and save it.

> **Example URL:** `https://discord.com/api/webhooks/1234567890/ABCdefGHIjklMNOpqrSTUvwxYZ`

> **Tip:** You don't need server-wide admin rights; the **Manage Webhooks** permission on a channel is enough to create a webhook there.

### 2. Add the channel in EveryUp

1. On the **알림** (Alerts) screen, open the **알림 채널** (Channels) tab, click **채널 추가** (Add channel), and choose **Discord** as the type.
2. Enter a **표시 이름** (display name) and paste the **Webhook URL**.
3. Click **테스트 전송** (Send test) to confirm the message arrives, then click **추가** (Add).

### Troubleshooting

| Symptom | Cause & Fix |
|---------|-------------|
| `Invalid Webhook Token` error | The URL is incomplete or malformed. Paste the full URL starting with `https://discord.com/api/webhooks/`. |
| Test notification not received | The webhook may have been deleted. Verify it still exists under Server Settings → Integrations → Webhooks. |
| `404 Unknown Webhook` | Webhook was deleted. Create a new one and update the URL in EveryUp. |
| `Webhook URL must use HTTPS` or domain validation error | EveryUp only accepts official Discord HTTPS Webhook URLs on allowed Discord domains. |
| Rate limited | Discord enforces per-webhook rate limits. This is temporary, and EveryUp retries automatically. |

## Slack

### 1. Create a Slack app

1. Go to [https://api.slack.com/apps](https://api.slack.com/apps) and click **Create New App**.
2. Choose **From scratch**, give it a name (e.g., `EveryUp Alerts`), and select your workspace.
3. Click **Create App**.

### 2. Turn on Incoming Webhooks

1. In your app's settings, navigate to **Incoming Webhooks** in the left sidebar.
2. Toggle **Activate Incoming Webhooks** to **On**.
3. Click **Add New Webhook to Workspace** at the bottom of the page.
4. Select the **channel** where you want alerts to appear and click **Allow**.
5. Copy the **Webhook URL** that appears.

> **Example URL:** `https://hooks.slack.com/services/T.../B.../xxxx...`

> **Tip:** One Slack app can have several webhooks, each posting to a different channel. No permissions are needed beyond the initial app installation.

### 3. Add the channel in EveryUp

1. On the **알림** (Alerts) screen, open the **알림 채널** (Channels) tab, click **채널 추가** (Add channel), and choose **Slack** as the type.
2. Enter a **표시 이름** (display name) and paste the **Webhook URL**.
3. Click **테스트 전송** (Send test) to confirm the message arrives, then click **추가** (Add).

### Troubleshooting

| Symptom | Cause & Fix |
|---------|-------------|
| `404` or `invalid_payload` error | The Webhook URL is invalid or the app was uninstalled. Re-create the webhook from your Slack app settings. |
| Test notification not received | Make sure the bot hasn't been removed from the channel. Check the channel's **Integrations** tab. |
| `channel_not_found` | The target channel was deleted or renamed. Add a new webhook pointing to the correct channel. |
| `Webhook URL must use HTTPS` or domain validation error | EveryUp only accepts official Slack HTTPS Webhook URLs on `hooks.slack.com`. |
| Messages delayed | Slack may occasionally queue messages during high traffic. EveryUp will retry automatically with exponential backoff. |

## Webhook

EveryUp `POST`s a fixed-shape JSON body to your URL for every alert. Use it to hand alerts to automation tools
such as n8n or Zapier, or to your own service.

### Add the channel in EveryUp

1. On the **알림** (Alerts) screen, open the **알림 채널** (Channels) tab, click **채널 추가** (Add channel), and choose **Webhook** as the type.
2. Enter a **표시 이름** (display name) and the receiving **URL**.
3. If the receiver needs authentication, expand **비밀 헤더** (Secret header) and fill in **헤더 이름** (header name, e.g. `Authorization`) and **헤더 값** (header value, e.g. `Bearer …`).
4. Click **테스트 전송** (Send test) to confirm the request arrives, then click **추가** (Add).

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
  "title": "[심각] api-server",
  "message": "Response time 1520ms on api-server",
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
| `status` | `firing` or `resolved` (recovery) |
| `alertType` | `endpoint` (uptime), `resource` (infrastructure), `log`, `api_request`, `otel_metric`, `system`, `test` |
| `severity` | `critical`, `warning`, `info` (recoveries are `info`) |
| `target` | What the alert is about. `type` is `service`, `host`, or `system` |
| `metric`, `value`, `threshold` | Metric name, current value, and threshold for metric rules |
| `logLevel`, `metadata` | Level and extra details for log and API request alerts |
| `url` | The EveryUp page for the target. Present only when [`EVERYUP_PUBLIC_URL`](./quickstart#public-url) is set |

## Email (SMTP)

Sends alert mail through an SMTP account you already have (a company mail server, Gmail, Amazon SES, …). Each mail
carries plain text and a simple HTML version.

1. In **채널 추가** (Add channel), choose **이메일** (Email) as the type.
2. Enter the **SMTP 서버** (SMTP server, e.g. `smtp.gmail.com`), **보내는 주소** (From), and **받는 주소** (To). Separate several recipients with commas.
3. If the server requires a login, fill in **사용자 이름** (username) and **비밀번호** (password). Gmail needs an app password, not the account password.
4. The default connection is **STARTTLS · port 587**. Expand **연결 보안** (Connection security) to change it.
5. Click **테스트 전송** (Send test) to confirm the mail arrives, then click **추가** (Add).

| Connection security | Default port | Notes |
| --- | --- | --- |
| STARTTLS | 587 | Connects in plain text, then upgrades to TLS. Nothing is sent if the server doesn't offer STARTTLS |
| TLS | 465 | Encrypted from the start |
| 암호화 안 함 (No encryption) | 587 | A password is not allowed. Only for relays that accept mail without authentication |

The password is stored as a secret and masked. One SMTP conversation must finish within 20 seconds, and a slow mail
server never delays alerts to other channels. Like webhooks, SMTP relays on internal addresses are accepted only with `EVERYUP_ALLOW_PRIVATE_NETWORKS=true`.

## ntfy

Get push notifications on your phone or desktop with the [ntfy](https://ntfy.sh) app.

1. Subscribe to a topic in the ntfy app. Anyone who knows a topic name on `ntfy.sh` can subscribe to it, so pick one that is hard to guess.
2. In **채널 추가** (Add channel), choose **ntfy** and enter the **토픽** (topic): letters, digits, `-`, and `_`, up to 64 characters.
3. For a self-hosted ntfy server, enter its address in **서버** (Server). Empty means `https://ntfy.sh`.
4. If the server uses access control, enter an **접근 토큰** (access token, `tk_…`). The token is stored as a secret and masked.
5. Click **테스트 전송** (Send test) to confirm the notification arrives, then click **추가** (Add).

Priority follows severity: **심각** (critical) is 5 (max), **경고** (warning) is 4 (high), everything else and recoveries are 3 (default).
With [`EVERYUP_PUBLIC_URL`](./quickstart#public-url) set, tapping the notification opens the matching EveryUp page.

## Managing channels

- Send a test notification with **테스트 전송** (Send test) before adding a channel, or with the **테스트** (Test) button in the channel list afterwards.
- To pause a channel without deleting it, turn it off with its toggle in the channel list.

## Alert rules {#rules}

Every alert, including service outages, is sent only when an enabled rule's condition is met. On the
**알림** (Alerts) screen, open the **알림 규칙** (Alert rules) tab, click **규칙 추가** (Add rule), and fill in
three steps:

1. **대상** (Target): pick a **카테고리** (category) and a **지표** (metric), and name the rule in
   **규칙 이름** (rule name). Leaving **대상** empty applies the rule to every target in the category.
   The **API 요청** (API requests) category requires a service.
2. **조건** (Condition): pick a **프리셋** (preset), or set an operator and threshold under
   **직접 설정** (custom).
3. **알림** (Notify): set the **심각도** (severity) and choose the **알림 채널** (channels). Several
   channels all receive the alert; choosing none sends it to every enabled channel.

| Category | Metrics | Example |
| --- | --- | --- |
| **업타임** (Uptime) | HTTP 상태 (HTTP status), 응답 시간 (response time), 인증서 남은 기간 (certificate days left) | A container or [uptime monitor](./uptime-monitors) stops responding, or an HTTPS certificate is about to expire |
| **API 요청** (API requests) | 오류율 (error rate), 응답 시간 p95, 응답 시간 p99 (p95/p99 response time) | A service's error rate crosses a threshold |
| **로그** (Logs) | 로그 레벨 (log level), API 상태 코드 (API status code) | An ERROR log arrives |
| **메트릭** (Metrics) | The name of an OpenTelemetry metric your app sends | `jvm.memory.used` crosses a threshold |
| **인프라** (Infrastructure) | CPU, 메모리 (memory), 디스크 (disk) | Disk usage goes above 90% |

Three infrastructure rules (**CPU 사용률 높음** (High CPU usage), **메모리 사용률 높음** (High memory usage), **디스크 공간 부족** (Low disk space)) and the uptime rule
**인증서 만료 14일 이내** (Certificate expires within 14 days) exist from the start but are turned off.
Turn them on with their toggles in the rule list if you want them. For the certificate rule, see
[Certificate expiry alerts](./uptime-monitors#cert-expiry).

### API request rule evaluation

Error-rate, p95, and p99 rules evaluate the configured recent time window **once a minute**.
Error-rate rules need at least 20 requests in that window; p95 and p99 rules need at least 20
requests with measured response times. With fewer requests, these rules do not send an alert
even if individual requests cross a threshold. This cadence applies only to API request rules;
uptime, log, and infrastructure rules use different evaluation paths.
