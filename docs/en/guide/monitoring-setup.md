# Monitoring setup

Where to read depends on how you connect.

- **[Docker Collector](#collector-guide)**: check collection status in the setup guide and expand what it collects.
- **[Direct OpenTelemetry](#direct-otel)**: connect apps and servers outside Docker without a Docker Collector.

To install your first Docker Collector, follow the [Quick Start](./quickstart#docker).

## Docker Collector setup guide {#collector-guide}

A server with a Docker Collector shows **Docker Collector 설정 가이드** (Docker Collector setup guide) on
its **개요** (Overview) tab: at the top until setup is complete, then folded further down. It checks Docker Collector
installation, baseline collection, and automatic API request collection in order. When Java or Node.js containers are discovered, the same guide leads
straight into the optional header and body capture setup.

## Reading collection status

| Status | Meaning |
| --- | --- |
| **설치 대기** (awaiting install) | The Docker Collector has never reported. Shown in the server list and the setup guide alike. |
| **수신 대기** (waiting) | Nothing has been received yet. |
| **수신 끊김** (not receiving) | More than ten minutes have passed since the latest receipt. |

After installation, a connection is current when the Docker Collector contacted Web within the last two
minutes. Configuration is applied when the settings the Docker Collector reports match the requested
collection scope. EveryUp records the first and latest receipt for logs, traces, metrics, and
infrastructure data, and the screen refreshes them every five seconds.

Registering a target or adding a permission does not count as receiving data. Apply the export
settings in the app or Collector, then check **데이터 수신 확인** (data receipt). The status
only looks at when data last arrived, so **수집 중** (collecting) does not mean the connection is healthy right now.

::: tip Contacting Web but still waiting?
With an older Docker Collector, the configuration check may keep waiting even while it contacts Web. Update the
Docker Collector with the latest installation command.
:::

## Connecting capabilities to a Docker Collector

On the **개요** (Overview) tab of a server with a Docker Collector, use the buttons in its setup guide,
such as **Docker로 인프라 수집** (Collect infrastructure with Docker) or **Docker로 메트릭 수집** (Collect metrics with Docker), to connect a capability
that is not selected yet. In the dialog, click **적용 명령 받기** (Get apply command) for a new apply
command. The Docker Collector keeps its ID, key, and collection history. Run the
command on the host to enable the capability across that server's Docker Collector; apps do not need
a restart.

The **설치 명령 보기** (View install command) button in the server's header shows only before the Docker Collector
is installed. To reinstall later, use **다시 설치** (Reinstall) in the header's **Docker Collector 관리** (Manage Docker Collector, ⋮) menu.

**앱 연결** (Connect app) on a server's **API 요청** (API requests), **로그** (Logs), and **메트릭** (Metrics) tabs, and
**인프라 연결** (Connect infrastructure) on its **인프라** (Infrastructure) tab, are for [connecting directly](#direct-otel) without a Docker Collector.

### Before you choose a collection scope {#collection-scope}

This applies both when you install the Docker Collector and when you connect a capability later.

- **App metrics**: after enabling reception, configure the app or an OpenTelemetry Collector to export them.
- **API requests and logs**: selecting either also enables container state collection, which Docker discovery needs.
- **API requests**: this also installs the [eBPF Observer](./ebpf-observer), which collects response times and traces. It runs
  with permissions separate from the Docker Collector and finds container processes automatically, so there is no port list to maintain.
  It is not installed on servers with a kernel older than 5.8, except RHEL 8.
- **Infrastructure**: if the server already sends infrastructure through an OpenTelemetry Collector, you pick one
  [host metrics source](#host-metrics-source).
- **Program versions**: there is nothing to select; they appear on the [Versions](./versions) screen. Packages installed on the host need
  infrastructure or API requests, and programs in containers need container state.
- **Without container state**: apps sending data to the Docker Collector's OTLP gateway (`:4318`) each need a bearer token in their
  `Authorization` header. See the [Collector networking notes](../reference/collector#networking) for the command and exporter settings.

## Host metrics source {#host-metrics-source}

A server's host metrics (CPU, memory, disk) come from one place only. Whenever the Docker Collector's
infrastructure capability and an OpenTelemetry Collector (**인프라 연결**, Connect infrastructure) would
collect the same host, EveryUp asks you to keep one. Nothing is connected until you choose.

| Situation | Where you choose |
| --- | --- |
| Installing a Docker Collector on a server that already sends infrastructure through an OpenTelemetry Collector | **인프라를 수집할 Collector** (Collector for infrastructure) in the installation dialog (not asked for the **기본**, Basic, scope) |
| **인프라 연결** on a server whose Docker Collector already collects host metrics | The infrastructure connection dialog |
| Adding infrastructure to the Docker Collector of a server with an OpenTelemetry Collector | The capability dialog in the setup guide |
| Merging two servers | The **다른 서버 합치기** (Merge another server) dialog |

- Keeping the **Docker Collector** stops the OpenTelemetry Collector infrastructure resource. Data it
  already collected stays.
- Keeping the **OpenTelemetry Collector** removes infrastructure from the Docker Collector's
  collection. If the Docker Collector is already installed, run the apply command the dialog shows on
  that host.

## Merging servers on the same host {#same-host-merge}

If a host with a Docker Collector was also registered as a separate server, the same host appears as
two servers. Hosts connected as Docker environments in earlier versions become servers with the same
name after the upgrade; if a server with that name already exists, the new server gets a
` (2)` suffix. EveryUp never merges servers automatically.

Server names are unique across all servers, ignoring case and surrounding spaces. Groups from earlier
versions are gone. Servers that shared a name across groups are renamed during the upgrade instead of
merged: the oldest keeps its name, and the others get their old group's name appended, such as
`api-server (Staging)`. If that name is taken too, ` (2)` is added.

When a server with a Docker Collector and a directly registered server have the same name apart from a suffix
such as ` (2)`, the bottom of the **개요** (Overview) page in the sidebar lists them under **같은 호스트로 보이는 서버** (Servers that look like the same host). **서버 합치기** (Merge servers) opens the directly registered server with the
**다른 서버 합치기** (Merge another server) dialog and the other server already selected. If they are
different hosts, click **다른 호스트** (Different hosts); the answer applies to every user, so it is not asked again.
Servers with different names can be merged too: click **서버 설정** (Server settings, ⚙) in the server
header, then **다른 서버 합치기**.

- Every target of the selected server, including its containers and Docker Collector, moves to the
  current server, and the selected server is deleted. Its old addresses redirect to the remaining server.
- The Docker Collector keeps its ID and API key, so the host does not need a reinstall.
- A server can have one Docker Collector, so two servers that both have one cannot be merged.
- If both servers collect host metrics, choose one [host metrics source](#host-metrics-source).

## Connecting OpenTelemetry directly {#direct-otel}

Apps outside Docker send API requests, logs, and metrics directly through OpenTelemetry. Send server
resources through a standard OpenTelemetry Collector ([Linux](#linux-server), [Windows](#windows-server)).

| Data | Dashboard path |
| --- | --- |
| An app's API requests and traces, logs, and metrics | **서버** (Servers) › a server › **API 요청** (API requests), **로그** (Logs), or **메트릭** (Metrics) tab › **앱 연결** (Connect app) |
| [Server logs](#server-logs), without changing the app | **서버** (Servers) › a server › **로그** (Logs) tab › **앱 연결** (Connect app) |
| Server resources | **서버** (Servers) › a server › **인프라** (Infrastructure) tab › **인프라 연결** (Connect infrastructure) |

The same buttons on the server's **개요** (Overview) tab open the same dialogs. Traces are not connected
separately: receiving **API 요청** (API requests) also fills the app page's **트레이스** (Traces) tab.

### Connect an app {#connect-app}

1. Click **앱 연결** (Connect app) and choose the app name, the **연결 방법** (Connect through), and the data to receive. All three kinds are on.
   If you cannot change or restart the app, pick [**자동 수집**](#auto-collect) (Automatic collection).
2. Choose the server's operating system and the **실행 방법** (How it runs), then follow the steps on the screen. For
   an app that runs as a systemd service, as a Windows service, in IIS, or under PM2, enter the service name or the PM2
   app name and run the install command once. You cannot see the API Key again after closing the dialog.
3. Send the app one request and watch **수신 확인** (Receipt). Logs and API requests turn to **수집 중**
   (Collecting) within seconds, metrics after about a minute.

![The 앱 연결 (Connect app) dialog. It has the app name field, the 연결 방법 (Connect through) choice (Node.js, Python, Java, .NET, Go, automatic collection, already using OpenTelemetry, log files and system logs), API requests, logs, and metrics all turned on, a note that the API Key is shown only once, and the 연결 (Connect) button.](/images/monitoring-setup-connect-light.webp){.only-light width=672 height=500}
![The 앱 연결 (Connect app) dialog. It has the app name field, the 연결 방법 (Connect through) choice (Node.js, Python, Java, .NET, Go, automatic collection, already using OpenTelemetry, log files and system logs), API requests, logs, and metrics all turned on, a note that the API Key is shown only once, and the 연결 (Connect) button.](/images/monitoring-setup-connect-dark.webp){.only-dark width=672 height=500}

A server cannot have two apps with the same name (case and surrounding spaces are ignored). Entering an existing
name shows a link to that app and a button that turns on the data it does not send yet. For an app on another
server, move it with **다른 서버로 옮기기** (Move to another server) on its page.

To add data to a connected app, open a **연결 전** (Not connected) tab on the app's page or use **연결 추가**
(Connect more) on its connection line. The API Key stays the same. If the app runs as a service or under PM2, run the command on
the screen. If you start it from a terminal, remove the `OTEL_…_EXPORTER=none` line shown on the screen from its
environment and restart it.

If this server has a Docker Collector, connect containerized apps in
[detailed collection settings](./otel-instrumentation); the dialog has a button for it. If the same host's Docker
Collector is installed on another server, [merge the two servers](#same-host-merge) first.

### What the install command changes {#install-command}

It does not change the app's code, its start command, or the service's own configuration. Environment variables the app
already has stay, and only the needed values are added. If the app does not start normally again, the command undoes
everything and shows why. It waits up to 5 minutes for an app that is slow to start. OpenTelemetry is downloaded from the internet.

| How it runs | OpenTelemetry | Environment variables |
| --- | --- | --- |
| systemd service | `/opt/everyup` | `/etc/everyup/apps/<service name>.env` (only root can read it) |
| Windows service | `C:\Program Files\EveryUp` | The service's registry key (only administrators and the service's account can read it) |
| IIS | `C:\Program Files\EveryUp` | The application pool's environment variables |
| PM2 | `~/.pm2/everyup` | `<PM2 app name>.cjs` in the same folder (only the account that runs PM2 can read it) |

With PM2, the command adds an option that loads this file to the app's `node_args` and saves it with `pm2 save`. If your
ecosystem file sets `node_args`, copy the value shown at the end of the command into that file. Otherwise the app is
disconnected the next time you restart it from that file.

| Language | Supported versions |
| --- | --- |
| Node.js | 18.19 or later, 20.6 or later, 22 or later |
| Python | 3.9 or later |
| Java | 8 or later. Apps that run in Tomcat are supported too. |
| .NET | .NET 8 or later, .NET Framework 4.6.2 or later. Self-contained apps are not supported. |
| Go | 1.26 or later |

- You do not need to run the command again after deploying a new version of the app. Run it again after changing the
  version of Node.js, Python, or .NET itself. If you closed the dialog, **API Key 재발급** (Reissue API Key) gives you the
  command again.
- If the app already uses another tracing tool, such as Scouter, Pinpoint, WhaTap, Elastic APM, Datadog, or New Relic,
  the command changes nothing and shows why. Two of them in one app interfere with each other.
- The same goes for the Sentry packages for Node.js (`@sentry/node` and others) versions 8 to 10. Together, Sentry's
  error reports mix up the users of requests that arrive at the same time. Update to version 11 first. This also applies
  when you connect with **터미널** (Terminal).
- The versions of the packages a Python app already has do not change. Packages in the EveryUp folder are used only when
  the app does not have them.

### Disconnect an app {#app-remove}

This is for apps you connected by language. Run it on the app's server with the service name or the application pool name. It restarts the app once, and the app
stops sending data.

```bash
sudo rm /etc/everyup/apps/<service name>.env /etc/systemd/system/<service name>.service.d/zz-everyup.conf
sudo systemctl daemon-reload
sudo systemctl restart <service name>
```

On Windows, open Windows PowerShell as administrator. For IIS, use `-PoolName` instead of `-ServiceName`.

```powershell
& ([scriptblock]::Create((irm 'https://monitor.example.com/api/v1/collector/install.ps1'))) -ServiceName '<service name>' -Remove
```

For an app that runs under PM2, use the account that runs PM2.

```bash
{ echo 'globalThis.everyup={"remove":"<PM2 app name>"}'; curl -fsSL 'https://monitor.example.com/api/v1/collector/pm2.js'; } | node -
```

On Windows, run this in PowerShell.

```powershell
'globalThis.everyup={"remove":"<PM2 app name>"}', (irm 'https://monitor.example.com/api/v1/collector/pm2.js') | node -
```

After disconnecting every app on the server, you can also delete the `/opt/everyup`, `C:\Program Files\EveryUp`, or
`~/.pm2/everyup` folder. If the server sends [program versions](./versions), keep `/opt/everyup/versions.sh` and
`C:\Program Files\EveryUp\versions`.

### Connect without changing the app {#auto-collect}

If you cannot change the app's code or settings, or cannot restart it now, pick **자동 수집** (Automatic collection) under
**연결 방법** (Connect through). It works for any systemd service on Linux, whatever its language, including
Go. Enter the service name and run the install command once on the app's server. The app is not restarted.

| Data | What arrives |
| --- | --- |
| API requests | Method, path, status code, and response time. The other APIs and databases the app calls appear on the **트레이스** (Traces) tab. |
| Logs | The service's systemd log, which includes what the app prints to stdout and stderr. |

Metrics, query strings, headers, and bodies are not collected. If you need them, pick the app's language instead. Calls
between apps may not be joined into one trace.

- **Requirements**: an amd64 or arm64 server, Linux kernel 5.8 or newer (RHEL 8 or newer on RHEL-family servers) with BTF
  (`/sys/kernel/btf/vmlinux`), at least 600 MB of available memory (the `available` column of `free -m`), and `sudo`. If
  something is missing, the command changes nothing and shows why.
- **Tested distributions**: Ubuntu 22.04, Ubuntu 24.04, AlmaLinux 8, AlmaLinux 9
- **What it installs**: the OpenTelemetry Collector, and the eBPF Observer (the `everyup-ebpf` service), which watches the
  requests. A server has one of each, however many apps you connect.
- **Apps are told apart by the port they listen on.** Run the command again after changing an app's port. An app that
  listens only on ports from 32768 up cannot be connected.
- Connecting or disconnecting an app leaves out about 10 seconds of requests to the other apps connected this way. The first few
  seconds after an app restarts can be missing too.
- Apps that already use OpenTelemetry or another tracing tool are not connected.
- If the app handles HTTPS itself, see the [limits for HTTPS requests](./ebpf-observer#notes). Connect containerized apps
  with the [Docker Collector](./quickstart#docker).
- If the server runs out of memory, the eBPF Observer is stopped first. The memory it used (about 120 MB) takes about a
  second to come back, so a program that asks for a lot of memory in that second can be stopped too. The eBPF Observer
  starts again once at least 300 MB is available, but stays off if this keeps happening. Once there is
  enough memory, run the install command again or turn it on with `sudo systemctl restart everyup-ebpf`.

::: warning Node.js apps on a server that several people log in to
When the eBPF Observer attaches to a Node.js app, it briefly opens the app's debugger port (`127.0.0.1:9229`). During that
moment, another user on the same server who connects to the port can run code with the app's permissions. If the server has
users you do not trust, turn this off before connecting the app. Requests are still collected, but the APIs and databases a
Node.js app calls may not be joined to the request that caused them.

```bash
sudo mkdir -p /etc/systemd/system/everyup-ebpf.service.d
printf '[Service]\nEnvironment=OTEL_EBPF_NODEJS_ENABLED=false\n' | sudo tee /etc/systemd/system/everyup-ebpf.service.d/override.conf
sudo systemctl daemon-reload
```

If apps are connected already, also run `sudo systemctl restart everyup-ebpf`.
:::

To disconnect an app, run this on its server with your EveryUp address. The other apps stay connected, and the eBPF
Observer is removed with the last one.

```bash
curl -fsSL 'https://monitor.example.com/api/v1/collector/install.sh' | sudo sh -s -- 'https://monitor.example.com' remove '<service name>'
```

### Where to put the environment variables {#env-places}

Choosing **터미널** (Terminal) under **실행 방법** (How it runs) shows the environment variables and the run command. For
a container or Task Scheduler, put the same values in one of these places and restart the app. The `.env` file holds the
API Key, so make it readable only by the account that runs the app (`chmod 600 .env`).

**Docker Compose**: set `env_file` on the service and run `docker compose up -d`. The language's install and run
commands belong in the image.

```yaml
services:
  orders-api:
    env_file: .env
```

`docker run --env-file` keeps quotes as part of the value. If the app name is quoted, remove the quotes.

**Windows batch files and Task Scheduler**: write `%20` as `%%20` in a batch file, and set that batch file as the
program Task Scheduler starts.

```bat
set "OTEL_SERVICE_NAME=orders-api"
set "OTEL_EXPORTER_OTLP_ENDPOINT=https://monitor.example.com/api/v1/otlp"
set "OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf"
set "OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%%20<API Key>"
```

**A service that already uses OpenTelemetry**: change the values where its `OTEL_` variables are set now. In a systemd
unit's `Environment=`, write `Bearer%20` as `Bearer%%20`. systemd treats `%` as a special character and drops the
variable otherwise.

### When no data arrives {#no-data}

**수신 확인** (Receipt) shows why EveryUp refused data, and what to do, next to that kind of data. With a wrong or
missing API Key EveryUp cannot tell which app sent it, so while nothing has arrived it shows the sender's IP address
to administrators only. These records are cleared when Web restarts. If nothing arrives within two minutes, the dialog
lists what to check and a command that tests the address and key from the app's server.

EveryUp accepts OTLP/HTTP with **protobuf** only. It rejects JSON with `400`, and it does not accept gRPC or report it
as a reason. If you create the exporters in Node.js code, use the packages that end in `-proto`, such as
`@opentelemetry/exporter-trace-otlp-proto`, not `@opentelemetry/exporter-trace-otlp-http`: the `-http` packages send JSON
even with `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`.

**Reboots and power cuts**: when an app cannot reach EveryUp, it tries again for a few seconds up to about half a minute and then drops that data. If
the app starts before the network after a reboot, or a firewall on the way still remembers the connections from before a power cut, the requests and
logs of the first few seconds can be missing. Once EveryUp can be reached, new data arrives without restarting the app.

### When the app already sends data elsewhere {#keep-existing}

If you already use OpenTelemetry and want to keep the existing destination, add an EveryUp exporter
to your OpenTelemetry Collector. Changing the app's shared OTLP address can replace the existing destination.

## Connect a Linux server {#linux-server}

One command connects a server that does not use Docker. Open the server from **서버** (Servers), click **인프라 연결** (Connect
infrastructure) on its **인프라** (Infrastructure) tab, then **연결** (Connect) to get the install command. Run it once on the
server you are connecting, and CPU, memory, disk, and network values arrive every 30 seconds.

The command does the following:

1. Downloads and installs the official OpenTelemetry Collector package (`otelcol-contrib` 0.167.0) from GitHub. It picks deb or rpm and amd64 or arm64 by itself.
2. Saves its settings separately in `/etc/otelcol-contrib/everyup.yaml`. The file holds the API Key, so only root and the Collector can read it.
3. Validates the settings and starts the systemd service `otelcol-contrib`, which also starts after a reboot.
4. Sends the installed [program versions](./versions) and adds a systemd timer, `everyup-versions`, that sends them again every 50 minutes. Only root can
   change the script (`/opt/everyup/versions.sh`) and its settings with the API Key (`/etc/everyup/versions.conf`). If this step fails, the
   infrastructure connection stays.

- **Requirements**: Linux with systemd, `sudo`, `curl`, and network access from this server to the EveryUp address. No inbound port is opened.
- **Tested distributions**: Ubuntu 24.04, AlmaLinux 8 and 9
- **Servers that already run `otelcol-contrib`**: your settings and version stay as they are, and only EveryUp's settings are added. If the installed
  version is older than 0.167.0 and cannot read them, the command stops without changing anything. Upgrade the package and run it again.
- **If it fails**: the previous settings are restored and the reason is shown. You can run the command more than once.

Check the service and its log on the connected server:

```bash
systemctl status otelcol-contrib
sudo journalctl -u otelcol-contrib -n 50
```

### Servers without internet access {#linux-offline}

On a computer with internet access, download `otelcol-contrib_0.167.0_linux_amd64.deb` (or `.rpm`, `arm64`) from the
[0.167.0 release](https://github.com/open-telemetry/opentelemetry-collector-releases/releases/tag/v0.167.0), copy it to the server,
and install it. The EveryUp command then skips the download and only applies the settings.

```bash
sudo dpkg -i otelcol-contrib_0.167.0_linux_amd64.deb   # Ubuntu, Debian
sudo rpm -U otelcol-contrib_0.167.0_linux_amd64.rpm    # RHEL, Rocky, AlmaLinux
```

### Upgrade and remove {#linux-upgrade}

After upgrading EveryUp, reissue the API Key on the **인프라** tab and run the new command. The Collector moves to the version that
EveryUp release uses. Upgrade a Collector you share with other settings yourself.

If only EveryUp used the Collector, remove the package. Disconnect apps that use [automatic collection](#auto-collect) and [databases](./databases#disconnect) first.

```bash
sudo dpkg -P otelcol-contrib    # Ubuntu, Debian
sudo rpm -e otelcol-contrib     # RHEL, Rocky, AlmaLinux
sudo rm -rf /etc/otelcol-contrib /var/lib/otelcol-contrib /etc/tmpfiles.d/everyup-logs-*.conf
```

If you share it, delete `--config=/etc/otelcol-contrib/everyup.yaml` from `/etc/otelcol-contrib/otelcol-contrib.conf`, restart
the service, and then delete `everyup.yaml`.

The timer that sends [program versions](./versions) is removed separately.

```bash
sudo systemctl disable --now everyup-versions.timer
sudo rm -f /etc/systemd/system/everyup-versions.* /etc/everyup/versions.conf /opt/everyup/versions.sh
sudo rmdir --ignore-fail-on-non-empty /etc/everyup /opt/everyup
sudo systemctl daemon-reload
```

## Connect a Windows server {#windows-server}

A Windows server also takes one command. On the result screen of **인프라 연결** (Connect infrastructure), switch **실행 방법** (Run with) to
**Windows** and copy the command. On the server, right-click **Windows PowerShell**, choose **Run as administrator**, and paste it.

The command does the following.

1. Downloads the official OpenTelemetry Collector installer (`otelcol-contrib` 0.167.0 MSI) from GitHub and installs it. It detects x64 and arm64.
2. Saves its settings in `C:\Program Files\OpenTelemetry Collector\everyup.yaml`. The file holds the API key, so only SYSTEM and administrators can read it.
3. Checks the settings and starts the Windows service `otelcol-contrib`. It keeps running after a restart.
4. Sends the installed [program versions](./versions) and adds a scheduled task, `EveryUp versions`, that sends them again every 50 minutes. The script and
   the API key are in `C:\Program Files\EveryUp\versions`, which only SYSTEM and administrators can open. If this step fails, the
   infrastructure connection stays.

- **Requirements**: Windows Server 2016 or later, administrator rights, and network access from this server to the EveryUp address. No inbound port is opened.
- **Tested versions**: Windows Server 2022, Windows Server 2025
- **Servers that already use `otelcol-contrib`**: the existing settings and version stay as they are, and only the EveryUp settings are added.
- **Servers with another distribution (such as `otelcol`) installed from an MSI**: the two MSIs cannot be installed together, so the command stops without changing anything.
- **If it fails**: the previous settings are restored and the reason is shown. You can run the command as many times as you like.

Windows has no load average, so the CPU chart does not show one. Check the service and its log on the server:

```powershell
Get-Service otelcol-contrib
Get-WinEvent -MaxEvents 20 -FilterHashtable @{ LogName = 'Application'; ProviderName = 'otelcol-contrib' }
```

### Windows servers without internet access {#windows-offline}

On a computer with internet access, download `otelcol-contrib_0.167.0_windows_x64.msi` from the
[0.167.0 release](https://github.com/open-telemetry/opentelemetry-collector-releases/releases/tag/v0.167.0), copy it to the server, and
double-click it to install. Then run the EveryUp command. It skips the download and only applies the settings.

### Upgrade and remove on Windows {#windows-upgrade}

Upgrade the [same way as on Linux](#linux-upgrade). To remove a Collector that only EveryUp uses, run this in PowerShell as administrator.

```powershell
Get-Package 'OpenTelemetry Collector*' | Uninstall-Package
Remove-Item -Recurse 'C:\Program Files\OpenTelemetry Collector'
```

The scheduled task that sends [program versions](./versions) is removed separately.

```powershell
Unregister-ScheduledTask -TaskName 'EveryUp versions' -Confirm:$false
Remove-Item -Recurse 'C:\Program Files\EveryUp\versions'
if (-not (Get-ChildItem 'C:\Program Files\EveryUp')) { Remove-Item 'C:\Program Files\EveryUp' }
```

## Connect server logs {#server-logs}

You can follow the logs a server already writes without changing any app: log files and systemd services on Linux, log
files and event logs on Windows. Each app gets its own logs. The server does not need an OpenTelemetry Collector yet.

1. On the server's **로그** (Logs) tab, select **앱 연결** (Connect app), enter an app name, and pick **로그 파일 · 시스템 로그** (Log files · system logs) under **연결 방법** (Connect through).
2. Pick the operating system and the kind of log, then enter the log to collect.
3. Run the install command from the screen once on the server that has the log. Logs written after you run it are collected.

| Kind of log | What to enter | Example |
| --- | --- | --- |
| **로그 파일** (Log file) | The full path, with `*` where the name changes | `/var/log/nginx/*.log`, `C:\inetpub\logs\LogFiles\W3SVC1\*.log` |
| **systemd 서비스** (systemd service) | The service name | `nginx` |
| **Windows 이벤트 로그** (Windows event log) | The event log name | `Application`, `System` |

Connect each app separately. Every command adds one `everyup-logs-<app ID>.yaml` file and leaves the logs you connected
before and the [infrastructure connection](#linux-server) as they are.

- **Level**: taken from a level marker such as `ERROR`, `WARN`, or `[crit]` in the first 80 bytes of the line, or INFO without one. JSON logs use
  their `level` or `severity` value. In nginx and Apache access logs a status of 500 or higher is ERROR, and words in the request path do not
  affect the level. Container logs follow the same rule. Windows events, and lines sent to systemd with a level, keep their own level.
- **Multi-line logs**: each line of a file is one log, so a stack trace arrives as separate lines.
- **Restarts and rotation**: the Collector remembers how far it has read, so it continues after a restart or a log rotation. It
  also reads the rest of a rotated file whose name ends in a number or a date, such as `app.log.1` or `app.log-20270101`. While EveryUp is
  unreachable, logs wait on the server and are sent later. A file that is rotated and compressed while the Collector is stopped cannot be
  read, so with `compress` in `logrotate`, use `delaycompress` too. With `copytruncate`, lines written at the moment the file is emptied can be missing.
- **Windows events**: events that the Collector itself writes are not collected. Look at them [on the server](#windows-server). When Windows cannot find
  the message of an event, only the values stored in the event are shown.
- **Reboots and power cuts**: the Collector starts with the server and continues where it stopped. For systemd logs, the last lines of a service
  that stops later than the Collector during a shutdown can be missing. After a sudden power cut, a few seconds of file logs from just before
  the cut and just after the restart can be missing, and some of the last systemd logs or Windows events can arrive twice.

### Read access on Linux {#server-logs-permission}

The Collector runs as the `otelcol-contrib` user, not as root. The command lets that user read the logs you picked and prints what
it changed.

- For systemd logs it adds the user to the `systemd-journal` group. For logs the `adm` group can read, such as those under `/var/log` on
  Ubuntu and Debian, it adds the user to `adm`.
- For other files it adds read access (an ACL) to that log folder only. Files created by a rotation get it too. Some servers, such as the RHEL
  family, reset the permissions of log folders at every boot, so the command also creates `/etc/tmpfiles.d/everyup-logs-<app ID>.conf` to keep the access.
- If the user still cannot read a file, the command names the file and changes nothing. Often a parent folder is closed.

### Log files on Windows {#server-logs-windows}

- **문자 인코딩** (Character encoding): pick UTF-8, CP949 (EUC-KR), or UTF-16. If the file is written in another one, the command stops and
  tells you which to pick.
- **Apps that rename or delete their logs**: the Collector opens each file briefly once a second. An app may fail to rename or delete the
  file at that moment, so prefer logs that start a new file each day.
- **IIS** writes its log in batches, so requests can take about a minute to appear.

### Disconnect a log {#server-logs-remove}

Replace that app's file with an empty configuration and restart the service. The app ID is the last part of the app page's address. If this
is all the Collector does, [remove the package](#linux-upgrade) instead.

```bash
echo '{}' | sudo tee /etc/otelcol-contrib/everyup-logs-<app ID>.yaml
sudo systemctl restart otelcol-contrib
```

```powershell
Set-Content 'C:\Program Files\OpenTelemetry Collector\everyup-logs-<app ID>.yaml' '{}'
Restart-Service otelcol-contrib
```

### Reissue the API key {#server-logs-rotate}

Reissuing the API key on the app page shows the same steps as connecting, with the new key. Enter the logs you were collecting and run the new
install command. Logs written between the reissue and the new command wait on the server and are sent then.

## Choose the time range {#time-range}

On server, app, and container screens, pick the time to look at on the right end of the tab row. On screens without tabs, it is to the right of
the chart title. The default is the last 6 hours, or the last 24 hours on a **로그** (Logs) tab.

- **Recent**: click **1시간** (1 hour), **6시간** (6 hours), **24시간** (24 hours), or **7일** (7 days), or open the calendar button for a list
  from **최근 15분** (Last 15 minutes) to **어제** (Yesterday). Server resource screens go up to **최근 1년** (Last year).
- **A past time**: open the calendar button, enter **시작** (Start) and **끝** (End), and click **적용** (Apply).
- **Step back and forward**: the arrows on either side move by the length you are viewing.
- **Zoom in on a chart**: drag across the part you want with a mouse. Every chart and list on the screen changes to that time. The shortest
  range is 5 minutes, and Esc cancels a drag.
- **Go from a chart to the logs of one moment**: click a point on a chart to keep its value on screen. **이 시각의 로그 보기** (Logs at this time) and
  **이 시각의 API 요청 보기** (API requests at this time) open what was recorded within five minutes of it. On a Docker server, the **인프라**
  (Infrastructure) tab also has **이 시각의 컨테이너 보기** (Containers at this time). On the keyboard, choose a point with the left and right arrow
  keys and press Enter.

While you view a past time, automatic refresh and live logs are off, and cards show the average and maximum of that time instead of current
values. **되돌리기** (Undo) returns to the time you viewed before, and turning automatic refresh on returns to now.

The time you chose stays when you switch tabs or open a container. To find what caused a CPU spike:

1. On the server's **인프라** (Infrastructure) tab, drag across the spike in the CPU chart to zoom in.
2. Click **컨테이너별로 보기** (View by container). Containers with the highest average in that time come first. Status and response time
   are current values.
3. Open a container and read the logs of the same time on its **로그** (Logs) tab.

The URL keeps the time you chose. Send the address of a screen showing a past time, and whoever opens it sees the same moment.

For ranges longer than 7 days, server resources show the average and the maximum of each hour or day as one point.
If the start of a range has no records, the empty part says how many days that data is kept. Change the number of days under [retention](../reference/web#retention).

## Explore logs

A server's **로그** (Logs) tab lists the logs of all its apps and containers together, newest first. The chart shows when
logs increased, and **대상별 로그** (Logs by target) next to it shows which app or container the errors come from. Click a name there,
or pick one in the select box at the top left, to see only its logs.

Click a bar of the chart to keep only the logs of that time; **대상별 로그** then shows the counts of that time too. **자주 발생한 오류·경고** (Frequent errors and warnings) counts messages
that differ only in numbers or IDs as one, the most frequent first; click a row to see its logs. The **로그** tab of an app or container
page works the same way.

With a very large number of logs, a search over a long range may not finish. Choose a shorter range or a single target.

## Explore API requests

A server's **API 요청** (API requests) tab shows the requests that all its apps and containers received. **요청 추이** (Request trend) shows when
errors rose or responses slowed down, and **대상별 요청** (Requests by target) next to it shows which app or container is behind it. The small bars under each name
are its requests, with errors in red. Click a name there, or pick one in the select box at the top left, to see only its requests.

Click one interval of the chart, and **오류 유형** (Error types), **Endpoint**, and **전체 요청** (All requests) below keep only the requests of that time.
The figures in **대상별 요청** change to that time as well.
Click an error type or an endpoint to open its latest requests in place. Click a request that has a trace to see which step was slow.

## Explore metrics

A server's **메트릭** (Metrics) tab shows all of its apps and containers on one page. Anything that is down, over an
alert threshold, or using 90% or more of its memory limit comes first, the first two with a large chart. The rest get one row each.
Pick an app or container in the select box at the top left to narrow the tab to it.
Each app and container page also has its own **메트릭** tab.
A single app or container always gets a large chart, even when nothing is wrong: its API response time, or its memory if it does not send that metric.

### Look at one metric closely

Click a small chart and it grows in place. To shrink it again, go back in your browser. If a row opened up, **접기** (Collapse) works too.
With two or more series, a table under the chart lists the current, minimum, maximum and average value of each. The info button next to the title shows the original metric name and when it was last received.

Click a point on the large chart to open [the logs and API requests of that time](#time-range).

Click **필터** (Filter) to adjust these controls:

- **Attribute 필터** (Attribute filters): enter a key, value and value type, then click **필터 적용** (Apply filter). All conditions must match, with up to eight conditions. String `"1"` and number `1` are distinct.
- **시리즈 선택** (Series selection): search attribute combinations and select up to six series. The list shows the first 200 matches; narrow the attribute filters to find others. **기본값으로 되돌리기** (Reset to default) selects the first six series matching the current filters.
- **원값** (Raw value) and **초당 증가량** (Increase per second): available for a sum, which starts with the increase per second. The increase is calculated only for monotonic sums. Delta values are divided by their collection interval in seconds; cumulative values use the difference between consecutive points of the same stream divided by elapsed seconds.

The target, enlarged metric, filters, series selection and value mode are stored in the URL with the [time you chose](#time-range).
Periods are relative to the time the page opens.

### Histogram distributions

A histogram's **선택한 시리즈의 값 분포**
(Selected series distribution over the period) uses the same filters, series and time window as the chart.
The line shows the p95 of each received point; distribution p50, p95 and p99 come from stored buckets.

### When the increase per second is available

Rate calculation requires the SDK's aggregation temporality, monotonic flag and start timestamp.
Instances must identify distinct resources, for example with `service.instance.id`. Use raw values for sums received by earlier versions, which did not store these fields.
Points with missing starts, detected resets or overlaps have no rate. Alert thresholds remain based on raw values.
See the [OpenTelemetry metrics data model](https://opentelemetry.io/docs/specs/otel/metrics/data-model/) for the underlying semantics.

### Display limits

When there are more points than a chart can draw, it shows the lowest and the highest value of each short interval, or the last
value for totals that only grow. Summary averages are based on the displayed points. Distributions cover the selected series over the full query period, but show a
limit message instead of statistics when more than 50,000 points match.

Every combination of attributes makes a series. An app can start 5,000 new series in 24 hours; beyond that, only the series it
already has keep being stored. The metrics tab shows a notice, and Web writes it to its log. Do not put values that keep growing
in number, such as request or user IDs, in metric attributes.

## Detailed header and body capture

Select the Java or Node.js containers you want to change and choose **변경 사항 확인** (Review changes) to confirm the
restart scope. Run `everyup-otel plan` on the server to validate the actual Compose project before
applying it. Web tracks the apply, verification, and recovery result for each run. See
[Header & body capture](./otel-instrumentation) for details.
