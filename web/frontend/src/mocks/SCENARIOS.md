# Demo mock scenarios

Use the **데모 상태** selector in the Live Demo banner (mobile/tablet) or
sidebar (desktop) while `VITE_USE_MOCK=true`. The selected state persists for
the current browser session as you navigate.

| Scenario | URL | Purpose |
|---|---|---|
| `attention` (default) | 확인 필요 | Healthy and unhealthy services together, so the operator's next action is visible. |
| `normal` | 정상 운영 | Fresh collection and healthy service data; verifies the calm, no-action-needed state. |
| `empty` | 첫 시작 | A first-run workspace with no monitoring targets. |
| `partial-failure` | 부분 수집 실패 | Services and direct telemetry fail independently while the other overview regions remain visible and retryable. |

## Demo servers

Every direct target (uptime monitor, app, `otel-collector` infrastructure resource) belongs to one server. `empty` hides all of these servers. Status follows the server list rules (worst target: 장애 > 확인 필요 > 정상 > 대기, so 대기 only when every target is idle or there are none; a paused monitor is idle; infrastructure at 70% or more is 확인 필요, and so is an app, a container or a Docker Collector's total with an API error rate of 20% or more over at least 20 requests in the last 10 minutes). `/observed-services/request-counts` counts the same demo requests as the API card.

| ID | Name | Targets | attention, partial-failure | normal |
|---|---|---|---|---|
| `server_mock_edge_host_01` | edge-host-01 | infra `infra_mock_edge_01`; monitors `uptime_mock_store`, `uptime_mock_checkout`; apps `observed_mock_checkout` (logs, traces), `observed_mock_orders` (logs, traces, metrics) | 장애 (Checkout API 응답 없음), also orders-api API 오류율 41.1% and 메모리 72.8% | 정상 (CPU 47.6%, 메모리 58.4%) |
| `server_mock_db_primary_01` | db-primary-01 | infra `infra_mock_db_01`; app `observed_mock_catalog` (metrics); merged Docker Collector `agent_demo_05` (logs and metrics, containers `db/pgbouncer`, `db/backup-runner`); databases `db_mock_orders`, `db_mock_sessions` | 확인 필요 (메모리 84.6%) | 정상 (메모리 61.2%) |
| `server_mock_payments_api` | payments-api | monitor `uptime_mock_payments`; app `observed_mock_payments` (traces, logs) | 정상 | 정상 |
| `server_mock_inventory_api` | inventory-api | app `observed_mock_inventory` (logs, traces, metrics) | 정상 | 정상 |
| `server_mock_public_status` | Public status | monitor `uptime_mock_status` | 정상 | 정상 |
| `server_mock_batch_host_01` | batch-host-01 | infra `infra_mock_worker_01`; monitors `uptime_mock_database`, `uptime_mock_backup` (하트비트); apps `observed_mock_notifications` (logs, metrics), `observed_mock_billing` (logs, metrics) | 확인 필요 (CPU 76.1%) | 정상 (CPU 46.3%) |
| `server_mock_mail_relay` | Mail relay | monitor `uptime_mock_smtp` | 정상 | 정상 |
| `server_mock_staging_host_01` | staging-host-01 | infra `infra_mock_staging_01`; monitors `uptime_mock_docs`, `uptime_mock_redis` (paused); app `observed_mock_search` (logs, traces) | 정상 (the paused Redis TCP does not outweigh healthy targets) | 정상 |
| `server_mock_staging_empty` | staging-empty | none | 대기 (연결한 대상 없음) | 대기 |

Docker servers (ADR 0012): every Docker environment (`mockAgents`) is also a server with the same ID, listed only by `GET /servers?include=docker`. Its host metrics are the `everyup-agent` infrastructure resource with `serverId` = the agent ID, and its containers are `/agents/services/all` rows with that `agentId`.

| ID | Name | Docker Collector | attention, partial-failure | normal |
|---|---|---|---|---|
| `agent_demo_01` | prod-server | all-in-one, 3 containers | 장애 (shop/payment-worker), also 메모리 72.8% | 정상 (CPU 47.6%, 메모리 58.4%) |
| `agent_demo_02` | staging-api | basic, never reported | 대기 (Docker Collector 설치 대기) | 대기 |
| `agent_demo_03` | worker-cluster | 3 containers | 확인 필요 (CPU 76.1%) | 정상 (CPU 46.3%) |
| `agent_demo_04` | edge-node | 3 containers of two Compose projects: `search/nginx`, `search/api`, `inventory/api` (two services named `api`) | 정상 | 정상 |

In `normal`, no server is 장애 or 확인 필요 on the server list or the overview: the hosts above the 70% usage warning (three direct, two Docker) get the lower values in the normal column (`NORMAL_USAGE` in `mockRouter.ts`), and the host charts follow them (the chart's movement in `demoSignal.ts` stays below 70%). The other scenarios keep the high values.

In `attention` and `partial-failure`, `uptime_mock_checkout` is down with an outage that started six minutes ago; its timeline entry links to `/servers/server_mock_edge_host_01/monitors/uptime_mock_checkout`. In `partial-failure` the app list fails, so the apps drop out of the server rows. The outage turns the checks after its start into failures, and every uptime figure of the monitor (list and 24h KPI, today's bar, 30-day and 90-day uptime) is computed from those checks, so they agree with `체크 N회 중 실패 N회`.

Uptime figures are never fixed values: 24h comes from the day's checks, the 90-day figure is the mean of the daily bars, and the 30-day figure is today's checks plus the previous 29 bars at the same check count. Docker service response history uses the API's buckets (2, 5 and 20 minutes for 1h, 6h and 24h). `demo-servers.spec.ts` checks both.

## Values over time

Every value is a function of the target and the absolute time (`demoSignal.ts`), so the same moment reads the same in every range and after zooming: busy days and quiet nights, small jitter and an occasional spike. A host's CPU and network follow the requests of its apps, memory moves slowly, and the disk grows a little every day. The last sample equals the current value of the lists. Host and container charts answer up to a year; app metrics and traces 7 days, requests 14 days (the week-over-week line) and logs 3 days, like the retention settings. What belongs to an ongoing or past incident is placed relative to now, and so are the requests of the last 30 minutes, so the verdict of the last 10 minutes does not depend on when the demo is opened. While Storefront and Payment endpoint did not respond (128 to 120 minutes ago, incidents 1002 and up), checkout-api and payments-api failed and slowed down too.

## Databases

`mocks/databases.ts` has `orders-db` (PostgreSQL), `session-cache` (Redis) and `catalog-db` (MongoDB, which lists only slow queries) on `db-primary-01`. Every query has its own rate and time, and the queries per second, the response time and the disk reads are sums over them, so the charts and the query list tell the same story: 27 minutes before the demo is opened a query without an index (`customer_email`) appears, the response time goes from 2 ms to 19 ms and the disk reads rise with it. An uncommitted `UPDATE products` has blocked two queries for 3 minutes, and another blocked three for 3 minutes about 2.5 hours ago. `normal` has neither the query nor the blocks, and `empty` has no databases. `edge-host-01` has a Redis and `batch-host-01`, a Windows server, a SQL Server that were found but not added; a database added in the demo stays waiting for its first value, and adding, renaming and removing last until the page is reloaded.

## Metrics (server metrics tab, 전체 보기)

App and container metrics are 7 days of samples (`demoMetrics.ts`): 1-minute points for the last hour, 5-minute points for the last day and 30-minute points before that, so every range is filled without slowing the demo. Thresholds are the demo alert rules with `metric: 'otel_metric'` in `mockRouter.ts` (raw OTel units: seconds, bytes, ratio). `/otel-metrics/health` and `/observed-services/metric-catalog` are computed from the samples like the backend: a metric is `breached` when the latest value of a series in the last five minutes crosses an enabled rule of that target; `lastAt` is the last sample. The three servers below show every state; `demoMetrics.test.ts` checks them.

| Server | Targets | 기준 초과 (attention, partial-failure) | 복구 (all scenarios) | 기준 이내 | Other |
|---|---|---|---|---|---|
| `server_mock_batch_host_01` (direct, 2 apps) | `observed_mock_notifications` (4 metrics), `observed_mock_billing` (5) | billing-worker `process.memory.usage` > 512 MB | billing-worker `queue.messages.pending` > 100 (about 4 hours ago) | notification-worker `messaging.process.duration` < 0.2 s, billing-worker `process.cpu.utilization` < 0.9 | billing-worker CPU has no samples from 5 to 3 hours ago (수집 기록 없음); the rest have no rule |
| `agent_demo_03` (Docker, 3 containers) | jobs/catalog-worker, jobs/notification-worker, redis | jobs/notification-worker `queue.messages.pending` > 200 | redis `redis.memory.used` > 256 MB (about 13 hours ago, 24h range) | jobs/catalog-worker `jvm.memory.used` < 1 GB | |
| `server_mock_db_primary_01` (mixed) | app `observed_mock_catalog`; containers db/pgbouncer and db/backup-runner of `agent_demo_05` (db-sidecars) | catalog-worker `http.server.request.duration` > 0.5 s | db/pgbouncer `pgbouncer.pools.client.waiting` > 20 (about 3 hours ago) | catalog-worker `http.server.active_requests` < 50 | catalog-worker `jvm.memory.used` stopped 7 minutes ago (attention only); db/backup-runner has no rule |

Every running container also sends `container.cpu.usage` and `container.memory.usage` with a little noise. During the outage, `shop/payment-worker` fills its 1 GB limit and restarts four times (`PAYMENT_RESTARTS`), so the containers tab shows it in yellow and its infrastructure tab shows the limit and the restarts. These values are not app metrics: only containers with an app metric count in the state of the metrics tab and in the setup guide. The overview still draws every container, so `postgres` (prod-server) and `search/nginx` (edge-node), which send no app metrics, show only CPU and memory.

`agent_demo_05` (db-sidecars) is a Docker Collector merged into db-primary-01 from the start, so it is not a Docker server row. It collects metrics only; the server keeps its log and infrastructure sources.

The metrics capability of `db-primary-01` is 확인 필요 with the reason 기준 초과 (metrics tab dot, overview row, app selector); batch-host-01 also has a breached app. Both servers stay 확인 필요 with their infrastructure cause (`메모리 84.6%`, `CPU 76.1%`), because infrastructure comes before apps among causes of the same state. `normal` uses samples without the ongoing episodes, so no metric is breached or stopped; the past recoveries remain.

Alert deliveries (`demoSends` in `mockRouter.ts`) follow the same data: in the last 24 hours only rules whose chart or outage crossed have a delivery, at the time it crossed; the other rules' deliveries start 26 hours ago. Container events use the start and end of `mockAgentIncidents`, a container's response history swings around its current response time, and a server's container uptime is the sum of its containers' daily checks. `demoData.test.ts` checks these.

## Disk filling up

`/data` of `db-primary-01` grows 2.8% an hour (66.4% now, full in about 12 hours) in every scenario but `normal`. The fullest disk of that server is still `/` (68.3%), so the lists show `/` and only the disk card says a word about `/data`. The rule `preset-disk-forecast` fired 130 minutes ago as breach `b-3` (`/incidents/b-3`), whose disk chart shows `/data`.

## Versions

`/versions` (`mocks/versions.ts`) builds its rows from the demo's servers, containers and apps, so every place links to a page that exists. `agent_demo_02` never reported and the servers without an infrastructure connection send no list, so a search names them as not covered; `batch-host-01` is a Windows server; `shop/search` is an image without a package list. `외부 캐시` and `db-primary-01` have entries made by hand. The empty scenario has no rows.

Scenarios return copied read data where they need a variation. The base fixtures remain mutable for normal demo create, update, and delete flows. Legacy `mockScenario` URL links still work, but the selector is the intended UX.
