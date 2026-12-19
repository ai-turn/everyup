# API tokens

Access tokens for scripts, CI and dashboards that call the EveryUp API. One `Authorization: Bearer eu_…` header gives
the same `/api/v1` API the screens use, without logging in. Only admins can create and see them.

::: tip Not the ingest API Key
The **API Key** used by Docker Collectors and OTLP apps **sends** data into EveryUp. An **API 토큰** (API
token) lets a person or script **read and change** EveryUp's data. Neither works in place of the other.
:::

## Scopes

| Scope | Can | Cannot |
| --- | --- | --- |
| **읽기** (Read) | `GET` and `HEAD` requests: servers, monitors, incidents, logs | Add, edit or delete anything, reveal Docker Collector API keys |
| **읽기·쓰기** (Read and write) | What an admin does: create and change monitors, alert rules, maintenance windows | Users, API tokens, the audit log, sign-in and passwords |

No token reaches **users** (`/users`), **API tokens** (`/api-tokens`), the **audit log** (`/audit`) or
**login and passwords** (`/auth`), whatever its scope: those return `403 TOKEN_FORBIDDEN`. This keeps a
token from minting another token or changing accounts. A write from a read token returns
`403 READ_ONLY_TOKEN`.

A token acts for the person who created it and never exceeds that person's **current role**. If the admin
who created a read-and-write token becomes read-only, the token only reads.

## Creating a token

In **환경 설정** (Settings), open **API 토큰** (API tokens) and click **토큰 추가** (Add token).

| Field | Description |
| --- | --- |
| **이름** (Name) | Where it is used (e.g. `ci-deploy`). The list and the audit log show it as `토큰 ci-deploy` |
| **범위** (Scope) | **읽기** (Read) by default |
| **만료** (Expiry) | 7 days, 30 days, **90 days** (default), 1 year, none |

The token is shown **once**. The server keeps only its hash, so it cannot be shown again after the window
closes. The window closes only with its **닫기** (Close) button, and right below the token is a `curl`
command with the real token in it, ready to copy and try.

```bash
curl \
  -H "Authorization: Bearer eu_…" \
  https://everyup.example.com/api/v1/servers
```

Tokens are 43 characters starting with `eu_`. If one leaks into a repository or a log, secret scanners can
find it by that prefix. If you lose a token, revoke it and create a new one.

## The list

![The API token list. ci-deploy (read-write, expires in about three months), backup-report (read, 5 days left), grafana-readonly (read, no expiry) and the expired terraform-staging, each with its prefix, last use time and IP, and creator.](/images/guide/api-tokens-light.webp){.only-light width=745 height=505}
![The API token list. ci-deploy (read-write, expires in about three months), backup-report (read, 5 days left), grafana-readonly (read, no expiry) and the expired terraform-staging, each with its prefix, last use time and IP, and creator.](/images/guide/api-tokens-dark.webp){.only-dark width=745 height=505}

The list shows the name and prefix (`eu_a1b2…9xyz`), scope, expiry, last use (time and IP) and creator.

- **Expiry**: within 7 days of expiry the remaining days are shown; afterwards `만료됨` (Expired). An expired
  token is refused with 401 but stays in the list, so **같은 설정으로 다시 만들기** (Create again with the same
  settings) in its **More** menu makes a new token with the same name and scope. **목록에서 지우기** (Remove
  from list) clears it.
- **Last use** is recorded when a request arrives with the token, at most **once a minute** to keep writes
  down.
- **이름 바꾸기** (Rename) keeps the token value, scope and expiry; later records show the new name.
- **폐기** (Revoke) refuses every request with the token at once (401). It cannot be undone.

## Automatic revocation

- **Disabling** or **deleting** a user revokes every token that user created. The confirmation says how
  many. Enabling the user again does not bring the tokens back.
- **계정 초기화** (Account reset) deletes every token.

## Upgrading

The upgraded Web creates the tables it needs on start. Operators have nothing to do.

## Security notes

- A token is 40 base62 characters from `crypto/rand` (about 238 bits). The server stores only its SHA-256
  hash and a display prefix (the first and last four characters); the raw value is in the create response
  once.
- Scopes are enforced by the server on every request, not by the UI. Read-only accounts cannot
  use this page or the `/api-tokens` API.
- Tokens are accepted only in the `Authorization: Bearer` header, never from a cookie or query string.
- Creating, renaming, revoking and expiry, and requests made with a revoked or expired token, are
  recorded in the [audit log](./audit-log.md). Changes made with a token show `토큰 <name>` as *who*.
