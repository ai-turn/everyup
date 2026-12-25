# Decide before you connect servers

These choices are hard to change later: some mean editing every server, others cannot be undone. Make them before you
connect real servers. Most go into the `.env` file you created in the [Quick Start](./quickstart).

```bash
# .env
EVERYUP_PUBLIC_URL=https://everyup.example.com
EVERYUP_ENCRYPTION_KEY=<output of openssl rand -hex 32>
EVERYUP_TRUSTED_PROXIES=172.18.0.0/16
EVERYUP_RETENTION_LOGS=7d
EVERYUP_RETENTION_APIREQUESTSDAYS=7
EVERYUP_RETENTION_SPANSDAYS=3
EVERYUP_RETENTION_OTELMETRICSDAYS=3
```

If Web is already running, run `docker compose up -d` again after editing. It recreates the container with the new values.

## Encryption key and where to keep it {#encryption-key}

- **Decide**: set `EVERYUP_ENCRYPTION_KEY` to the output of `openssl rand -hex 32`, and store the same value somewhere outside
  the dashboard server, such as a password manager.
- **Why first**: if you switch to a different key later, Web can no longer read the notification channel secrets and API
  keys it already stored.

If you already started without a key, do not create a new one; carry over the generated key. This command shows it:

```bash
docker compose exec everyup cat /app/data/.encryption_key
```

## Public address and HTTPS {#public-address}

- **Decide**: pick a domain that will not change, put HTTPS in front with a [reverse proxy](./reverse-proxy), and set that
  address as `EVERYUP_PUBLIC_URL`.
- **Why first**: the address goes into the Collector and app configuration on every server, so changing it means editing each
  one. Over plain HTTP, passwords and API keys travel unencrypted.

## Trusted proxies {#trusted-proxies}

- **Decide**: if you use a reverse proxy, set its IP or range in `EVERYUP_TRUSTED_PROXIES`. Otherwise leave it out.
- **Why first**: without it, the audit log records the proxy's address for everyone, and one person's wrong passwords lock
  everyone out. Records already written cannot be corrected.

## Pinned image version {#image-version}

- **Decide**: in `docker-compose.yml`, replace `latest` in `image` with a version number from the
  [releases](https://github.com/ai-turn/everyup/releases) (for example `aiturn/everyup:1.8.0`).
- **Why first**: with `latest`, pulling the image upgrades Web whether or not you are ready, and it is hard to tell which
  version to go back to.

## Retention per signal {#retention}

- **Decide**: start with the values below and extend them after watching disk usage for a few days. Keep at least 50 GB free.
- **Why first**: shortening retention after data has piled up deletes the records but does not shrink the database file.

| Signal | Environment variable | Default | Recommended | Reason |
| --- | --- | --- | --- | --- |
| Logs | `EVERYUP_RETENTION_LOGS` | `3d` | `7d` | You can still look into a Friday night problem the following week. |
| API requests | `EVERYUP_RETENTION_APIREQUESTSDAYS` | `14` | `7` | Grows with the number of requests. |
| Traces | `EVERYUP_RETENTION_SPANSDAYS` | `7` | `3` | Takes the most space for busy apps. |
| App metrics | `EVERYUP_RETENTION_OTELMETRICSDAYS` | `7` | `3` | Grows with the number of time series. |

The other signals can keep their defaults. See [Retention](../reference/web#retention) for the full list.

## Backup schedule and location {#backup}

- **Decide**: [back up](./backup-restore#schedule) once a day and move the files to another server or storage. Try a
  [restore](./backup-restore#restore) once before you connect anything.
- **Why first**: losing the volume loses every account, alert rule, and record, and without a backup they cannot be recovered.

## Time zone {#time-zone}

- **Decide**: do not set `TZ` on the Web or Docker Collector container; keep the default, UTC. The screens show times in the
  browser's time zone.
- **Why first**: when stored times mix time zones, ongoing outages and charts no longer match what happened, and records
  already stored do not change.

## Infrastructure rules to turn on {#infra-rules}

- **Decide**: on the **알림 규칙** (Alert rules) tab of the **알림** (Notifications) screen, turn on **CPU 사용률 높음** (High CPU usage),
  **메모리 사용률 높음** (High memory usage), and **디스크 공간 부족** (Low disk space), and connect a
  [notification channel](./notifications).
- **Why first**: these rules start turned off, so until you turn them on, a full disk sends no alert.
