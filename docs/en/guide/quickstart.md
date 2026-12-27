# Quick Start

Start Web on a dashboard server, add one uptime monitor, and see its first check result. The basic
setup is done when the monitor shows **정상** (Healthy) in step 2. After that you can connect the
capabilities you need directly and, on a Linux Docker host, install the Docker Collector. Both are
optional.

## Before you start

- **Dashboard server**: Docker and Docker Compose
- **Network**: the dashboard server must reach the address or port you want to check.

## 1. Start Web (dashboard server)

**On the dashboard server**, download the Compose file:

```bash
mkdir everyup && cd everyup
BASE=https://raw.githubusercontent.com/ai-turn/everyup/main
curl -fO "$BASE/web/docker-compose.yml"
```

### Set the public address and encryption key {#public-url}

Before starting, put two values in `.env` in the same directory. Replace the address with your own.

```bash
echo 'EVERYUP_PUBLIC_URL=http://<dashboard server IP>:3001' > .env
echo "EVERYUP_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env
chmod 600 .env
```

- **`EVERYUP_PUBLIC_URL`**: the address users and monitored servers use to reach Web. Alerts carry a link to the target and
  a link to acknowledge the outage only when it is set. Docker installation commands and app export addresses use it too, so
  it must be reachable from the monitored servers. **`localhost` is not accepted.** With a domain, use something like
  `https://monitor.example.com`.
- **`EVERYUP_ENCRYPTION_KEY`**: encrypts notification channel secrets and API keys. Also store the generated value outside
  the dashboard server, such as in a password manager. If you switch to a different key later, the stored secrets cannot be read.

