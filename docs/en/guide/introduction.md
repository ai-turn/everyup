# Introduction

EveryUp is a self-hosted tool for viewing service health, logs, API requests, and server resources
in one place. Start with failing targets and delayed collection, then investigate recurring errors
and request trends.

Run **Web** on a dashboard server, then connect monitoring targets directly for each capability you
need. Check public URLs and TCP ports with [uptime monitors](./uptime-monitors), and
[connect apps directly through OpenTelemetry](./monitoring-setup#direct-otel) for logs, API requests,
and metrics. Server resources come from a standard OpenTelemetry Collector. On a Linux Docker host
you can also install the **Docker Collector** on its server, an optional integration that collects
container state, logs, and host resources in one install without changing your apps.

| Part | What it does | Where it runs |
| --- | --- | --- |
| **Web** | Dashboard, uptime checks, OTLP reception, alert rules, notification channels, history | Your dashboard server |
| **OpenTelemetry SDK** | Sends app logs, traces, and metrics directly to Web | Each app |
| **Standard OpenTelemetry Collector** | Sends server CPU, memory, disk, and network to Web | Each server you monitor |
| **Docker Collector** (optional) | Docker discovery, container state, logs, host metrics | Each Docker host you monitor |

![The EveryUp overview. Four tiles show 2 ongoing outages, 6 of 13 servers healthy, the lowest 90-day uptime at 99.94% (Storefront), and 196 error logs in 24 hours. The chart below draws response times for Checkout API, which is not responding, alongside other monitors and shades the 6-minute outage in red.](/images/home/slide-overview-light-1152.webp){.only-light width=1152 height=720}
![The EveryUp overview. Four tiles show 2 ongoing outages, 6 of 13 servers healthy, the lowest 90-day uptime at 99.94% (Storefront), and 196 error logs in 24 hours. The chart below draws response times for Checkout API, which is not responding, alongside other monitors and shades the 6-minute outage in red.](/images/home/slide-overview-dark-1152.webp){.only-dark width=1152 height=720}

::: info
The dashboard interface is Korean only. These docs cover setup and
configuration in English; the running UI looks like the screenshot above.
:::

## Features

Every monitored host is a **server**. A server's Infrastructure, Logs, and API requests tabs show the
targets you configure directly on that server together with the data its Docker Collector collects. The
Uptime tab shows only the uptime monitors you add, and a server with a Docker Collector also has a
**컨테이너** (Containers) tab. Container response checks and metrics are on that tab and on each container's
own page. Overview and alerts cover both paths per server.

| Feature | What you can inspect | Required setup |
| --- | --- | --- |
| Overview | Active outages and healthy servers, check response times, uptime monitors, servers to look at, recent incidents | Connect monitoring targets |
| Uptime | HTTP and TCP response checks from the uptime monitors you add | [Add uptime monitors](./uptime-monitors) |
| Infrastructure | Host CPU, memory, disk, and network trends | [Connect infrastructure through an OpenTelemetry Collector](./monitoring-setup#direct-otel) or enable the Docker Collector's infrastructure collection |
| Logs | Error and warning trends, recurring messages, search | Export OTLP logs directly or collect stdout/stderr with the Docker Collector |
| API response times and traces | Request count, error rate, response time trends, spans | [Connect the app directly through OpenTelemetry](./monitoring-setup#direct-otel) or the [eBPF Observer](./ebpf-observer) installed with the Docker Collector |
| Application metrics | Values and trends for metrics your app exports | Configure OTLP metric export in the app or an OpenTelemetry Collector |
| Container state | Discovered containers, their running state and check results | Enable the Docker Collector's container state collection |
| API status | Request method, path, and status code parsed from access logs | App or proxy access-log output on a server with a Docker Collector |
| Header and body capture | Request details and captured bodies | [Language-specific instrumentation](./otel-instrumentation). Automatic body capture is opt-in for Node.js |
| Notifications | Rules, channels, delivery results | [Configure channels and enabled rules](./notifications) |

Compare API request trends with last week when historical data exists. Containers also
show deployment and restart events. **p95 response time** means 95% of measured requests finished within
that time. A **span** records one operation in a request's trace.

Pick a theme under **테마** (Theme) in **환경 설정** (Settings). **시스템 설정** (System setting) follows your OS light or dark setting, and eight more themes are available.

![The theme choice in 환경 설정 (Settings): nine choices with color swatches, 시스템 설정 (System setting, selected), 다크 (Dark), 라이트 (Light), Catppuccin Latte, Catppuccin Mocha, Dracula, Tokyo Night, Gruvbox Dark and Solarized Light.](/images/guide/settings-theme-light.webp){.only-light width=592 height=144}
![The theme choice in 환경 설정 (Settings): nine choices with color swatches, 시스템 설정 (System setting, selected), 다크 (Dark), 라이트 (Light), Catppuccin Latte, Catppuccin Mocha, Dracula, Tokyo Night, Gruvbox Dark and Solarized Light.](/images/guide/settings-theme-dark.webp){.only-dark width=592 height=144}

## What Gets Collected

### Direct connections

| Data | Source |
| --- | --- |
| HTTP and TCP check results and response times | Uptime monitor checks run by Web |
| App logs, traces, metrics | App OpenTelemetry SDK → Web OTLP Endpoint |
| Host CPU, memory, disk, network | Standard OpenTelemetry Collector |

Direct connections install no EveryUp component on the target server. Web connects to uptime monitor
targets itself, so the dashboard server must be able to reach the target address.

### Optional: Docker Collector

The Docker Collector is an optional integration: install the monitoring bundle on a server's Linux
Docker host to collect per container without changing your apps. A server can have one, and a host's
metrics come from either the Docker Collector or an OpenTelemetry Collector, never both
([host metrics source](./monitoring-setup#host-metrics-source)). The Docker Collector follows your
selected collection scope. The **기본** (Basic) profile collects container state and logs. **전체**
(All) also enables host resources, API tracing, and OTLP metric reception.

<Topology />

#### Docker Collector

The following data is collected without app changes in the **전체** (All) profile. The
installer mounts the Docker socket and `/hostfs` read-only only when the
selected collection scope needs them.

| Data | Source |
| --- | --- |
| Container up/down, name, image, state | Docker socket |
| State-change and Collector events | Audit records generated by the Collector |
| stdout/stderr logs | `docker logs` |
| API request method, path, status (response times are not extracted) | Access-log parsing |
| Host CPU, memory, disk, network | `/hostfs` mount |

API status codes appear when the app or a proxy writes access logs to
stdout/stderr. Without access logs, container state, regular logs, and host
metrics are still collected.

#### Automatic eBPF Observer in the monitoring bundle

| Data | Source |
| --- | --- |
| API traces with real latency | `everyup-ebpf` eBPF Observer (OBI) |
| method, path, status, duration | Host process observation |
| Many languages including Go, and HTTPS services | OpenTelemetry eBPF Instrumentation |

See the [eBPF guide](./ebpf-observer) for supported hosts, runtimes, and cross-service trace correlation requirements.

### Optional: app-side OpenTelemetry instrumentation

| Data | Source |
| --- | --- |
| Request/response headers | `http.*.header.*` span attributes |
| Request/response bodies | `*_body_masked` span events |
| App metrics (JVM memory, GC, custom counters) | App OTel → Web OTLP Endpoint or Docker Collector `:4318` |

OpenTelemetry (OTel) provides tools for collecting and exporting logs, traces, and metrics. These
signals are sent using the OTLP protocol. Enabling metric reception does not generate app metrics.
The bundle configures headers for Java and Node.js, with automatic body capture available as an
opt-in for Node.js. Java body capture requires application code.

## Next steps

Start Web and add your first uptime monitor with the [Quick Start](./quickstart). The same page
continues with installing the Docker Collector.
