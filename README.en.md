<p align="center">
  <img src="docs/public/images/logo.webp" alt="EveryUp" width="88">
</p>

<h1 align="center">EveryUp</h1>

<p align="center">
  Self-hosted monitoring for uptime, logs, API response times, and server resources, with alerts based on the rules you configure.
</p>

<p align="center">
  <a href="https://ai-turn.github.io/everyup/en/"><b>Docs</b></a> -
  <a href="https://ai-turn.github.io/everyup/demo/"><b>Live Demo</b></a> -
  <a href="README.md">한국어</a>
</p>

<p align="center">
  <a href="https://ai-turn.github.io/everyup/en/"><img src="https://img.shields.io/badge/docs-ai--turn.github.io-blue" alt="Docs"></a>
  <a href="https://ai-turn.github.io/everyup/demo/"><img src="https://img.shields.io/badge/Demo-live-brightgreen" alt="Live demo"></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license">
  <img src="https://img.shields.io/badge/Go-1.27-00ADD8?logo=go" alt="Go 1.27">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react" alt="React 19">
  <img src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker" alt="Docker ready">
</p>

<p align="center">
  <img src="docs/public/images/everyup-main-ko.png" alt="EveryUp dashboard" width="100%">
</p>

> **Note:** the dashboard interface is Korean only.