To check servers on an internal network, such as `10.0.0.5` or `192.168.0.10`, add one more line. Internal addresses are
rejected by default ([Checking internal addresses](./uptime-monitors#private-addresses)).

```bash
echo 'EVERYUP_ALLOW_PRIVATE_NETWORKS=true' >> .env
```

If you plan to connect real servers, see [Decide before you connect servers](./before-connecting) for HTTPS, retention, and
backups as well. Any other environment variable also takes effect from `.env` ([full list](../reference/web#env)). Web runs
without `.env` too, so you can skip this step for a quick trial.

### Start it

```bash
docker compose up -d
```

Open `http://<dashboard server IP>:3001` in a browser and create the first admin account.
If it does not open, see [The dashboard does not open](./troubleshooting#web-not-reachable).

## 2. Add an uptime monitor (browser)

On the **서버** (Servers) screen, click **서버 추가** (Add server). A panel opens beside the list. Enter a **이름** (Name) and click
**서버 추가**, then click **서버 보기** (View server) when the panel shows that the server was added. On the server screen, click
**업타임 모니터 추가** (Add uptime monitor). Leave **방식** (Type) at
**웹 주소 (HTTP)** (Web address), enter a **이름** (Name) and the public **URL** to check (for example
`https://api.example.com/health`), and click **추가** (Add). The other fields can keep their defaults.

Web runs the check, so nothing is installed on the target. The first check runs as soon as you add
the monitor and repeats every 30 seconds. On a 200 response the monitor shows **정상** (Healthy).

Internal addresses such as `localhost` and private networks are rejected by default; to allow them, see
[Checking internal addresses](./uptime-monitors#private-addresses). See
[Uptime monitors](./uptime-monitors) for every field and port checks.

## 3. Connect capabilities directly (optional)

Apps send API requests, logs, and metrics to Web directly through OpenTelemetry, and server resources
come from a standard OpenTelemetry Collector ([Linux](./monitoring-setup#linux-server), [Windows](./monitoring-setup#windows-server)). No Docker is required, and you connect only the
capabilities you need. On the **서버** (Servers) screen, open a server and use the button in one of these tabs.

| Data | Tab and button |
| --- | --- |
| An app's API requests and traces, logs, and metrics | **API 요청** (API requests), **로그** (Logs), or **메트릭** (Metrics) tab › **앱 연결** (Connect app) |
| [Server logs](./monitoring-setup#server-logs) (log files, systemd, Windows Event Log) | **로그** (Logs) tab › **앱 연결** (Connect app) › **로그 파일 · 시스템 로그** (Log files · system logs) |
| Server resources | **인프라** (Infrastructure) tab › **인프라 연결** (Connect infrastructure) |

The same buttons on the server's **개요** (Overview) tab open the same dialogs. **앱 연결** (Connect app) gives you
one command that connects an app running as a service, and shows whether data is arriving. For details, see
[Connecting OpenTelemetry directly](./monitoring-setup#direct-otel).

## 4. Install the Docker Collector (optional) {#docker}

Installing the monitoring bundle (the Docker Collector plus the components it needs) on a Linux
Docker host collects container state, API requests, logs, and host resources in one install,
without changing your apps. Each server can have one Docker Collector. Its data
appears in that server's **컨테이너** (Containers) tab and in its API requests, Logs, and Infrastructure
tabs. With a single server you can install it next to Web. For Linux and Windows servers without Docker, use a
[direct connection](./monitoring-setup#direct-otel).

The monitored server needs:

- Linux, Docker Engine, Docker Compose 2.23.1 or newer, `curl`, and `sudo`.
  Check the Compose version with `docker compose version`.
- At least 400 MB of available memory to collect API requests automatically. With less, everything else is installed.
  For the kernel requirements, see [eBPF Observer requirements](./ebpf-observer#notes).
- Network access to the address set in [`EVERYUP_PUBLIC_URL`](#public-url), or to port `3001` on the dashboard
  server if you did not set it

### Create the installation command (browser)

Where you start depends on whether the server is already in EveryUp:

- **New server**: on the **서버** (Servers) screen, click **서버 추가** (Add server). A panel opens beside the
  list. Enter a name, pick **Docker Collector 설치** (Install Docker Collector) as the **연결 방식** (Connection
  method), choose the collection scope, and click **서버 추가**. The installation command follows in the same
  panel, and the new server appears in the list as waiting until it connects.
- **Existing server**: on the server's **개요** (Overview) tab, click **Docker Collector 설치**, then choose
  the collection scope in the installation dialog.

![The 서버 추가 (Add server) panel open beside the server list. It has name and description fields and the 연결 방식 (Connection method) choice, 직접 연결 (Direct connection) or Docker Collector 설치 (Install Docker Collector); the list on the left still shows the failing servers and those that need a check.](/images/guide/server-add-panel-light.webp){.only-light width=1016 height=620}
![The 서버 추가 (Add server) panel open beside the server list. It has name and description fields and the 연결 방식 (Connection method) choice, 직접 연결 (Direct connection) or Docker Collector 설치 (Install Docker Collector); the list on the left still shows the failing servers and those that need a check.](/images/guide/server-add-panel-dark.webp){.only-dark width=1016 height=620}

The collection scope is one of:

| Scope | Collection and reception | Installs |
|---|---|---|
| **전체** (All) | Container state, API requests, logs, infrastructure, and OTLP metric reception | Docker Collector, [eBPF Observer](./ebpf-observer) |
| **기본** (Basic) | Container state, logs | Docker Collector |
| **사용자 지정** (Custom) | Only what you select (and only the permissions it needs) | Docker Collector, plus the eBPF Observer if you select API requests |

If you choose **사용자 지정**, or the server already sends infrastructure through an OpenTelemetry Collector, first read
[Before you choose a collection scope](./monitoring-setup#collection-scope).

EveryUp then shows an installation command like this:

```bash
curl -fsSL 'https://<Web address>/api/v1/agents/install.sh' |
  sudo sh -s -- 'https://<Web address>' '<join code>'
```

::: warning The join code works once, for ten minutes
If it expires or has already been used, click **새 코드 받기** (Get a new code) in the installation screen
and copy the refreshed command. The long-lived API key is never displayed in the browser; it is
delivered directly to the target server during installation.
:::

### Install the monitoring bundle (monitored server)

Copy the displayed command and run it **on the monitored Linux Docker server**.

The installer checks Docker and Compose, writes the bundle under `/opt/everyup-agent`, backs up
any previous configuration as `compose.yaml.bak.<timestamp>` before overwriting it, and starts only the components
required by the selected scope. Your application Compose file, images, ports, and containers are
left unchanged. The `everyup-agent` in the path and container name is the Docker Collector's
internal name.

When it finishes, the last lines read:

```text
EveryUp Docker collector installation complete.
Configuration: /opt/everyup-agent/compose.yaml
Check status: docker compose --env-file /opt/everyup-agent/.env \
  -f /opt/everyup-agent/compose.yaml ps
```

If it stops earlier, look up the last error line in [Troubleshooting](./troubleshooting).

To set it up by hand instead, see
[`agent/docker-compose.yml`](https://github.com/ai-turn/everyup/blob/main/agent/docker-compose.yml)
and the [Docker Collector configuration](../reference/collector).

### Check the connection (browser)

After installation, open **서버** (Servers) in the browser. Set the connection filter to
**Docker Collector** to list only servers with a Docker Collector. Within about 30 seconds, the server
leaves **대기** (Waiting, shown as Docker Collector 설치 대기, awaiting install) and a container count
appears under its name. When container state collection is enabled, the containers appear in the
server's **컨테이너** (Containers) tab.

![The server list filtered to Docker Collector. prod-server is failing, db-primary-01 and worker-cluster need a check, edge-node is healthy, and staging-api shows 대기 (Waiting) because its Docker Collector has not connected yet. Connected servers show their container count under the name and CPU and memory usage in the columns on the right.](/images/quickstart-docker-servers-light.webp){.only-light width=969 height=412}
![The server list filtered to Docker Collector. prod-server is failing, db-primary-01 and worker-cluster need a check, edge-node is healthy, and staging-api shows 대기 (Waiting) because its Docker Collector has not connected yet. Connected servers show their container count under the name and CPU and memory usage in the columns on the right.](/images/quickstart-docker-servers-dark.webp){.only-dark width=969 height=412}

<p class="screenshot-caption">A container count means connected; <strong>대기</strong> (Waiting) means the Docker Collector has not connected yet. The dashboard UI is Korean only.</p>

If the server stays at **설치 대기**, see [Troubleshooting](./troubleshooting#not-collecting).

A connected Docker Collector does not mean all the data you selected is arriving. Open **Docker Collector 설정 가이드** (Docker Collector
setup guide) on the server's **개요** (Overview) tab and check that the settings are applied and that **데이터 수신 확인** (Data receipt) shows data. Generate app
requests to produce logs and traces. For app metrics, apply export settings and wait for a collection
interval before checking receipt.

## Next steps

Once your monitoring targets are connected, add a [notification channel](./notifications) such as Telegram, Slack, or email. You
are then alerted when a server stops reporting or a container stops, fails its health check, or keeps restarting, without creating a
rule. To be alerted on other
conditions, add [alert rules](./notifications#rules).

Other guides:

- [Decide before you connect servers](./before-connecting): what to settle before connecting real servers, and why
- [Uptime monitors](./uptime-monitors): web address, port, and ping checks and heartbeats, pause monitors, read check history
- [Monitoring setup](./monitoring-setup): connect OpenTelemetry directly, diagnose collection, add capabilities to a Docker Collector
- [Header & body capture](./otel-instrumentation): see why a request failed
- [Automatic eBPF Observer](./ebpf-observer): API latency and traces on a Docker host
- [Upgrade and uninstall](./upgrade-uninstall): apply new versions, undo an installation
