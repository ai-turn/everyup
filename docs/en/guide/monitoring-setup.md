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
| **수집 지연** (delayed) | More than ten minutes have passed since the latest receipt. |

After installation, a connection is current when the Docker Collector contacted Web within the last two
minutes. Configuration is applied when the settings the Docker Collector reports match the requested
collection scope. EveryUp records the first and latest receipt for logs, traces, metrics, and
infrastructure data, and the screen refreshes them every five seconds.

Registering a target or adding a permission does not count as receiving data. Apply the export
settings in the app or Collector, then check **데이터 수신 확인** (data receipt). Waiting and delayed
describe receipt history; they do not mean the connection is healthy right now.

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

The connect buttons on a server's **API 요청** (API requests), **로그** (Logs), **메트릭** (Metrics), and
**인프라** (Infrastructure) tabs, such as **로그 연결** (Connect logs), handle direct connections only. Connect a
new app or add data to an app already connected to that server. When you finish, EveryUp opens the app's page.

### Before you choose a collection scope {#collection-scope}

This applies both when you install the Docker Collector and when you connect a capability later.

- **App metrics**: after enabling reception, configure the app or an OpenTelemetry Collector to export them.
- **API requests and logs**: selecting either also enables container state collection, which Docker discovery needs.
- **API requests**: this also installs the [eBPF Observer](./ebpf-observer), which collects response times and traces. It runs
  with permissions separate from the Docker Collector and finds container processes automatically, so there is no port list to maintain.
