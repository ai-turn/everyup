# Audit log

A line for every change: who did what, and when. Sign-ins, users and API tokens, alert rules and
channels, monitors and servers, settings, captured body views and incident acknowledgements all land
here. **Admins only**, and nothing in the UI deletes it.

Open it from **환경 설정** (Settings) › **감사 로그** (Audit log), at `/settings/audit`. The
summary row on the settings page shows how many events the last 24 hours had, and how many were failed sign-ins.

## The list

| Column | Content |
| --- | --- |
| **시각** (Time) | Hours, minutes and seconds. Rows are grouped under their date; hover for the full timestamp. |
| **누가** (Who) | A user's name, `토큰 <name>` (an API token, with its creator below), or `시스템` (system) |
| **무엇을** (What) | Target and action, e.g. `알림 규칙 결제 API p95 수정` (alert rule edited) |
| **출처** (Source) | The IP the request came from. Click it to search for that address. |

![The audit log. Below the search box, the user, type and period filters and the CSV export button, each line records one change: an alert rule edit, a user invite, an incident acknowledgement, a maintenance window added by token ci-deploy, a captured body view and a sign-in.](/images/guide/audit-log-light.webp){.only-light width=713 height=620}
![The audit log. Below the search box, the user, type and period filters and the CSV export button, each line records one change: an alert rule edit, a user invite, an incident acknowledgement, a maintenance window added by token ci-deploy, a captured body view and a sign-in.](/images/guide/audit-log-dark.webp){.only-dark width=713 height=620}

Rows with changed fields expand on click and show **only the changed fields** as field, before and after.
Values use the words and units of the settings screens, such as `매주` (weekly), `5분` (5 minutes) or `심각` (critical).
Servers, monitors, apps and channels appear under their current names; a deleted one keeps its internal ID. The CSV
holds the stored values (`weekly`, seconds or milliseconds, IDs).

- **Secrets** (passwords, tokens, notification channel settings, monitor headers and request bodies) are
  stored as `(바뀜)` (changed), never their values.
- For a **failed sign-in** the *who* is the identifier that was typed, shown faint: it proves nothing
  about who typed it. Attempts on IDs that do not exist are kept too, so guessing shows up.
- A save that changed nothing leaves no row.
- A row ending in `변경 상세 없음` (no change details), shown as the raw request such as
  `POST /same-host-dismissals`, is a change EveryUp does not describe yet. It is recorded by path so
  that nothing is missed.

## Filters

- **Search**: user, target, changed values, IP and trace ID, plus the words shown on the screen, such as
  `로그인 실패` (failed sign-in), `일시정지` (paused) or `매주` (weekly). Separate words must all match
  (`Storefront 일시정지`). Numbers the screen works out, such as counts and times, are not searched.
- **Who**: users, tokens and the system that appear in the period.
- **Kind**: sign-in, users, API tokens, alert rules and channels, monitors and servers, settings, body
  views, incident acknowledgements.
- **Period**: 24 hours, 7 days (default), 30 days, 90 days, 180 days or 1 year, up to the [retention period](#retention).

Filters live in the address (`?kind=body&period=30d`), so you can bookmark or share them. The latest 200
rows show at once; **더 보기** (More) shows up to 500. For older rows, search or export CSV.

## What is recorded

| Kind | Actions |
| --- | --- |
| Sign-in | Success, failure (reason and attempt), lockout, password change, sign out other devices, invite accepted, reset link used, first setup, deletion of all accounts |
| Users | Invite and cancel, new link, role change, disable and enable, delete |
| API tokens | Add, rename, revoke (including the automatic revoke when the creator is disabled), expiry, requests with a revoked or expired token |
| Alert rules and channels | Add, edit, delete, enable or disable, test send |
| Monitors and servers | Add, edit, delete, pause, move to another server, merge servers, Docker Collector add, join and disconnect, app and OTel infrastructure connections |
| Settings | Retention, collect interval, consecutive failures (with the number of alert rules changed along), maintenance windows, audit log exports |
| Body views | Who opened captured request and response bodies, and which trace |
| Incident acknowledgements | Acknowledge, withdraw |

Not recorded: opening screens, automatic rule evaluation (the notification history covers alerts), and
data collection.

When a revoked or expired token keeps calling (a forgotten cron job), requests from the same token and IP
within an hour fold into one row with a count, such as `1시간 안에 12회` (12 times within an hour). Token
expiry is written by the daily cleanup or when the expired token is used, dated at the expiry.

## CSV export

**CSV 내보내기** (Export CSV) downloads every row that matches the current filters (period, who, kind, search). Columns:
time (ISO), actor type, who, kind, action, target, target ID, changes (JSON), IP, trace ID, note (`보충`), token creator (`토큰을 만든 사람`). The note is what the screen adds
after the sentence and no other column holds, such as `비밀번호 불일치, 3회째` (wrong password, 3rd attempt). A UTF-8 BOM
keeps Korean readable in Excel. The export itself is recorded.

## Retention

Pick 30, **90** (default), or 180 days, or 1 year, under **환경 설정** (Settings) › **데이터 보존** (Data retention) ›
**감사 로그** (Audit log). Older rows are deleted by the cleanup at midnight, server time. The
environment variable `EVERYUP_RETENTION_AUDITDAYS` sets it too; it then cannot be changed on the screen.

## Upgrade

After an upgrade, earlier body-view and sign-in records show up here too. What used to be
**요청·응답 본문 열람 기록** (body view log) in settings is now the kind **바디 열람** (body views).

## Security notes

- Only an admin's **signed-in** session reads it. Read-only accounts and API tokens (even an admin's read-and-write
  token) get 403 from `/api/v1/audit`.
- Nothing in the UI or API deletes audit rows. Shortening the retention period removes older rows, but the change itself is recorded.
- Passwords are never recorded. A failed sign-in keeps the typed identifier (up to 100 characters), the IP
  and the reason.
- CSV cells starting with `=`, `+`, `-` or `@` get a leading `'`. Anyone can type a sign-in ID, so this
  keeps spreadsheet formulas from running.
- The source IP is the address of the connection EveryUp received. Behind a reverse proxy, set
  `EVERYUP_TRUSTED_PROXIES` to see client IPs ([Reverse proxy](./reverse-proxy.md)); otherwise the
  proxy's address shows, and `X-Forwarded-For` from untrusted sources is ignored.
