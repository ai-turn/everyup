# Maintenance windows

A maintenance window tells EveryUp that a target being down during a given time is planned. During the window,
EveryUp sends no alerts (by default), leaves the window's checks out of uptime, and marks the uptime bars as
maintenance instead of an outage.

## Adding a window

In **환경 설정** (Settings), select **점검 시간** (Maintenance windows) to open the list. The **진행 중·예정** (Ongoing and
upcoming) tab lists ongoing windows first; windows that have ended stay on the **지난 점검** (Past) tab for 30 days.
Select **점검 추가** (Add maintenance) and fill in:

| Field | Description |
| --- | --- |
| **이름** (Name) | Shown in the list and on the monitor page |
| **반복** (Repeat) | **한 번** (Once) takes a start and end date and time; **매주** (Weekly) takes weekdays and a start and end time, and repeats until deleted. |
| **시작**, **종료** (Start, End) | Moving the start moves the end with it and keeps the length. |
| **점검 중 알림 끄기** (Silence alerts) | On by default. A server silences all of its alerts; an uptime monitor silences that monitor's alerts only. |
| **대상** (Targets) | One or more servers or uptime monitors. A server includes all of its monitors and apps, also those added later. |

Times are entered in the browser's time zone, which is saved with the window. Weekly windows follow the saved
zone's weekdays and clock, so they start at the same local time across daylight-saving changes.
An end earlier than the start ends the next day (for example 23:30 to 00:30).

A window cannot end in the past. Past windows are read-only; **다시 만들기** (Make again) in the row menu creates
a new window with the same targets and length.

## Ending early or changing the schedule

If the work is done early, select **지금 끝내기** (End now) in the row menu. Alerts resume right away and the window up to
that moment stays under **지난 점검** (Past). For a weekly window only the current run ends; the next runs come as planned.

Changes to the weekdays, times, time zone or targets of a weekly window apply from now on. If the window has run at least
once, the schedule before the change stays under **지난 점검** (Past), and past maintenance on the monitor pages does not change.

Deleting a weekly window removes all of its future runs. To end only the current run, use **지금 끝내기** (End now).

![The maintenance list. Tabs 진행 중·예정 1 (Ongoing and upcoming) and 지난 점검 2 (Past) and the 점검 추가 (Add maintenance) button; the upcoming 주간 재시작 (weekly restart) silences every alert of server batch-host-01 every Sunday 03:00 to 03:30.](/images/guide/maintenance-windows-light.webp){.only-light width=713 height=247}
![The maintenance list. Tabs 진행 중·예정 1 (Ongoing and upcoming) and 지난 점검 2 (Past) and the 점검 추가 (Add maintenance) button; the upcoming 주간 재시작 (weekly restart) silences every alert of server batch-host-01 every Sunday 03:00 to 03:30.](/images/guide/maintenance-windows-dark.webp){.only-dark width=713 height=247}

## Which alerts are silenced

| Target | Alerts silenced during the window |
| --- | --- |
| Server | Every alert of that server: uptime monitors, containers, CPU, memory and disk, logs, API requests and metrics |
| Uptime monitor | That monitor's alerts only (no response, response time, certificate) |

- A rule for several servers, or for all of them, is silenced only for the server in maintenance. Alerts from the
  other servers still arrive.
- A channel's test send, the notice sent when someone acknowledges an outage and EveryUp's own startup notice still go out.
- Logs, requests, metrics and checks are collected as usual.

Problems that cross the edge of a window are handled the same way for every rule:

| Problem | Alerts |
| --- | --- |
| Starts and ends during the window | None, and no recovery either |
| Starts during the window and is still there after it | Sent once the rule's condition (consecutive count, duration) is met again after the window |
| Alerted before the window and is still there after it | Sent once more after the window, and repeat alerts start counting again. An outage someone has acknowledged is not sent again. |
| Alerted before the window and recovers during it | The recovery is sent once the target is seen healthy after the window |

## What changes during a window

- **Status**: a monitor reads **점검 중** (Under maintenance, a grey striped square) even when it does not answer.
  The server status counts it as idle, so one monitor in maintenance does not make its server look down.
- **Outages**: consecutive failures of an uptime monitor during the window do not open an outage. Container outages and
  those of infrastructure and API request rules are still recorded.
- **Uptime**: checks taken during the window are excluded from uptime. This applies to the 90-day, 30-day and 24-hour
  figures, the 90-day bar and the server's uptime, even if the window keeps alerts on.

## On screen

- **Server list and server page**: while a window that covers the server is running, the server shows **점검 중** (Under
  maintenance), even if it has no uptime monitor. The list gives the end time (`점검 중, 04:00까지`, until 04:00); the server
  page gives the run and its name. **알림 꺼짐** (Alerts off) means no alerts are sent for this server; a window that keeps
  alerts on reads **알림 켜짐** (Alerts on). An outage or a warning stays visible during the window.
- **Monitor page**: during a window the status line shows the run and its name (for example
  `02:00 ~ 04:00, DB 엔진 업그레이드`), a **점검 수정** (Edit maintenance) link to the window and
  **알림 꺼짐** (Alerts off) or **알림 켜짐** (Alerts on). A window that covers only monitors is not shown on the server.
- **Outage history**: windows appear as rows next to outages and failures, and the table title changes to **이력** (History). Failures during the window are noted,
  for example `점검 중 실패 7회, 업타임 계산에서 제외` (7 failures during maintenance, left out of uptime).
- **90-day and 24-hour bars**: days (or slots) with maintenance show grey diagonal stripes. If checks outside the
  window failed, the failure colour wins. Hovering a maintenance day shows the run
  (`점검 02:00 ~ 04:00, DB 엔진 업그레이드`) and how the rest of the day went
  (`그 밖의 시간 정상 288/288`, all 288 other checks succeeded).

::: tip A window only applies to checks after it is created
Deleting a window keeps the checks taken during it out of
uptime.
:::