Start with failing targets and delayed collection, then investigate recurring errors and API request
trends. Run **Web** on a dashboard server and add the Linux and Windows machines you monitor as **servers**.
A server without Docker [connects with one command](https://ai-turn.github.io/everyup/en/guide/monitoring-setup#linux-server) and sends its resources and
[server logs](https://ai-turn.github.io/everyup/en/guide/monitoring-setup#server-logs) (log files, systemd, Windows Event Log).
On a Docker host, install the Docker Collector to get container state, logs, API response times, and traces without changing your apps.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/images/home/figure-en-dark.svg">
    <img src="docs/public/images/home/figure-en-light.svg" alt="One server pulled apart into six layers, with the EveryUp screen below it. From the top, the layers are the server, logs, API requests and traces, containers, databases, and CPU, memory, and disk. Data read from each layer gathers in the Collector on the server and reaches EveryUp over one outbound connection. A red line joins the failed container payment-worker, the failed request POST /api/v1/payments 503, and the error log Payment gateway timeout, and ends at the outage banner at the top of the EveryUp screen." width="100%">
  </picture>
</p>

[Uptime monitors](https://ai-turn.github.io/everyup/en/guide/uptime-monitors) check web addresses, hosts (by ping), and ports such as
SMB, Remote Desktop, and SSH, and use heartbeats to check that scheduled jobs ran on time.
Apps that run without Docker, as systemd or Windows services or under IIS or PM2, also [connect with one command](https://ai-turn.github.io/everyup/en/guide/monitoring-setup#connect-app) and send API requests, logs, and metrics together.
Add one [notification channel](https://ai-turn.github.io/everyup/en/guide/notifications) and you are alerted when a server stops reporting or a container
stops, fails its health check, or keeps restarting.
When a vulnerability is announced, search the [versions](https://ai-turn.github.io/everyup/en/guide/versions) screen for the program to find the servers and containers that use it.

| Part | What it does | Where it runs |
| --- | --- | --- |
| **Web** | Dashboard, users, alert rules, notification channels, history | Your dashboard server |
| **OpenTelemetry Collector** | Server resources, server logs | Each Linux or Windows server without Docker |
| **Docker Collector** | Docker discovery, container state, logs, host metrics | Each Docker host you monitor |

## Quick Start

```bash
mkdir everyup && cd everyup
curl -fO https://raw.githubusercontent.com/ai-turn/everyup/main/web/docker-compose.yml
echo 'EVERYUP_PUBLIC_URL=http://<dashboard server IP>:3001' > .env
echo "EVERYUP_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env
chmod 600 .env
docker compose up -d
```

Replace `<dashboard server IP>` with an address the monitored servers can also reach, and store the generated
encryption key somewhere outside the dashboard server. If you plan to connect real servers, read
[Decide before you connect servers](https://ai-turn.github.io/everyup/en/guide/before-connecting) first.

Open `http://<dashboard server IP>:3001`, create the first admin account, then click **서버 추가** (Add server) on the
**서버** (Servers) screen and pick a connection method: **Docker Collector 설치** (Install Docker Collector) for a
Docker host, **직접 연결** (Direct connection) for any other server. For the full steps, see the
[Quick Start docs](https://ai-turn.github.io/everyup/en/guide/quickstart).

## Documentation

| Page | What's inside |
| --- | --- |
| [Introduction](https://ai-turn.github.io/everyup/en/guide/introduction) | Features and what gets collected |
| [Quick Start](https://ai-turn.github.io/everyup/en/guide/quickstart) | Start Web, add an uptime monitor, install the Docker Collector |
| [Decide before you connect servers](https://ai-turn.github.io/everyup/en/guide/before-connecting) | Settings that are hard to change later: encryption key, public address and HTTPS, retention, backups |
| [Monitoring setup](https://ai-turn.github.io/everyup/en/guide/monitoring-setup) | Diagnose collection, add capabilities, host metrics source, same-host merge, connect OpenTelemetry directly |
| [Uptime monitors](https://ai-turn.github.io/everyup/en/guide/uptime-monitors) | Web address, port, and ping checks, and heartbeats for scheduled jobs |
| [Automatic eBPF Observer](https://ai-turn.github.io/everyup/en/guide/ebpf-observer) | API response times and traces without app changes, with host requirements |
| [Header & body capture](https://ai-turn.github.io/everyup/en/guide/otel-instrumentation) | Request/response headers and bodies via OpenTelemetry |
| [Databases](https://ai-turn.github.io/everyup/en/guide/databases) | Connect MySQL, MariaDB, PostgreSQL, SQL Server, Oracle, MongoDB, Elasticsearch and Redis; find slow and blocked queries |
| [Notifications](https://ai-turn.github.io/everyup/en/guide/notifications) | Telegram / Discord / Slack / webhook / email / ntfy channels and alert rules |
| [Maintenance windows](https://ai-turn.github.io/everyup/en/guide/maintenance-windows) | Silence alerts during planned work and leave it out of uptime |
| [Versions](https://ai-turn.github.io/everyup/en/guide/versions) | Search the versions of the programs your servers, containers and apps use |
| [Users and roles](https://ai-turn.github.io/everyup/en/guide/users-roles) · [API tokens](https://ai-turn.github.io/everyup/en/guide/api-tokens) · [Audit log](https://ai-turn.github.io/everyup/en/guide/audit-log) | Team management |
| [Upgrade and uninstall](https://ai-turn.github.io/everyup/en/guide/upgrade-uninstall) · [Reverse proxy](https://ai-turn.github.io/everyup/en/guide/reverse-proxy) · [Backup and restore](https://ai-turn.github.io/everyup/en/guide/backup-restore) · [Troubleshooting](https://ai-turn.github.io/everyup/en/guide/troubleshooting) | Operations |
| [Web configuration](https://ai-turn.github.io/everyup/en/reference/web) · [Docker Collector configuration](https://ai-turn.github.io/everyup/en/reference/collector) | Environment variable and networking reference |

## Development

```text
web/
  backend/                 # Go API server, SQLite migrations, OTLP ingest
  frontend/                # React 19 / Vite dashboard
agent/                     # Docker Collector (Go)
docs/                      # Docs site (VitePress) — ai-turn.github.io/everyup
```

Prerequisites for source development: Docker, Go 1.27, Node.js 24, and pnpm.

```bash
cd web/backend && go test ./...                               # backend tests
cd web/frontend && pnpm lint && pnpm typecheck && pnpm build && pnpm test  # frontend, in CI order
cd agent && go test ./...                                     # Docker Collector tests
pnpm docs:dev                                                 # run the docs site locally
```

`pnpm build` does not type-check, so run `typecheck` separately. If you changed the UI, run only the specs
for the screens you touched in `web/frontend`, such as `pnpm test:e2e e2e/uptime-create.spec.ts`; the PR's CI runs
the full e2e suite. If screens look different, regenerate the docs and README screenshots with `pnpm screenshot`.

The frontend has two kinds of tests. Rules you can check from input and output alone (validation
schemas, payload conversion, display text, numeric calculations) get a unit test in a `*.test.ts` next
to the module, run with `pnpm test` (Vitest, node environment). Anything that needs a browser (rendering,
clicks, routing, layout) belongs in the Playwright tests under `e2e/`.

The question is whether the assertion can only break in a browser.

- **Keep in e2e**: the flows a user actually goes through (adding a server and installing, alert rules and
  channels with a test send, uptime monitors, maintenance windows, theme, login) and whole-screen
  checks that only show up when parts interact (horizontal overflow, request races, stale data, layout and focus
  order, contrast, accessibility basics).
- **Move to a unit test**: calculations, formatting, validation, mapping, sort and filter rules, copy variants,
  and API payload shape. If the logic sits inside a component, extract it into a `.ts` module first. Check each
  moved test by breaking the function on purpose and watching the test fail.
- The unit test covers every case of a rule; e2e keeps one representative that shows the rule is wired to the
  screen. Two e2e tests that make the same assertion on the same screen become one.

For example, uptime monitor validation lives in `validate` in `features/uptime/monitorDraft.ts`, and
`monitorDraft.test.ts` covers bad URLs, port ranges and heartbeat periods. The e2e test (`uptime-create.spec.ts`)
uses one empty name to check that the error appears under the field and that focus and `aria-invalid` land on it.

### CI, releases, and the demo

There are three GitHub Actions workflows, and none waits on another.

| Workflow | Runs on | Does |
| --- | --- | --- |
| **Verify** (`ci.yml`) | PRs, pushes to main | Checks only what changed. Never publishes images or deploys Pages. |
| **Release** (`release.yml`) | `v*` tag pushes, manual runs (name an existing tag) | Reruns every Verify check on the tagged commit, then publishes both Docker images. |
| **Deploy demo** (`deploy-pages.yml`) | Manual runs (pick a ref, default main), `v*` tag pushes | Builds the docs and demo from that ref, runs the demo e2e, and deploys to GitHub Pages. |

Verify looks at the changed files and runs only the checks they need (`.github/scripts/changes.mjs`). A change under `docs/`
alone runs only the docs build; a change to the workflows or the root dependency files runs everything. Releases and manual
runs also run everything.

Only PRs whose Verify `required` check passed can be merged into main. Schedule a merge with
`gh pr merge <number> --auto --squash`, and the PR merges by itself once the check passes.

A push to main reuses the e2e result when a PR run already passed e2e on the identical git tree, and
runs e2e otherwise; to force it on main, use **Run workflow** on Verify. Merging to main changes no
image tag and does not touch the public demo.

**Cutting a release**: tag the commit on main and push the tag
(`git tag v1.2.0 && git push origin v1.2.0`), or create a GitHub release with a new tag of that name.
Release publishes the images, and when the tag is the newest stable version, Deploy demo also moves
the demo to it. To retry a failed release, run Actions → Release → **Run workflow** with the tag name.

**Choosing the version number**: we follow [SemVer](https://semver.org/) (Release accepts only
`vMAJOR.MINOR.PATCH[-prerelease]`). Do not bump per PR; batch merged work into one release.

| Bump | When | Example |
| --- | --- | --- |
| **MAJOR** | Upgrading needs manual action by the operator (incompatible config, DB, API, or agent protocol). | A release that renames an env var so the compose file must change |
| **MINOR** | It bundles several notable user-facing features. | v1.2.0: eight themes, Lucide icons, Pretendard font, uptime view rework |
| **PATCH** | Bug fixes and UI polish with no new capability (spacing, colors, wording, icons). | v1.0.1: startup failure on restart. v1.1.0's "theme picker moved + group data cleanup" would also be a PATCH under this rule. |

A DB migration that finishes on its own at startup is not a MAJOR change. If it cannot be rolled
back, say so under "upgrade notes" in the release notes.

**Hotfixes**: when a newer MINOR is already out, or main already holds unreleased features so a
PATCH cannot be cut from main, branch `release/X.Y` from that line's last tag, commit the fix, and tag
a PATCH (`vX.Y.Z+1`). The same fix must also land on main (v1.0.1's fix was already on main via #189,
v1.3.1's via #216). The tag moves `latest` only if that line is the newest stable version.

**Image tags**: every published commit gets `sha-<commit>`. Every release tag gets `X.Y.Z`; `X.Y`
and `latest` move only for a stable version (no suffix such as `-rc.1`) newer than every existing
stable version. So `latest` is the newest stable release, and re-publishing an old version or cutting
a prerelease (`v1.3.0-rc.1`) leaves it alone.

**Deploying the demo by hand**: Actions → Deploy demo → **Run workflow**, and enter a branch, tag, or
commit (empty means main). A manual run always deploys the ref you chose.

Running each part locally is covered in [web/README.md](web/README.md) and
[agent/README.md](agent/README.md); the instrumentation E2E fixture is in
[e2e/monitoring-target](e2e/monitoring-target/README.md).