- **Infrastructure**: if the server already sends infrastructure through an OpenTelemetry Collector, you pick one
  [host metrics source](#host-metrics-source).
- **Without container state**: apps sending data to the Docker Collector's OTLP gateway (`:4318`) each need a bearer token in their
  `Authorization` header. See the [Collector networking notes](../reference/collector#networking) for the command and exporter settings.

## Host metrics source {#host-metrics-source}

A server's host metrics (CPU, memory, disk) come from one place only. Whenever the Docker Collector's
infrastructure capability and an OpenTelemetry Collector (**인프라 연결**, Connect infrastructure) would
collect the same host, EveryUp asks you to keep one. Nothing is connected until you choose.

| Situation | Where you choose |
| --- | --- |
| Installing a Docker Collector on a server that already sends infrastructure through an OpenTelemetry Collector | **호스트 지표 출처** (Host metrics source) in the installation dialog (not asked for the **기본**, Basic, scope) |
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
such as ` (2)`, the bottom of the **개요** (Overview) page in the sidebar lists them under **같은 호스트 후보** (Possible same host). **합치기** (Merge) opens the directly registered server with the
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

Apps outside Docker send logs, traces, and metrics directly through OpenTelemetry. Send server
resources through a standard OpenTelemetry Collector ([Linux](#linux-server), [Windows](#windows-server)). Choose a connection path for the data you need:

| Data | Dashboard path |
| --- | --- |
| Logs | **서버** (Servers) › a server › **로그** (Logs) tab › **로그 연결** (Connect logs) |
| API requests and traces | **서버** (Servers) › a server › **API 요청** (API requests) tab › **API 요청 연결** (Connect API requests) |
| App metrics | **서버** (Servers) › a server › **메트릭** (Metrics) tab › **메트릭 연결** (Connect metrics) |
| Server resources | **서버** (Servers) › a server › **인프라** (Infrastructure) tab › **인프라 연결** (Connect infrastructure) |

A connection starts where its data will show. The same buttons on the server's **개요** (Overview) tab
open the same dialog in that tab. Traces are not connected separately: connecting **API 요청** (API
requests) also fills the app page's **트레이스** (Traces) tab.

To add another kind of data to an app you already connected, open the app's page and use a **연결 전**
(Not connected) tab or **연결 추가** (Connect more) on its connection line. When two or more kinds are
missing, **연결 추가** opens a menu to pick one. The dialog's **기존 앱** (Existing app) option lists only
this server's apps; for an app on another server, move it here first with **다른 서버로 옮기기** (Move to
another server) on its page.

Every connection dialog starts with **적용 범위** (Scope): what it applies to and what the app or server
has to do. If this server has a Docker Collector, connect containerized apps through it, as the
dialog suggests. If the same host's Docker Collector is installed on another server,
[merge the two servers](#same-host-merge) first.

![The API 요청 연결 (Connect API requests) dialog. Its first line, the scope, says the connection covers this one app and needs an app restart, and expands for details. Below are the new or existing app choice, the app name field, a note that the API Key is shown only once, and the 연결 (Connect) button.](/images/monitoring-setup-connect-light.webp){.only-light width=672 height=410}
![The API 요청 연결 (Connect API requests) dialog. Its first line, the scope, says the connection covers this one app and needs an app restart, and expands for details. Below are the new or existing app choice, the app name field, a note that the API Key is shown only once, and the 연결 (Connect) button.](/images/monitoring-setup-connect-dark.webp){.only-dark width=672 height=410}

Connecting an app shows its export address and API Key. If you are new to OpenTelemetry, follow the
Java, Node.js, or Go guidance to connect the SDK and exporters. Environment variables alone do not
send data. Direct OTLP logs also need the logging library's OTel bridge or appender.

EveryUp accepts OTLP/HTTP with **protobuf** only. It rejects JSON with `400` and does not accept gRPC. If you create
the exporters in Node.js code, use the packages that end in `-proto`, such as `@opentelemetry/exporter-trace-otlp-proto`,
not `@opentelemetry/exporter-trace-otlp-http`: the `-http` packages send JSON even with
`OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`. Automatic instrumentation, where your code creates no exporter,
sends protobuf with the environment variables shown on the screen.

If you already use OpenTelemetry and want to keep the existing destination, add an EveryUp exporter
to your OpenTelemetry Collector. Changing the app's shared OTLP address can replace the existing destination.

Adding a capability to an app connected directly through OpenTelemetry keeps the existing ID and
API Key and adds only the required data permission. Configure export for that signal in the app
or Collector, then restart or redeploy. Generate requests or logs, or wait for the metric collection
interval, and check **데이터 수신 확인** for receipt.

## Connect a Linux server {#linux-server}

One command connects a server that does not use Docker. Open the server from **서버** (Servers), click **인프라 연결** (Connect
infrastructure) on its **인프라** (Infrastructure) tab, then **연결** (Connect) to get the install command. Run it once on the
server you are connecting, and CPU, memory, disk, and network values arrive every 30 seconds.

The command does the following:

1. Downloads and installs the official OpenTelemetry Collector package (`otelcol-contrib` 0.167.0) from GitHub. It picks deb or rpm and amd64 or arm64 by itself.
2. Saves its settings separately in `/etc/otelcol-contrib/everyup.yaml`. The file holds the API Key, so only root and the Collector can read it.
3. Validates the settings and starts the systemd service `otelcol-contrib`, which also starts after a reboot.

- **Requirements**: Linux with systemd, `sudo`, `curl`, and network access from this server to the EveryUp address. No inbound port is opened.
- **Tested distributions**: Ubuntu 24.04, AlmaLinux 9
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

If only EveryUp used the Collector, remove the package:

```bash
sudo dpkg -P otelcol-contrib    # Ubuntu, Debian
sudo rpm -e otelcol-contrib     # RHEL, Rocky, AlmaLinux
sudo rm -rf /etc/otelcol-contrib
```

If you share it, delete `--config=/etc/otelcol-contrib/everyup.yaml` from `/etc/otelcol-contrib/otelcol-contrib.conf`, restart
the service, and then delete `everyup.yaml`.

## Connect a Windows server {#windows-server}

A Windows server also takes one command. On the result screen of **인프라 연결** (Connect infrastructure), switch **실행 방법** (Run with) to
**Windows** and copy the command. On the server, right-click **Windows PowerShell**, choose **Run as administrator**, and paste it.

The command does the following.

1. Downloads the official OpenTelemetry Collector installer (`otelcol-contrib` 0.167.0 MSI) from GitHub and installs it. It detects x64 and arm64.
2. Saves its settings in `C:\Program Files\OpenTelemetry Collector\everyup.yaml`. The file holds the API key, so only SYSTEM and administrators can read it.
3. Checks the settings and starts the Windows service `otelcol-contrib`. It keeps running after a restart.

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

## Explore metrics

A server's **메트릭** (Metrics) tab charts every metric its apps and containers send, grouped by target. Metrics over
their threshold come first. Pick an app or container in the select box at the top left to narrow the tab to it.
Each app and container page also has its own **메트릭** tab.

### Look at one metric closely

Click the expand button at the top right of a chart to open that metric on its own and adjust these controls:

- **Attribute 필터** (Attribute filters): enter a key, value and value type, then click **필터 적용** (Apply filter). All conditions must match, with up to eight conditions. String `"1"` and number `1` are distinct.
- **시리즈 선택** (Series selection): search attribute combinations and select up to six series. The list shows the first 200 matches; narrow the attribute filters to find others. **기본 선택** (Default selection) selects the first six series matching the current filters.
- **원값** (Raw value) and **초당 증가량** (Increase per second): available in the individual view of a sum, which opens with the increase per second. The increase is calculated only for monotonic sums. Delta values are divided by their collection interval in seconds; cumulative values use the difference between consecutive points of the same stream divided by elapsed seconds.

The period, target, individual view, filters, series selection and value mode are stored in the URL.
Periods are relative to the time the page opens.

### Histogram distributions

A histogram's **선택한 시리즈의 기간 분포**
(Selected series distribution over the period) uses the same filters, series and time window as the chart.
The line shows the p95 of each received point; distribution p50, p95 and p99 come from stored buckets.

### When the increase per second is available

Rate calculation requires the SDK's aggregation temporality, monotonic flag and start timestamp.
Instances must identify distinct resources, for example with `service.instance.id`. Use raw values for sums received by earlier versions, which did not store these fields.
Points with missing starts, detected resets or overlaps have no rate. Alert thresholds remain based on raw values.
See the [OpenTelemetry metrics data model](https://opentelemetry.io/docs/specs/otel/metrics/data-model/) for the underlying semantics.

### Display limits

Charts show the latest 5,000 points of the selected series, and summary averages are based on the displayed points. Narrow the period or attribute filters when
this limit is exceeded. Distributions cover the selected series over the full query period, but show a
limit message instead of statistics when more than 50,000 points match.

## Detailed header and body capture

Select the Java or Node.js containers you want to change and choose **변경 사항 확인** (Review changes) to confirm the
restart scope. Run `everyup-otel plan` on the server to validate the actual Compose project before
applying it. Web tracks the apply, verification, and recovery result for each run. See
[Header & body capture](./otel-instrumentation) for details.
