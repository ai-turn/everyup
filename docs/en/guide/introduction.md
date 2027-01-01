# Introduction

EveryUp is a self-hosted tool for viewing service health, logs, API requests, and server resources
in one place. Start with failing targets and delayed collection, then investigate recurring errors
and request trends.

Run **Web** on a dashboard server, then connect only what you want to monitor. OpenTelemetry (OTel), a standard
set of tools, collects logs, traces, and metrics from your apps and sends them to Web over the OTLP protocol.

| Part | What it does | Where it runs |
| --- | --- | --- |
| **Web** | Dashboard, uptime checks, OTLP reception, alert rules, notification channels, history | Your dashboard server |
| **OpenTelemetry SDK** | Sends app logs, traces, and metrics directly to Web | Each app |
| **Standard OpenTelemetry Collector** | Sends server CPU, memory, disk, network, and server logs to Web | Each server you monitor |
| **Docker Collector** (optional) | Collects container state, logs, and host metrics without changing your apps | Each Docker host you monitor |

![The EveryUp overview. Three tiles show 2 ongoing outages, the lowest 90-day uptime at 99.94% (Storefront), and 341 error logs in 24 hours. The chart below draws response times for Checkout API, which is not responding, alongside other monitors and shades the 6-minute outage in red.](/images/home/slide-overview-light-1152.webp){.only-light width=1152 height=720}
![The EveryUp overview. Three tiles show 2 ongoing outages, the lowest 90-day uptime at 99.94% (Storefront), and 341 error logs in 24 hours. The chart below draws response times for Checkout API, which is not responding, alongside other monitors and shades the 6-minute outage in red.](/images/home/slide-overview-dark-1152.webp){.only-dark width=1152 height=720}

The dashboard interface is Korean only, as in the screenshot above.

## Features

Every monitored host is a **server**. A server's API requests, DB, Logs, Metrics, and Infrastructure tabs show the
targets you configure directly on that server together with the data its Docker Collector collects. The
Uptime tab shows only the uptime monitors you add, and a server with a Docker Collector also has a
**컨테이너** (Containers) tab. Container state and CPU and memory usage are on that tab and on each container's
own page. Overview and alerts cover both paths per server.

