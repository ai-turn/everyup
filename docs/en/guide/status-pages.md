# Status pages

A status page is a public page where customers or colleagues check your services without signing in. It shows only the
uptime monitors you choose, under the names you choose, with their current state, 90-day uptime, ongoing outages and
the last 30 days of incidents. The page refreshes itself every 60 seconds.

Only display names and computed values (state, uptime %, outage times) leave the server. Monitor names inside EveryUp,
URLs, hosts and error messages never appear on the public page or in badges.

## Create one

Click the **상태 페이지** (Status pages) row in **환경 설정** (Settings). With no page yet, click **상태 페이지 만들기**
(Create a status page); with exactly one page the editor opens directly. The editor has settings on the left and a live
preview on the right, and saves as you type (the header shows **저장됨 21:38**, Saved 21:38).

![The status page editor. On the left are the page name (Acme 커머스), the address (/status/demo), the logo, the theme (visitor device, light, dark) and the list of public monitors; the preview on the right shows a partial outage banner, the ongoing Checkout API outage, and 90-day uptime bars for each monitor.](/images/guide/status-page-editor-light.webp){width=1001 height=640}

| Field | Description |
| --- | --- |
| **페이지 이름** (Page name) | The product or service name visitors see |
| **주소** (Address) | `/status/<address>`: 1-40 lowercase letters, digits or hyphens. The old address stops working when you change it |
| **로고** (Logo) | PNG, SVG, JPEG or WebP, up to 256 KB. Without one the first letter of the name is used |
| **테마** (Theme) | **방문자 기기 설정** (Visitor's device, default), **라이트** (Light), **다크** (Dark) |
| **공개 모니터** (Published monitors) | Only checked uptime monitors are published. The right-hand field is the name on the page |
| **구역 제목** (Section title) | An optional heading row between monitors, such as "Website" or "API" |
| **표시** (Display) | Uptime %, recent incidents (30 days), scheduled maintenance, response time graph (off by default), time zone |

Drag the handle on the right of a row to reorder monitors and section titles, or focus the handle and press the up and
down arrow keys. The address opens only while the **공개** (Published) switch at the top right is on; turning it off makes
the page and its badges return 404 at once. **열기** (Open) opens the public page in a new tab.

::: tip Sections are not groups
A section title is a heading row stored with this status page only. It does not group or move monitors and appears on
no other screen.
:::

## The public page

The address is `https://<EveryUp address>/status/<address>`. From the top:

- **Summary band**: "모든 시스템 정상" (All systems operational) when everything is up, or "일부 시스템 장애" (Partial outage) with the monitor that is down and for how long. With no outage but a monitor in [maintenance](./maintenance-windows), "점검 중" (Under maintenance) with the window's name and time
- **진행 중** (Ongoing): outages of monitors that are down right now
- **업타임** (Uptime): per monitor, the state, 90-day uptime % and a 90-day bar with one cell per day. On narrow screens (phones) the bar shows the last 45 days
- **예정된 점검** (Scheduled maintenance): windows marked for the status page that cover a published monitor. The ongoing run and the next run within 30 days are listed once each (a weekly window shows only its next run)
- **최근 장애** (Recent incidents): the last 30 days. Expand one to see when it started and recovered
- **Footer**: Powered by EveryUp, the last update time and the time zone

The uptime % and bar colours are the same values as on the monitor's page in EveryUp: a day at 99.5% or more is green,
50% or more yellow, below that red, and grey when there is no record. A day a maintenance window covered shows grey stripes unless checks outside the window failed. As in the app, checks taken during maintenance leave both the numerator and the denominator of uptime, and a monitor in maintenance reads "점검 중" (Under maintenance), not down. Days are cut in the page's time zone.

Incident history comes only from what monitors recorded automatically; written incident posts are not available yet.

::: info Domains
The first version serves only `/status/<address>`. To use a domain such as `status.example.com`, forward it to this path
from your reverse proxy. Subscriptions (email, RSS) and password-protected pages are not available yet.
:::

## Badges

SVG badges for a README or wiki. In the editor's **배지** (Badges) section, copy **Markdown**, **HTML** or **URL** for each
published monitor. The Markdown puts the status badge and the 24-hour uptime badge on one line, both linking to the
public page.

```text
https://<EveryUp address>/status/<address>/badge/<monitor>/status.svg
https://<EveryUp address>/status/<address>/badge/<monitor>/uptime.svg
```

- `<monitor>` is made from the display name: letters and digits stay, everything else becomes a hyphen (`Payment API` → `payment-api`). Renaming the monitor changes its badge address
- The status badge shows up, down, under maintenance and waiting with both colour and shape (circle, square, dashed circle)
- The uptime badge covers the last 24 hours: green at 99.5% or more, yellow at 50% or more, red below that, and "기록 없음" (no data) without checks
- Labels are Korean by default. Add `?lang=en` for English (`status · up`) or `?label=name` to replace the left text
- Responses carry `Cache-Control: max-age=60` and are served only while the page is published

The public page, logo and badge requests need no sign-in and are limited to 120 per minute per IP.
