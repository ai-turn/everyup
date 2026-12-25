# EveryUp Web

EveryUp Web is the dashboard and API server for EveryUp. It stores monitoring
history, manages users, receives Docker collector data, handles OTLP ingest, and sends
notifications based on the alert rules you configure.

```text
web/
  backend/    # Go API server, SQLite migrations, OTLP ingestion, alerting
  frontend/   # React/Vite dashboard
  Dockerfile  # Full-stack Web image, built from the repository root
```

Installation, environment variables, and the API overview live in the docs:
[Web configuration](https://ai-turn.github.io/everyup/en/reference/web) ([한국어](https://ai-turn.github.io/everyup/reference/web)).

## Run Locally

Start the backend:

```bash
cd web/backend
go run ./cmd/server
```

Start the frontend in another terminal:

```bash
cd web/frontend
pnpm install
pnpm dev
```

Open `http://localhost:5174` and create the first admin account. The dev server proxies `/api`
to the backend at `http://localhost:3001`; point `VITE_API_TARGET` elsewhere if the backend runs on
another address.

To work on the UI without a backend, run it with the demo's mock data:

```bash
cd web/frontend
pnpm exec vite --mode demo --base /
```

## Checks

Backend:

```bash
cd web/backend
go test ./...
```

Frontend, in the same order as CI:

```bash
cd web/frontend
pnpm lint
pnpm typecheck   # `pnpm build` does not type-check
pnpm build
pnpm test
```

If you changed the UI, run only the specs for the screens you touched, such as
`pnpm test:e2e e2e/uptime-create.spec.ts`. The full e2e suite runs in PR CI when `web/frontend` changed, in the
Release workflow, and in Deploy demo (see the root README). A push to main reuses the result when a
PR run already passed e2e on the identical git tree, and runs e2e otherwise; to force it on main, use
**Run workflow** on the Verify workflow in Actions. If screens look different, regenerate the
docs and README screenshots with
`pnpm screenshot`.

## Main Views

The sidebar, mobile navigation, command palette, and breadcrumbs all read their sections from
`frontend/src/components/layout/navSections.ts`; add or rename a section there.

| Route | Section | Purpose |
| --- | --- | --- |
| `/` | 개요 (Overview) | What needs attention now, monitoring scope, recent incidents |
| `/servers` | 서버 (Servers) | Every monitored host. `/servers/:serverId/:capability` opens a tab: uptime, containers, API requests, logs, metrics, or infrastructure |
| `/alerts` | 알림 (Alerts) | Notification channels, alert rules, and delivery history |
| `/settings` | 환경 설정 (Settings) | Retention, failure threshold, collection interval, theme. Below it: `/settings/users`, `/settings/api-tokens`, and `/settings/audit` (admins only), and `/settings/maintenance` |

An app, an uptime monitor, and a container each have their own page under the server: `/servers/:serverId/apps/:appId`,
`/servers/:serverId/monitors/:monitorId`, and `/servers/:serverId/containers/:key`. `/logs` lists app logs across servers and
belongs to the Servers section; `/incidents/:id`, where an alert link opens an outage to acknowledge, belongs to Alerts. Routes
from before servers became the main unit (such as `/environments`, `/uptime`, and `/projects`) redirect to the matching server
page.

## Notes

Local runtime files such as backend data, frontend dependencies, and build output
are ignored by Git.
