# Uptime monitors

Use uptime monitors to check responses from public URLs, TCP ports, and host pings on a schedule. Web performs
the checks, so the target does not need a Collector. Container response checks come from the
[Docker Collector](./quickstart#docker) and appear in the server's **컨테이너** (Containers) tab; you do not need
to add them again as uptime monitors.

## Add a monitor

Open a server from **서버** (Servers), click **업타임 모니터 추가** (Add uptime monitor) on its **업타임** (Uptime) tab, fill in the fields below, and click **추가** (Add).
On a server with nothing connected yet, the same button is on its **개요** (Overview) tab. Nothing is installed on the server.

| Field | Description |
| --- | --- |
| **이름** (Name) | Shown on screen and in alerts |
| **체크 방식** (Check type) | **HTTP**, **TCP**, **Ping (ICMP)**, or [**하트비트** (Heartbeat)](#heartbeat). It cannot be changed later |
| **URL** | For HTTP, the full address to check (e.g. `https://api.example.com/health`) |
| **호스트** (Host), **포트** (Port) | For TCP, the host and port to connect to (default 443). Ping takes only a host |
| **주기 (초)** (Interval, seconds) | How often to check. Default 30, minimum 5 |
| **기대 상태 코드** (Expected status code) | An HTTP response passes when its code matches this value. Default 200 |
| **타임아웃 (초)** (Timeout, seconds) | A check fails if there is no response in this time. Default 5 seconds |

An HTTP check passes when its response code matches the configured expected status code; a TCP check passes when the connection succeeds.
A ping check passes when one echo request gets a reply within the timeout.

### HTTP advanced settings {#http-advanced}

Expand **고급** (Advanced) on an HTTP monitor to change the fields below. While it is folded, any
setting that differs from the default is summarized next to **고급**.

| Field | Description |
| --- | --- |
| **응답 키워드** (Response keyword) | The response body **있어야 함** (must contain) or **없어야 함** (must not contain) this text |
| **메서드** (Method) | `GET` (default), `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` |
| **헤더** (Headers) | One `Name: value` per line (e.g. `Authorization: Bearer …`) |
| **본문** (Body) | Request body sent with `POST`, `PUT`, `PATCH`, or `DELETE` |

Only the first 64 KB of the response is searched, and matching ignores case unless you tick **대소문자 구분** (Case sensitive).
A keyword mismatch records the check as failed, and the outage history shows the reason, such as
`응답 본문에 키워드 "ok"가 없습니다` (the keyword "ok" is not in the response body). If the status code check fails first, the keyword is not checked.

Values of headers whose name contains `auth`, `token`, `secret`, `key`, `cookie`, or `password` are
stored encrypted and shown as `***` on screen and in API responses. Leaving `***` unchanged when
editing keeps the stored value.

### Checking internal addresses {#private-addresses}

By default, `localhost` and private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) are
rejected for security. To check internal services directly, for example in a home lab or an office
network, set `EVERYUP_ALLOW_PRIVATE_NETWORKS=true` on the Web container and restart it.

```yaml
services:
  everyup:
    environment:
      EVERYUP_ALLOW_PRIVATE_NETWORKS: "true"
```

The setting applies to uptime monitors (HTTP, TCP, and ping) and to the webhook, email (SMTP), and
ntfy addresses of [notification channels](./notifications), so an office SMTP relay or a LAN ntfy
server works too. Link-local addresses
(`169.254.0.0/16`, `fe80::/10`) and cloud metadata addresses (`169.254.169.254`, `fd00:ec2::254`,
`100.100.100.200`) are always rejected. Without the setting, entering an internal address makes the
add form explain how to enable it. Monitor internal services that the Web container cannot reach
with the [Docker Collector](./quickstart#docker).

::: tip If Ping fails, check socket permissions
Ping uses an unprivileged ICMP socket, so it needs no root. Docker 20.10 and later allow this socket
in containers, so it works in the shipped image without extra setup. If another runtime such as
Kubernetes reports **Ping을 보낼 권한이 없습니다** (Not permitted to send pings), include the container's group (GID 1000 in the
default image) in the kernel setting `net.ipv4.ping_group_range`. Windows offers no such socket, so a
binary run directly on Windows fails with **이 환경에서는 Ping을 보낼 수 없습니다** (Ping is not available here);
run ping monitors from the Docker image.
:::

## Status and management

A server's **업타임** (Uptime) tab lists the uptime monitors added to that server, even when there is one. Each target shows its
HTTP or TCP method and check address. View Docker Collector response checks and container state in
the server's **컨테이너** (Containers) tab.

Counts for **장애** (down), **정상** (healthy), **확인 대기** (pending), and **일시정지** (paused) appear
at the top. Click a count to filter by that state. Compare monitor names, check addresses, 90-day
uptime (24 hours on the line below), 24-hour average response times, and the last 10 checks in the list.

The list and the monitor page refresh automatically every **30 seconds** by default. Check the last
successful refresh time, turn automatic refresh off, or click **새로고침** (Refresh) to refresh manually.
Automatic requests pause in hidden browser tabs and resume with a refresh when the tab becomes visible.
If a refresh fails, the screen keeps previously loaded data and labels it as prior information.

Both the table and cards show **최근 체크** (Recent checks): up to 10 check results and the latest outcome.
Hover over the check strip, or focus it and use the arrow keys, to inspect an exact timestamp and
the full message. An ongoing outage shows its duration below the status; hover over or focus the
duration to inspect its start time. Click the target name for response trends and 90-day history.

Use **일시정지** (Pause) to stop checks and **재개** (Resume) to restart them. On the monitor's page, use
**수정** (Edit) on the connection line, and the more (⋮) menu for **다른 서버로 옮기기** (Move to another server)
or **삭제** (Delete).

The monitor page’s **체크 응답 시간** (Check response time) chart defaults to the last **6 hours**. Use the
controls in the card to select **1 hour**, **6 hours**, or **24 hours** for averages in 2-, 5-, or 20-minute buckets.
The summary shows failed checks out of the total, plus the mean and p95 for successful responses.

Hover over the chart, or focus it and use the left and right arrow keys, to inspect a bucket's
average and check/failure counts. Confirmed outages have a shaded background. Missing collection
data breaks the line and the tooltip shows **수집 데이터 없음** (No collection data). Missing data
is not represented as an outage or a 0ms response.

## Heartbeat: watch scheduled jobs {#heartbeat}

Work that EveryUp cannot check from outside, such as backups and cron jobs, can report in instead: the
job calls an EveryUp URL when it finishes. If no signal arrives in time, EveryUp records an outage.

![The Nightly backup heartbeat monitor: healthy, with the last signal (backup 2.3GB), the next expected signal, a daily signal with a 30-minute grace period, 100.00% 90-day uptime (30 days and 24 hours below it), 90-day bars with 5 maintenance days hatched, the weekly-restart maintenance history, and the signal URL to copy with command examples.](/images/guide/heartbeat-monitor-light.webp){.only-light width=745 height=873}
![The Nightly backup heartbeat monitor: healthy, with the last signal (backup 2.3GB), the next expected signal, a daily signal with a 30-minute grace period, 100.00% 90-day uptime (30 days and 24 hours below it), 90-day bars with 5 maintenance days hatched, the weekly-restart maintenance history, and the signal URL to copy with command examples.](/images/guide/heartbeat-monitor-dark.webp){.only-dark width=745 height=873}

1. In **업타임 모니터 추가** (Add uptime monitor), set **체크 방식** (Check type) to **하트비트 (작업이 신호를 보냄)** (Heartbeat).
2. Enter **작업 주기** (Job interval, how often the job runs, 30 seconds to 31 days) and **유예 시간** (Grace period, how long a late job is tolerated), then click **추가** (Add).
3. Copy the **신호 주소** (Signal URL) from the monitor page and call it at the end of the job. **명령 예시** (Command examples) has ready-to-copy curl and crontab lines.

```sh
# Send a signal when the 03:00 backup succeeds
0 3 * * * /backup.sh && curl -fsS -m 10 --retry 3 https://monitor.example.com/api/v1/push/<token>
```

| Call | Meaning |
| --- | --- |
| `…/push/<token>` | The job finished normally |
| `…/push/<token>/fail` or `?status=fail` | The job failed. An outage is recorded at once |
| `?msg=backup%202GB` | Attach a short message (up to 200 characters), shown with the latest signal and in the outage history |

Both GET and POST work. The token in the URL is the only credential, so keep it private. If it
leaks, use **주소 다시 만들기** (Regenerate URL); the old URL stops working at once. Each URL accepts up to 30 calls a minute.

- **Before the first signal**: a new monitor stays **확인 대기** (Waiting for check) until its first signal and never counts as down, since the job may not be wired up yet.
- **When it is down**: if no signal arrives within last signal + job interval + grace period, EveryUp records one failure and opens an outage.
  While the job stays silent, another failure is recorded every job interval. The next signal recovers it.
- After EveryUp restarts, the wait starts again from that moment, so signals sent while EveryUp was down do not count as missed.
- Results are stored like any other uptime monitor's, so 90-day uptime (with 30 days and 24 hours), the 90-day bar, outage history, and uptime alert rules all work.
  A heartbeat has no response time, so the response time chart is not shown.
- Signals sent while the monitor is **일시정지** (Paused) get `200` and are not recorded, so the job does not fail.

## Getting outage alerts

An uptime monitor that goes down sends nothing unless an [alert rule](./notifications#rules)
matches it. A rule with the **업타임** (Uptime) category and an empty **대상** (Target)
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
