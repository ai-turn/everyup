# Reverse proxy

Settings for running EveryUp behind a reverse proxy such as nginx, Caddy or Traefik, usually for HTTPS.

## Getting the real client IP

Behind a proxy, the connection EveryUp sees comes from the proxy. Without configuration, the audit log's
source IP, the sign-in rate limit and an API token's last-used IP all become **the proxy's one address**,
so one person's wrong passwords lock everyone out.

Tell EveryUp which proxies to trust, and it reads the client IP from the header they set. Add this to `.env` next to
`docker-compose.yml` and run `docker compose up -d`.

```bash
# .env
EVERYUP_TRUSTED_PROXIES=172.18.0.0/16
# EVERYUP_PROXY_HEADER=X-Real-IP
```

- **`EVERYUP_TRUSTED_PROXIES`** · default empty\
  IPs or CIDRs of the proxies whose header EveryUp trusts (`10.0.0.0/8, 172.18.0.2`). If empty, no header is trusted.
- **`EVERYUP_PROXY_HEADER`** · default `X-Forwarded-For`\
  The header the proxy puts the client IP in: `X-Forwarded-For` or `X-Real-IP`

For a proxy container on the same Docker network, use that network's range (`Subnet` in
`docker network inspect`). For a proxy running on the host, use the Docker bridge gateway address. An
invalid value stops EveryUp at start with the reason in the log.

### How it works

- The header is read **only when the request comes from a listed proxy**. `X-Forwarded-For` or
  `X-Real-IP` sent by anyone else is ignored, so the header cannot be used to fake an IP.
- `X-Forwarded-For` is read **from the right**, skipping listed proxies. The leftmost value is whatever the
  client wrote. With two layers (CDN → nginx), list both.
- If a value cannot be read, EveryUp stops there and uses the last address it could trust.

The proxy **must set** the chosen header itself. Otherwise the client's own header passes through.

### nginx

```nginx
location / {
    proxy_pass http://everyup:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    # live updates (WebSocket)
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

For `X-Real-IP`, add `proxy_set_header X-Real-IP $remote_addr;` and set `EVERYUP_PROXY_HEADER=X-Real-IP`.

### Caddy

```caddyfile
everyup.example.com {
    reverse_proxy everyup:3001
}
```

Caddy fills in `X-Forwarded-For` itself.

## Public URL

Put the external address people open (`https://everyup.example.com`) in `EVERYUP_PUBLIC_URL`. Invite links,
the acknowledge links in alerts, the Docker install command and the OTLP setup use it. See [Web environment variables](../reference/web.md).
