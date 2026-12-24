---
outline: [2, 3]
pageClass: reference-page
---

# Web configuration

EveryUp Web is the dashboard and API server. It stores monitoring history,
manages users, receives Docker Collector and OTLP data, and sends notifications
based on the alert rules you configure.

## Install {#install}

Run the dashboard without cloning the repository:

```bash
mkdir everyup && cd everyup
curl -O \
https://raw.githubusercontent.com/ai-turn/everyup/main/web/docker-compose.yml
docker compose up -d
```

Open `http://<dashboard server IP>:3001` (or `http://localhost:3001` on the same machine) in a browser and create the first admin account. This Compose
file runs Web only; install the Docker Collector on each Docker host you want to
monitor as described in the [Quick Start](../guide/quickstart#docker).

## Environment variables {#env}

Web runs with working defaults and needs no env vars for a basic setup. The ones
below matter for production, networking, and automation. Precedence is env var >
value changed on the **환경 설정** (Settings) screen > `config.json` > default.

You can also change the retention of uptime check records, logs, and the audit log, the consecutive failure
count, and the collection interval of the EveryUp host on the **환경 설정** (Settings) screen. Retention of host metrics,
API requests, traces, bodies, and OTLP metrics is not on the screen; set it with [environment variables](#retention) or
`config.json`. Changes made on the screen are saved in the
database, so they survive the container being recreated during an upgrade. An item set by an environment
variable is marked `환경변수로 정함` (Set by environment variable) and cannot be changed on the screen. Changing it through the
API lasts only until the next restart. If you mount your own `config.json`, a value changed on the screen is used even if you later edit
that item in the file.

Up to v1.7.0, the changes were saved inside the container and were lost when it was recreated. If you are upgrading from
v1.7.0 or earlier, [write the values down before you upgrade](../guide/upgrade-uninstall#keep-settings).

### How to set them {#how-to-set}

The [Quick Start](../guide/quickstart) Compose file passes only `EVERYUP_PUBLIC_URL` into the
container. Add any other variable under `environment:` in `docker-compose.yml`, then recreate the
container with `docker compose up -d`.

```yaml
services:
  everyup:
    environment:
      EVERYUP_PUBLIC_URL: ${EVERYUP_PUBLIC_URL:-}
      EVERYUP_ENCRYPTION_KEY: ${EVERYUP_ENCRYPTION_KEY}
      EVERYUP_RETENTION_LOGS: 7d
```

Keep secrets in `.env` in the same directory and reference them with `${…}` so they stay out of
the Compose file.

```bash
# .env
EVERYUP_ENCRYPTION_KEY=<output of openssl rand -hex 32>
```

### Server

- **`EVERYUP_PUBLIC_URL`**\
  External address users and monitored servers use to reach Web. Used in invite and password reset links (without it, the address the admin has open), the target and acknowledge links in alert messages, Docker installation commands, direct OTLP setup, and infrastructure Collector configuration. Must be an absolute http(s) URL without credentials, query, or fragment.
- **`EVERYUP_SERVER_HOST`** · default `0.0.0.0`\
  Bind address
- **`EVERYUP_SERVER_PORT`** · default `3001`\
  Dashboard/API port
- **`EVERYUP_SERVER_MODE`** · default `production`\
  Keep `production` in production. `development` does not block weak admin passwords or a CORS `*` origin.
- **`EVERYUP_SERVER_ALLOWORIGINS`**\
  CORS allowed origins. Set this when the frontend is served from another domain (e.g. `https://app.example.com`).
- **`EVERYUP_TRUSTED_PROXIES`**\
  IPs or CIDRs (comma-separated) of the reverse proxies trusted to report the client IP. If empty, client IP headers are ignored. Examples are in [Reverse proxy](../guide/reverse-proxy.md).
- **`EVERYUP_PROXY_HEADER`** · default `X-Forwarded-For`\
  The header a trusted proxy puts the client IP in (`X-Forwarded-For` or `X-Real-IP`)
- **`EVERYUP_DATABASE_PATH`** · default `./data/monitoring.db`\
  SQLite file path (the Docker image persists `/app/data`)

### Security and accounts

- **`EVERYUP_ENCRYPTION_KEY`** · default auto-generated\
  64-char hex (32 bytes) AES key for secrets (Docker Collector API keys, notification channels, monitor request headers). **Set this in production**; otherwise a key is generated into the data directory and a database restore alone cannot decrypt secrets ([Backup and restore](../guide/backup-restore)). On an existing installation, do not generate a new key: set this to the value in `.encryption_key` in the data directory (next to the database file at `EVERYUP_DATABASE_PATH`; `/app/data` in the Docker image). With a different key, Web cannot read the secrets it already stored.
- **`EVERYUP_ADMIN_USERNAME`**\
  Create an admin account with this name on startup without the setup UI (headless provisioning).
  If the account already exists, its password is reset to `EVERYUP_ADMIN_PASSWORD` on every startup, and it
  becomes an active, unlocked admin again (admin recovery, [Users and roles](../guide/users-roles)).
- **`EVERYUP_ADMIN_PASSWORD`**\
  Required with `EVERYUP_ADMIN_USERNAME`. In `production` mode (the default), Web refuses to start
  if it is shorter than 8 characters or is `admin`, `password`, or `changeme`.

### Retention {#retention}

The value format depends on the variable name. Variables ending in `DAYS` take a whole number of
days (`14`); the other three take a unit suffix such as `7d`, `12h`, `30m`, or `1y`. Without a unit, the
value is read as days.

Expired data is deleted every day at midnight. Midnight follows the container's time zone (`TZ`), which is UTC by default.
When you shorten a retention period, older data is deleted at the next midnight and cannot be recovered.

- **`EVERYUP_RETENTION_METRICS`** · default `7d`\
  Uptime check records. Despite its name, this does not apply to metrics; their retention is
  `SYSTEMMETRICS` and `OTELMETRICSDAYS` below.
- **`EVERYUP_RETENTION_LOGS`** · default `3d`\
  Logs
- **`EVERYUP_RETENTION_SYSTEMMETRICS`** · default `7d`\
  Host metrics
- **`EVERYUP_RETENTION_APIREQUESTSDAYS`** · default `14`\
  API requests (days)
- **`EVERYUP_RETENTION_SPANSDAYS`** · default `7`\
  Traces (days)
- **`EVERYUP_RETENTION_BODYCAPTUREDAYS`** · default `7`\
  Captured request/response bodies (days). Expiry strips the bodies and keeps the traces.
- **`EVERYUP_RETENTION_AUDITDAYS`** · default `90`\
  Audit log (days). Settings offers 30, 90, and 180 days, and 1 year.
- **`EVERYUP_RETENTION_OTELMETRICSDAYS`** · default `7`\
  OTLP metrics (days)

Container status history is kept for 100 days, and this period cannot be changed. Container uptime and outage history are
calculated from it. The history of containers that no longer exist and of disconnected Docker environments is also
deleted after 100 days.

Expired data is deleted every day at midnight in the container's time zone (UTC by default) and cannot be recovered. To
keep it longer, take a [backup](../guide/backup-restore). The database file does not shrink; new records reuse the freed
space.

### Alerts

- **`EVERYUP_ALERTS_CONSECUTIVEFAILURES`** · default `3`\
  Consecutive failures before a target is counted as down
- **`EVERYUP_ALERTS_LOGALERTCOOLDOWN`** · default `5`\
  Minimum minutes before the same log alert is sent again

### Internal addresses

- **`EVERYUP_ALLOW_PRIVATE_NETWORKS`** · default `false`\
  When `true`, uptime monitors (HTTP, TCP, ping) and the webhook, email (SMTP), and ntfy addresses
  of notification channels can use `localhost` and private network addresses. Link-local and cloud metadata addresses are always
  rejected. Telegram, Discord, and Slack accept only their official addresses regardless
  ([Checking internal addresses](../guide/uptime-monitors#private-addresses)).

### Web host metrics

These settings cover the host Web itself runs on. Collect other servers' resources through a Docker
Collector or a [directly connected standard OpenTelemetry Collector](../guide/monitoring-setup#direct-otel).

- **`EVERYUP_SYSTEM_ENABLED`** · default `true`\
  Collect host metrics
- **`EVERYUP_SYSTEM_COLLECTINTERVAL`** · default `5`\
  Collection interval (seconds). Without this variable, a value changed on the screen applies after Web restarts.
- **`EVERYUP_SYSTEM_STOREINTERVAL`** · default `60`\
  Storage interval (seconds)

## API overview {#api}

Default prefix: `/api/v1`.

| Area | Examples |
| --- | --- |
| Health and auth | `GET /health`<br>`POST /auth/login`<br>`GET /auth/me` |
| API tokens (admin login only) | `GET /api-tokens`<br>`POST /api-tokens`<br>`PUT /api-tokens/:id`<br>`DELETE /api-tokens/:id` |
| Monitoring | `GET /services`<br>`GET /hosts`<br>`GET /dashboard/timeline` |
| Logs and traces | `GET /logs`<br>`POST /otlp/v1/logs`<br>`POST /otlp/v1/traces` |
| Alerting | `GET /notifications`<br>`GET /alert-rules` |
| Docker Collector sync (`/agents` compatibility API) | `POST /agents/enroll`<br>`POST /agents/:agentId/services`<br>`POST /agents/:agentId/events`<br>`POST /agents/:agentId/metrics` |
| Servers | `GET /servers` (`?include=docker` adds servers with a Docker Collector)<br>`POST /servers/:id/merge`<br>`GET /same-host-dismissals` |
| Container detail | `GET /agents/services/all`<br>`GET /agents/:agentId/services/:key/history`<br>`GET /agents/:agentId/services/:key/uptime`<br>`GET /agents/:agentId/services/:key/logs`<br>`GET /agents/:agentId/services/:key/requests` |

Scripts and CI use the same API with an [API token](../guide/api-tokens) in an `Authorization: Bearer eu_…` header.

Each Docker Collector has its own API key for sync and OTLP export. The key is issued when you
create the installation command with **Docker Collector 설치** (Install Docker Collector), and the installer
delivers it to the target host directly. For a manual install, open the server and click **API Key 보기** (View API Key) in
the header's **Docker Collector 관리** (Manage Docker Collector, ⋮) menu to view it. Merging servers does not change the key. Keep this key in the Collector rather than configuring it in monitored apps.

[Directly connected apps](../guide/monitoring-setup#direct-otel) use their own API Key.
Apps sending through a Collector gateway without Docker discovery use a
[service-scoped bearer token](./collector#networking).
