# Maintenance windows

A maintenance window tells EveryUp that a target being down during a given time is planned. During the window,
EveryUp sends no alerts (by default), leaves the window's checks out of uptime, and marks the uptime bars as
maintenance instead of an outage.

## Adding a window

In **환경 설정** (Settings), select **점검 시간** (Maintenance windows) to open the list, split into **예정**
(Upcoming), **진행 중** (Ongoing) and **지난 30일** (Last 30 days). Select **점검 추가** (Add maintenance) and fill in:

| Field | Description |
| --- | --- |
| **이름** (Name) | Shown in the list and on the monitor page |
| **대상** (Targets) | One or more servers or uptime monitors. A server covers all of its uptime monitors, including ones added to it later |
| **반복** (Repeat) | **한 번** (Once) takes a start and end date and time; **매주** (Weekly) takes weekdays and a start and end time, and repeats until deleted |
| **점검 중 알림 끄기** (Silence alerts) | On by default. While on, the targets send no outage or recovery alerts during the window |

Times are entered in the browser's time zone, which is saved with the window. Weekly windows follow the saved
zone's weekdays and clock, so they start at the same local time across daylight-saving changes.
An end earlier than the start ends the next day (for example 23:30 to 00:30).

A window cannot end in the past. Past windows are read-only; **다시 만들기** (Make again) in the row menu creates
a new window with the same targets and length.

![The maintenance list. Tabs 예정 1 (Upcoming), 진행 중 0 (Ongoing) and 지난 30일 1 (Last 30 days) and the 점검 추가 (Add maintenance) button; the upcoming 주간 재시작 (weekly restart) covers server batch-host-01 (its 2 monitors) every Sunday 03:00 to 03:30.](/images/guide/maintenance-windows-light.webp){.only-light width=745 height=227}
![The maintenance list. Tabs 예정 1 (Upcoming), 진행 중 0 (Ongoing) and 지난 30일 1 (Last 30 days) and the 점검 추가 (Add maintenance) button; the upcoming 주간 재시작 (weekly restart) covers server batch-host-01 (its 2 monitors) every Sunday 03:00 to 03:30.](/images/guide/maintenance-windows-dark.webp){.only-dark width=745 height=227}

## What changes during a window

- **Status**: a monitor reads **점검 중** (Under maintenance, the dashed idle circle) even when it does not answer.
  The server status counts it as idle, so one monitor in maintenance does not make its server look down.
- **Alerts**: with **Silence alerts** on, alert rules do not see the window's checks. An outage during the window
  is not alerted, and no "recovered" follows it. If the target is still down after the window, alerts resume
  from there. An outage alerted before the window that recovers during it sends its recovery on the first check
  after the window ends.
- **Outages**: consecutive failures during the window do not open an outage.
- **Uptime**: the window's checks leave both the numerator and the denominator of uptime: the 90-day, 30-day and 24-hour
  figures, the 90-day bar and the server's uptime all follow this. Windows that keep alerts on are also left out.

## On screen

- **Monitor page**: during a window the status line shows the run and its name (for example
  `02:00 ~ 04:00, DB 엔진 업그레이드`), an **수정** (Edit) link to the window and, if it silences alerts,
  **알림 꺼짐** (Alerts off).
- **Outage history**: windows appear as rows next to outages and failures. Failures during the window are noted,
  for example `점검 중 실패 7회, 업타임에 세지 않음` (7 failures during maintenance, not counted).
- **90-day and 24-hour bars**: days (or slots) with maintenance show grey diagonal stripes. If checks outside the
  window failed, the failure colour wins. Hovering a maintenance day shows the run and how the rest of the day went
  (`그 밖의 시간 정상 288/288`, all 288 other checks succeeded).

::: tip A window only applies to checks after it is created
A window applies to checks taken after it is created. Deleting a window keeps the checks taken during it out of
uptime.
:::
