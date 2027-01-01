---
outline: [2, 3]
pageClass: reference-page
---

# Docker Collector configuration

Run the EveryUp Docker Collector on each Docker host you want to monitor. It collects container
state, stdout/stderr logs, and host metrics according to your selected scope and sends them to Web.
When an app or proxy writes access logs to stdout/stderr, it also extracts request method, path,
and status code.

Alert rules, notification channels, and dashboard behavior are configured in Web.
The Docker Collector only collects and forwards data. Its binary, environment
variables, storage paths, and compatibility API retain the internal `agent` name.

Installation is in the [Quick Start](../guide/quickstart#docker), ports and tokens are under
[Networking](#networking), and settings are under [Compose environment variables](#compose-environment-variables).

## Logs and API requests

### Logs {#logs}

The Docker Collector reads Docker stdout/stderr and stores those lines as logs in Web. Check
what it can see with:

```bash
docker logs <container-name> --tail 100
```

Lines written by a running container reach Web within a few seconds. When a container is recreated or
removed, its last lines are sent too. The first read of a container created before the Collector
started uses `EVERYUP_DOCKER_LOGS_TAIL_LINES` (default 100) to bound historical logs; a container
created while the Collector runs is read from its first line. Once a cursor exists, every remaining line is
read from Docker without a tail limit. Each replica has its own persisted cursor.
Logs are sent in batches that stay under Web's request-size limit. Only the first 8 KiB
or so of each log body is kept, never cut in the middle of a character. See [local state](https://github.com/ai-turn/everyup/blob/main/agent/docs/local-state.md)
for restart and retention behavior.

Logs written only to files inside the container do not appear in `docker logs`, and the
Docker Collector cannot collect them. Configure the application
or reverse proxy to write logs to stdout.

### API requests

API status codes are extracted from those same logs: lines that parse as access
logs (Nginx, Apache, structured JSON) are emitted as synthetic OTel SERVER
spans, which Web projects into the **API 요청** (API requests) tab. The current parser only extracts
method, path, and status code. Response times in a log are not used as API latency through this path.
Without access logs, this path produces no API rows, but regular logs and configured metric
collection continue. While a service sends real spans through the gateway, from eBPF or app instrumentation, its access logs are
not turned into requests, so nothing is counted twice.

For real latency without touching your apps, use the
[automatic eBPF Observer](../guide/ebpf-observer) included in the monitoring bundle.
For request/response **headers and bodies**, instrument the app with
OpenTelemetry pointed at the Docker Collector's OTLP gateway (`http://everyup-agent:4318`).
See [Header & body capture](../guide/otel-instrumentation).

## Container CPU and memory {#container-usage}

Every 30 seconds, the Docker Collector sends the CPU and memory usage of each running container to Web.

- The server's **컨테이너** (Containers) tab shows the current value and the last 6 hours for every container. Click the **CPU** or
  **메모리** (Memory) column name to put the heaviest containers first.
- On the container's page, the **개요** (Overview) tab shows the current values. The **인프라** (Infrastructure) tab charts the selected
  range with the container's limits and restarts.

CPU is a share of all the server's cores, so 100% means every core is busy. Memory turns yellow at 90% of the container's limit.

Metric alert rules can use the names below.

| Metric | Value |
| --- | --- |
| `container.cpu.usage` | CPU cores used, averaged over the 30 seconds |
| `container.memory.usage` | Memory used, in bytes, without the file cache (`inactive_file`), as in `docker stats` |
| `container.cpu.throttled` | Share of periods (%) in which the container was stopped at its CPU limit. Sent only for containers with a CPU limit. |

When a Compose service runs several containers, CPU and memory are their total, and the throttled share is the highest of them.
After a container restarts or is recreated, its CPU usage appears once it has been measured twice.

## Networking {#networking}

The Docker Collector discovers containers through the mounted Docker socket. It can run in
the same Compose file as your application or in a separate Compose project on the
same Docker host.
The Quick Start installer uses a Compose project separate from your application.

When Docker discovery is enabled, the OTLP gateway accepts telemetry only from
running containers it discovers. It assigns each app payload the name
of its source container, even if the SDK supplies a different `service.name`;
only the `everyup-ebpf` container can send eBPF-marked traces.

Payloads may be uncompressed or gzip-compressed, up to 4 MiB per request after decompression.

A profile without Docker discovery (such as metrics-only) requires a service-scoped
bearer token on every OTLP request. Generate one per application on the Docker host, passing that
application's service name (for example `checkout`) as the last argument:

```bash
sudo docker compose \
  --env-file /opt/everyup-agent/.env \
  -f /opt/everyup-agent/compose.yaml \
  exec -T everyup-agent everyup-agent gateway-token <service-name>
```

Configure that application's OTLP exporter to send
`Authorization: Bearer <generated-token>` to `http://everyup-agent:4318`.
For an OpenTelemetry SDK using OTLP/HTTP, set:

```text
OTEL_EXPORTER_OTLP_ENDPOINT=http://everyup-agent:4318
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20<generated-token>
```

The gateway assigns `service.name` from the token, regardless of the name in
the payload. Keep the token with that application's credentials; generate a
different token for each service. Rotating the Collector API key invalidates
all service tokens.

## Container names {#container-names}

A container started with Compose is named `project/service`. The `api` service in the `shop` project appears as
`shop/api`, so logs, API requests, and metrics stay separate even when several projects on one server use the
same service name. Alerts and the `service.name` of logs use the same name. A container started without Compose
keeps its Docker container name.

## Compose environment variables

Only the three variables marked **required** must be set; everything else has a working default.

### Web connection (connected mode)

- **`EVERYUP_WEB_SYNC_ENABLED`** · **required**, default `false`\
  Enables Web enrollment and sync
- **`EVERYUP_WEB_BASE_URL`** · **required**\
  EveryUp Web base URL reachable from the Docker host
- **`EVERYUP_AGENT_API_KEY`** · **required**\
  The Docker Collector's API key. In Web, open its server and click **API Key 보기** (View API Key) in the header's **Docker Collector 관리** (Manage Docker Collector, ⋮)
  menu to view or reissue it (deprecated alias: `EVERYUP_WEB_ENROLLMENT_TOKEN`).
- **`EVERYUP_WEB_AGENT_ID`**\
  Web-side agent id; set automatically on enrollment
- **`EVERYUP_WEB_SYNC_INTERVAL_SECONDS`** · default `30`\
  How often (seconds) services, events, and host metrics sync to Web. Keep it at 120 or less: with a longer interval the
  [duration](../guide/notifications#resource-duration) of CPU, memory, and disk rules never adds up, so they do not alert, and the server shows **확인 필요** (Needs attention).
- **`EVERYUP_WEB_OTLP_ENDPOINT`**\
  Web OTLP endpoint written into the generated OTel Collector config (e.g. `https://everyup.example.com/api/v1/otlp`). Set it when you turn on `EVERYUP_OTEL_CONFIG_ENABLED`.

### General

- **`EVERYUP_AGENT_NAME`** · default `everyup-agent`\
  Docker Collector name. The installer sets the name registered in Web.
- **`EVERYUP_SERVICE_NAME`** · default `local-service`\
  Service name for the `EVERYUP_HEALTH_URL` target and the Collector's own events
- **`EVERYUP_DATA_DIR`** · default `/data`\
  Where Collector state (`agent-state.json`, `audit.jsonl`) is stored
- **`EVERYUP_CHECK_INTERVAL_SECONDS`** · default `30`\
  How often (seconds) the Collector checks container state
- **`EVERYUP_HTTP_TIMEOUT_SECONDS`** · default `5`\
  HTTP request timeout (seconds)
- **`EVERYUP_ALERT_COOLDOWN_SECONDS`** · default `300`\
  Minimum seconds before the same target's failure is written to `audit.jsonl` again; unrelated to Web's repeat alerts.
- **`EVERYUP_HEALTH_URL`**\
  Absolute URL whose response to check (single-target mode; usually Docker discovery is used instead)

### Docker discovery and logs

- **`EVERYUP_DOCKER_DISCOVERY_ENABLED`** · default `true`\
  Discover Docker containers automatically
- **`EVERYUP_DOCKER_SOCKET_PATH`** · default `/var/run/docker.sock`\
  Docker socket path inside the container
- **`EVERYUP_DOCKER_LOGS_ENABLED`** · default `true`\
  Forward containers' stdout/stderr logs to Web
- **`EVERYUP_DOCKER_LOGS_TAIL_LINES`** · default `100`\
  Historical lines read on the first collection of a container created before the Collector started; subsequent reads drain all unread logs.
- **`EVERYUP_EXCLUDE`**\
  Comma-separated names to exclude from discovery. Matches any part of the [container name](#container-names). The name includes the Compose project, so `shop` excludes every container in the `shop` project.
- **`EVERYUP_EBPF_CONTEXT_PROPAGATION_ENABLED`** · default `false`\
  Makes the diagnostic report [cross-service trace correlation](../guide/ebpf-observer#correlation) as turned on. It does not turn the feature on by itself; keep it in line with the eBPF Observer's `OTEL_EBPF_BPF_CONTEXT_PROPAGATION`.

### Host metrics (CPU, memory, disk, network)

- **`EVERYUP_HOST_METRICS_ENABLED`** · default `true`\
  Collect host CPU/memory/disk/network from the `/hostfs` mount
- **`EVERYUP_HOST_METRICS_ROOT`** · default `/hostfs`\
  Mount point of the host filesystem. CPU and memory come from `/proc` under it, network from `/sys/class/net`.
  Traffic that passes a bond, bridge, or VLAN is counted once. If the network cannot be read, the value is left empty, not 0.
- **`EVERYUP_HOST_DISK_PATH`**\
  To measure a single disk, its path, such as `/hostfs/data`. When empty, [every disk of the server](#host-disks) is measured.
- **`EVERYUP_HOST_CPU_PERCENT`** · default `0`\
  When host CPU% reaches this value, the Collector writes an entry to `audit.jsonl`. No alert is sent. `0` turns it off (does not affect collection).
- **`EVERYUP_HOST_MEMORY_PERCENT`** · default `0`\
  Host memory% threshold for the same entry; `0` turns it off.
- **`EVERYUP_HOST_DISK_PERCENT`** · default `0`\
  Threshold for the usage (%) of the fullest disk, for the same entry; `0` turns it off.

For host resource alerts, use Web's [infrastructure alert rules](/en/guide/notifications#rules).

#### Which disks are measured {#host-disks}

Every disk mounted on the server is measured, such as `/` and `/data`. The **인프라** (Infrastructure) tab shows the fullest one, and
the **디스크가 곧 가득 참** (Disk full soon) alert judges each disk on its own.

- Network disks (NFS, CIFS), in-memory filesystems (tmpfs), read-only images (squashfs and the like), and the filesystems of
  containers are left out. A disk mounted in several places is measured once.
- A disk you attach later is picked up by itself. If it does not appear on a server without systemd, run
  `docker restart everyup-agent`.
- A disk mounted inside a folder that other users cannot enter is not measured, because the Docker Collector does not run as root.

### Program versions {#versions}

Every 20 minutes the Docker Collector sends Web the program versions of the host and the container images. There is no variable to set. The
host's operating system and packages are read from `/hostfs`, and the programs of an image through the Docker API. See
[Versions](../guide/versions#collected) for what is collected.

### OTel Collector and telemetry gateway

- **`EVERYUP_OTEL_CONFIG_ENABLED`** · default `false`\
  Generate an OTel Collector config on startup
- **`EVERYUP_OTEL_CONFIG_PATH`** · default `/etc/everyup/generated/otel-config.yaml`\
  Where the generated OTel config is written
- **`EVERYUP_OTEL_CONF_DIR`** · default `/etc/everyup/conf.d`\
  Directory reserved for your OTel config overrides; not merged into the generated config yet
- **`EVERYUP_OTEL_FILELOG_PATHS`**\
  Comma-separated file paths for the OTel filelog receiver
- **`EVERYUP_TELEMETRY_GATEWAY_ENABLED`** · default `true`\
  Run the Docker Collector's OTLP gateway that forwards telemetry to Web
- **`EVERYUP_TELEMETRY_GATEWAY_LISTEN_ADDR`** · default `:4318`\
  Listen address for the Docker Collector's OTLP gateway

### Heartbeat watchdog

- **`EVERYUP_HEARTBEAT_URL`**\
  External heartbeat (dead-man's switch) URL to ping
- **`EVERYUP_HEARTBEAT_TOKEN`**\
  Token sent with the heartbeat ping
- **`EVERYUP_HEARTBEAT_INTERVAL_SECONDS`** · default `60`\
  Heartbeat ping interval (seconds)
