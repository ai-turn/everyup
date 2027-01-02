# Uptime monitors

Uptime monitors check web addresses, server ports, and hosts (by ping) on a schedule. Web performs
the checks, so the target does not need a Collector. Container status comes from the
[Docker Collector](./quickstart#docker) and appears in the server's **컨테이너** (Containers) tab; you do not need to add
containers again as uptime monitors. When a container goes down, the [Container down](./notifications#container-down) rule,
which is on from the start, sends the alert.

## Add a monitor

Open a server from **서버** (Servers), click **업타임 모니터 추가** (Add uptime monitor) on its **업타임** (Uptime) tab, fill in the fields below, and click **추가** (Add).
On a server with nothing connected yet, the same button is on its **개요** (Overview) tab. Nothing is installed on the server.
Tick **장애가 생기면 알림** (Alert on outage) to create an [alert rule](#alerts) for this monitor too.
It is on by default. If no alert channel is enabled yet, alerts start once you add one.

| Field | Description |
| --- | --- |
| **이름** (Name) | Shown on screen and in alerts |
| **방식** (Type) | **웹 주소 (HTTP)** (Web address), [**포트** (Port)](#port), **Ping**, or [**하트비트** (Heartbeat)](#heartbeat). It cannot be changed later. |
| **URL** | For a web address, the full address to check (e.g. `https://api.example.com/health`) |
| **호스트** (Host) | For a port or ping, the name or IP address of the server (e.g. `10.0.0.5`) |
| **확인할 서비스** (Service to check), **포트** (Port) | For a port, pick SMB, Remote Desktop, SSH, or a database and the port is filled in. If yours is not listed, type the number. |
| **체크 주기** (Check interval) | In seconds. Default 30, minimum 5. |
| **성공 상태 코드** (Success status code) | A web address passes when its code matches this value. Default 200. |
| **타임아웃** (Timeout) | A check fails if there is no response in this time. Default 5 seconds. |

A port check passes when the connection succeeds. It does not log in, so it needs no account.
A ping check passes when one echo request gets a reply within the timeout.

::: tip If Ping fails, check socket permissions
Ping uses an unprivileged ICMP socket, so it needs no root. Docker 20.10 and later allow this socket
in containers, so it works in the shipped image without extra setup. If another runtime such as
Kubernetes reports **Ping을 보낼 권한이 없습니다** (Not permitted to send pings), include the container's group (GID 1000 in the
default image) in the kernel setting `net.ipv4.ping_group_range`. Windows offers no such socket, so a
binary run directly on Windows fails with **이 환경에서는 Ping을 보낼 수 없습니다** (Ping is not available here);
run ping monitors from the Docker image.
:::

### Servers without an HTTP health check {#port}

For a server that runs no web service, set **방식** (Type) to **포트** (Port) and check a port the server always keeps open.

| Server | Service to check |
| --- | --- |
| Windows server | **원격 데스크톱** (Remote Desktop, 3389), or **SMB** (445) if it shares files |
| Linux server | **SSH** (22) |
| Database | **PostgreSQL** (5432), **MySQL** (3306), **SQL Server** (1433), **Redis** (6379) |

The Windows firewall often blocks ping, so a port check is more reliable there. If the server is on a private
network, set up [Checking internal addresses](#private-addresses) first.

::: warning Do not open SMB to the internet
Keep SMB (445) and Remote Desktop (3389) reachable from the internal network only. Never open the firewall to the
internet so that EveryUp can check them.
:::

### HTTP advanced settings {#http-advanced}

Expand **고급** (Advanced) on a web address monitor to change the fields below. While it is folded, any
setting that differs from the default is summarized next to **고급**.

| Field | Description |
| --- | --- |
| **응답 키워드** (Response keyword) | **포함** (Contains): the response body must contain this text. **미포함** (Does not contain): it must not. |
| **메서드** (Method) | `GET` (default), `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` |
| **헤더** (Headers) | One `Name: value` per line (e.g. `Authorization: Bearer …`) |
| **바디** (Body) | Request body sent with `POST`, `PUT`, `PATCH`, or `DELETE` |

Only the first 64 KB of the response is searched, and matching ignores case unless you tick **대소문자 구분** (Case sensitive).
A keyword mismatch records the check as failed, and the outage history shows the reason, such as
`응답 바디에 키워드 "ok"가 없습니다` (the keyword "ok" is not in the response body). If the status code check fails first, the keyword is not checked.

Values of headers whose name contains `auth`, `token`, `secret`, `key`, `cookie`, or `password` are
stored encrypted and shown as `***` on screen and in API responses. Leaving `***` unchanged when
editing keeps the stored value.

### Checking internal addresses {#private-addresses}

By default, `localhost` and private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) are
rejected for security. To check internal services directly, for example in a home lab or an office
network, add this to `.env` next to `docker-compose.yml` and run `docker compose up -d`.

```bash
# .env
EVERYUP_ALLOW_PRIVATE_NETWORKS=true
```

The setting applies to uptime monitors (web address, port, and ping) and to the webhook, email (SMTP), and
ntfy addresses of [notification channels](./notifications), so an office SMTP relay or a LAN ntfy
server works too.

Link-local addresses
(`169.254.0.0/16`, `fe80::/10`) and cloud metadata addresses (`169.254.169.254`, `fd00:ec2::254`,
`100.100.100.200`) are always rejected. Without the setting, entering an internal address makes the
add form explain how to enable it.

If you enter a name such as `db01`, the EveryUp container must be able to resolve it. If you see **주소를 찾지 못했습니다**
(Address not found), enter the IP address instead.

Monitor internal services that the Web container cannot reach
with the [Docker Collector](./quickstart#docker).

## Status and management

### Monitor list

A server's **업타임** (Uptime) tab lists the uptime monitors added to that server, with their type and check address. View Docker Collector response checks and container state in
the server's **컨테이너** (Containers) tab.

Counts for **장애** (down), **정상** (healthy), **확인 대기** (pending), and **일시정지** (paused) appear
at the top. Click a count to filter by that state. The uptime column shows the 90-day value with the 24-hour value below it. Average response time covers
successful checks in the last 24 hours.

### Automatic refresh

The list and the monitor page refresh automatically every 30 seconds by default. Check the last
successful refresh time, turn automatic refresh off, or click **새로고침** (Refresh) to refresh manually.
Automatic requests pause in hidden browser tabs and resume with a refresh when the tab becomes visible.
If a refresh fails, the last loaded data stays on screen with a notice that it is not current.

### Recent checks and outages

Both the table and cards show **최근 체크** (Recent checks): up to 10 check results and the latest outcome.
Hover over the check strip, or focus it and use the arrow keys, to inspect an exact timestamp and
the full message. An ongoing outage shows its duration next to the status; hover over or focus the
duration to inspect its start time. Click the target name for response trends and 90-day history.

### Monitor settings

Use **일시정지** (Pause) to stop checks and **재개** (Resume) to restart them. On the monitor's page, use
**수정** (Edit) on the connection line, and the more (⋮) menu for **다른 서버로 옮기기** (Move to another server)
or **삭제** (Delete).

### Response times and outages

The monitor page’s **체크 응답 시간** (Check response time) chart defaults to the last **6 hours**, averaged
every 5 minutes. [Choose another time](./monitoring-setup#time-range) in the card, and the interval follows its length.
The summary shows failed checks out of the total, plus the mean and p95 for successful responses.

Hover over the chart, or focus it and use the left and right arrow keys, to inspect a bucket's
average and check/failure counts. Click a point to open [the logs and API requests of that time](./monitoring-setup#time-range). Outages have a shaded background. Where no data was collected,
the line breaks and the tooltip shows **수집 기록 없음** (No data collected).

## Heartbeat: watch scheduled jobs {#heartbeat}

Work that EveryUp cannot check from outside, such as backups and cron jobs, can report in instead: the
job calls an EveryUp URL when it finishes. If no signal arrives in time, EveryUp records an outage.


1. In **업타임 모니터 추가** (Add uptime monitor), set **방식** (Type) to **하트비트 (작업이 신호를 보냄)** (Heartbeat).
2. Enter **작업 주기** (Job interval, how often the job runs, 30 seconds to 31 days) and **유예 시간** (Grace period, how long a late job is tolerated), then click **모니터 추가** (Add monitor).
3. Copy the **하트비트 URL** (Heartbeat URL) from the monitor page and call it at the end of the job. **명령 예시** (Command examples) has ready-to-copy curl and crontab lines.

![Copy button for the heartbeat URL and an example curl command](/images/guide/heartbeat-monitor-light.webp){.only-light width=713 height=280}
![Copy button for the heartbeat URL and an example curl command](/images/guide/heartbeat-monitor-dark.webp){.only-dark width=713 height=280}

```sh
# Send a signal when the 03:00 backup succeeds
0 3 * * * /backup.sh && curl -fsS -m 10 --retry 3 https://monitor.example.com/api/v1/push/<token>
```

| Call | Meaning |
| --- | --- |
| `…/push/<token>` | The job finished normally. |
| `…/push/<token>/fail` or `?status=fail` | The job failed. An outage is recorded at once. |
| `?msg=backup%202GB` | Attach a short message (up to 200 characters), shown with the latest signal and in the outage history. |

Both GET and POST work. The token in the URL is the only credential, so keep it private. If it
leaks, use **URL 다시 만들기** (Regenerate URL); the old URL stops working at once. Each URL accepts up to 30 calls a minute.

- A new monitor stays **확인 대기** (pending) until its first signal and never counts as down, since the job may not be wired up yet.
- If no signal arrives by the last signal + job interval + grace period, EveryUp records one failure and opens an outage.
  While the job stays silent, another failure is recorded every job interval. The next signal recovers it.
- After EveryUp restarts, the wait starts again from that moment, so signals sent while EveryUp was down do not count as missed.
- Uptime, the 90-day history, outage history, and alert rules work as they do for other uptime monitors. Only the
  response time chart is missing, since a heartbeat has no response time.
- Signals sent while the monitor is **일시정지** (Paused) get `200` and are not recorded, so the job does not fail.

## Getting outage alerts {#alerts}

An uptime monitor that goes down sends nothing unless an [alert rule](./notifications#rules)
matches it. Ticking **장애가 생기면 알림** (Alert on outage) when you add a monitor creates a rule for it that
alerts every enabled channel once when it goes down and once when it recovers.
A monitor whose outages no enabled rule covers shows **장애 알림 꺼짐** (Outage alerts off) in the status line at the top
of its page. Click **알림 켜기** (Turn on alerts) next to it to create the rule or turn it back on.

You do not need a rule per monitor. A **체크 실패** (Check failure) rule in the **업타임** (Uptime) category with an empty **대상** (Target)
applies to every uptime monitor and container.

## Certificate expiry alerts {#cert-expiry}

HTTPS monitors record the server certificate's expiry date on every check. The monitor page shows the
days left under **인증서 만료** (Certificate expiry), in the warning color at or below the alert
threshold (14 days by default) and in the error color once expired.

To be alerted before expiry, turn on the **인증서 만료 14일 이내** (Certificate expires within 14 days)
rule in the alert rule list. It ships disabled and applies to every HTTPS monitor once enabled. To change
the number of days or limit it to one monitor, edit the rule, or create one under category **업타임**
(Uptime) with metric **인증서 남은 기간** (Certificate days left). The rule alerts once when the days left
reach the threshold and sends a recovery when a renewed certificate moves back above it.