| Feature | What you can inspect | Required setup |
| --- | --- | --- |
| Overview | Active outages, check response times, uptime monitors, servers to look at, recent incidents | Connect monitoring targets |
| Uptime | Web address, port (SMB, Remote Desktop, SSH, and more), and ping checks and heartbeats from the uptime monitors you add | [Add uptime monitors](./uptime-monitors) |
| API response times and traces | Request count, error rate, response time trends, spans | [Connect the app directly through OpenTelemetry](./monitoring-setup#direct-otel), use [automatic collection](./monitoring-setup#auto-collect) for systemd services on Linux without changing the app, or use the [eBPF Observer](./ebpf-observer) installed with the Docker Collector |
| API status | Request method, path, and status code parsed from access logs | App or proxy access-log output on a server with a Docker Collector |
| Header and body capture | Request details and captured bodies | [Language-specific instrumentation](./otel-instrumentation). Automatic body capture is opt-in for Node.js. |
| Databases | Response time, the queries that use the most time, blocked queries, connections | [Connect a database](./databases) (MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, MongoDB, Elasticsearch, Redis) |
| Logs | Error and warning trends, recurring messages, search | Export OTLP logs from the app, [connect server logs](./monitoring-setup#server-logs) (log files, systemd, Windows Event Log), or collect stdout/stderr with the Docker Collector |
| Application metrics | Values and trends for metrics your app exports | Configure OTLP metric export in the app or an OpenTelemetry Collector |
| Infrastructure | Host CPU, memory, disk, and network trends | [Connect infrastructure through an OpenTelemetry Collector](./monitoring-setup#direct-otel) or enable the Docker Collector's infrastructure collection |
| Container state | Discovered containers, their running state and check results | Enable the Docker Collector's container state collection |
| Notifications | Rules, channels, delivery results | [Add a notification channel](./notifications). The **서버 데이터 수신 끊김** (No data from server) and **컨테이너 장애** (Container down) rules are on from the start. |
| Versions | Versions of the programs your servers, containers and apps use | [A Docker Collector, an infrastructure connection, or an app's OpenTelemetry connection](./versions#collected). Enter other versions by hand. |

Compare API request trends with last week when historical data exists. Containers also
show deployment and restart events. **p95 response time** means 95% of measured requests finished within
that time. A **span** records one operation in a request's trace.

Pick a theme by expanding **테마** (Theme) in **환경 설정** (Settings) › **내 계정** (My account). The choice is saved in this browser only. **시스템 설정** (System setting) follows your OS light or dark setting, and eight more themes are available.

![The theme choice in 환경 설정 (Settings): nine choices with color swatches, 시스템 설정 (System setting, selected), 라이트 (Light), 다크 (Dark), Catppuccin Latte, Catppuccin Mocha, Dracula, Tokyo Night, Gruvbox Dark and Solarized Light.](/images/guide/settings-theme-light.webp){.only-light width=671 height=144}
![The theme choice in 환경 설정 (Settings): nine choices with color swatches, 시스템 설정 (System setting, selected), 라이트 (Light), 다크 (Dark), Catppuccin Latte, Catppuccin Mocha, Dracula, Tokyo Night, Gruvbox Dark and Solarized Light.](/images/guide/settings-theme-dark.webp){.only-dark width=671 height=144}

## What gets collected

### Direct connections

| Data | Source |
| --- | --- |
| Web address, port, and ping check results and response times | Uptime monitor checks run by Web |
| App logs, traces, metrics | App OpenTelemetry SDK → Web OTLP Endpoint |
| Host CPU, memory, disk, network | Standard OpenTelemetry Collector |
| Log files, systemd, Windows Event Log | Standard OpenTelemetry Collector |

Direct connections install no EveryUp component on the target server. Web connects to uptime monitor
targets itself, so the dashboard server must be able to reach the target address.

### Optional: Docker Collector

The Docker Collector installs as a monitoring bundle on a server's Linux Docker host and collects data per container.
Each server can have only one, and a host's
metrics come from either the Docker Collector or an OpenTelemetry Collector, never both
([host metrics source](./monitoring-setup#host-metrics-source)). The **기본** (Basic) collection scope covers container state and logs. **전체** (All) also collects host resources
and API requests and accepts OTLP metrics.

<Topology />

#### What it collects {#docker-collector}

The following data is collected without app changes in the **전체** (All) profile. The installer mounts the Docker socket and `/hostfs` only when the
selected collection scope needs them, and the Docker Collector only reads from both. Access to the Docker socket is
still equivalent to administrator access on the server. To restrict it, use a
[Docker socket proxy](https://github.com/ai-turn/everyup/blob/main/agent/docs/docker-socket-proxy.md).

| Data | Source |
| --- | --- |
| Container up/down, name, image, state | Docker socket |
| CPU and memory usage and limits of each container | Docker socket |
| State-change and Collector events | Audit records generated by the Collector |
| stdout/stderr logs | `docker logs` |
| API request method, path, status (response times are not extracted) | Access-log parsing |
| Host CPU, memory, disk, network | `/hostfs` mount |
| [Program versions](./versions): operating system, kernel, packages installed on the host and in images | `/hostfs` mount, Docker socket |

API status codes appear when the app or a proxy writes access logs to
stdout/stderr. Without access logs, container state, regular logs, and host
metrics are still collected.

#### Automatic eBPF Observer in the monitoring bundle

The `everyup-ebpf` container uses OpenTelemetry eBPF Instrumentation (OBI) to observe the processes in containers and records
each API request's method, path, status, and actual response time as a trace. It covers many languages, including
Go, and HTTPS services. See the [eBPF guide](./ebpf-observer) for supported hosts, runtimes, and cross-service trace correlation requirements.

### Optional: app-side OpenTelemetry instrumentation

| Data | Source |
| --- | --- |
| Request/response headers | `http.*.header.*` span attributes |
| Request/response bodies | `*_body_masked` span events |
| App metrics (JVM memory, GC, custom counters) | App OTel → Web OTLP Endpoint or Docker Collector `:4318` |

Enabling metric reception does not generate app metrics.
The bundle configures headers for Java and Node.js, with automatic body capture available as an
opt-in for Node.js. Java body capture requires application code.

## Next steps

Start Web and add your first uptime monitor with the [Quick Start](./quickstart). The same page
continues with installing the Docker Collector.
