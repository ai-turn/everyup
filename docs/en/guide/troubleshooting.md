# Troubleshooting

To start the installation over from scratch, see [Upgrade and uninstall](./upgrade-uninstall#reinstall).

## The dashboard does not open {#web-not-reachable}

**Symptom**: `http://<dashboard server IP>:3001` does not load in the browser, or shows an error.

**Check** (on the dashboard server, in the `everyup` directory):

```bash
# STATUS should be healthy
docker compose ps
# look for startup errors
docker logs everyup --tail 100
curl -fsS http://localhost:3001/api/v1/health
```

**Fix**:

- If `curl` succeeds but the browser does not, open port `3001` in the firewall or security group.
- If the container keeps restarting, read the first error in the logs. A wrong environment
  variable value is the usual cause; see [Web configuration](../reference/web).

## Compose version error stops the install {#compose-version}

**Symptom**: the install command ends with `Docker Compose v2.23.1 or newer is required`.

**Check** (on the monitored server):

```bash
docker compose version
```

**Fix**: update the Docker Compose plugin to 2.23.1 or newer. If Docker came from your package
manager, updating the `docker-compose-plugin` package usually does it. The standalone
`docker-compose` (v1) is not supported.

## Docker access error stops the install {#docker-access}

**Symptom**: the install command ends with `Docker Engine is not reachable.` or
`/var/run/docker.sock is not readable.`

**Check** (on the monitored server):

```bash
sudo docker info --format '{{.ServerVersion}}'
ls -l /var/run/docker.sock
```

**Fix**:

- Run the install command with `sudo sh`. Make sure you copied the command exactly as Web showed it.
- If `sudo docker info` fails, check the error for socket permissions and daemon connectivity.
  If the daemon is stopped, start it with `sudo systemctl start docker`.

## Installation fails with a connection code error {#join-code}

**Symptom**: `Exchanging the one-time EveryUp join code...` is followed by
`curl: (22) The requested URL returned error: 401`.

**Fix**: a connection code works once, within 10 minutes of being issued. Click **새 코드 받기** (Get a new code) on the install screen to generate a new command and run it. Re-running the old command
gives the same error.

## The monitored server cannot reach Web {#web-unreachable-from-target}

**Symptom**: the install command ends with `curl: (7) Failed to connect` or `curl: (28) … timed out`.

**Check** (on the monitored server, with the Web address from the install command):

```bash
curl -fsS '<Web address in the install command>/api/v1/health'
```

**Fix**:

- If it cannot connect, open port `3001` (or your reverse proxy port) in the dashboard server's
  firewall or security group.
- If the address in the command is `localhost` or internal-only, restart Web with
  [`EVERYUP_PUBLIC_URL`](./quickstart#public-url) and generate a new install command.

## The Docker Collector stays at 설치 대기 (awaiting install) {#not-collecting}

**Symptom**: installation finished, but the server stays at **Docker Collector 설치 대기** (awaiting
install) on the **서버** (Servers) screen.

**Check** (on the monitored server):

```bash
sudo docker compose \
  --env-file /opt/everyup-agent/.env \
  -f /opt/everyup-agent/compose.yaml \
  ps
sudo docker logs everyup-agent --tail 50
sudo grep EVERYUP_WEB_BASE_URL /opt/everyup-agent/compose.yaml
```

**Fix**: the Collector connects to Web through `EVERYUP_WEB_BASE_URL`, so the address must be
reachable from inside the Collector container. Even on the same server, `localhost` inside the
container points to the Collector itself, not Web. Web and the Docker Collector are also on separate Compose
networks, so Web's service name (`http://everyup:3001`) does not resolve either. In compose.yaml, change the address to the
dashboard server's IP or domain (for example `http://<dashboard server IP>:3001`), then restart:

```bash
sudo docker compose \
  --env-file /opt/everyup-agent/.env \
  -f /opt/everyup-agent/compose.yaml \
  up -d
```

## The Docker Collector cannot read the Docker socket {#docker-socket}

**Symptom**: the `everyup-agent` logs show `query docker socket … permission denied` and no containers appear.

**Fix**: the one-line installer detects the Docker socket group ID and writes
`EVERYUP_DOCKER_GID` automatically. For a manual deployment, set that value to
`stat -c '%g' /var/run/docker.sock` and add it through `group_add`. If Docker uses SELinux (`docker info` lists `selinux`), `everyup-agent` also needs
`security_opt: ["label=disable"]`. The server's own SELinux settings stay as they are. Use `user: "0:0"` only for a quick diagnosis. To narrow socket access in production, use the
[Docker socket proxy guide](https://github.com/ai-turn/everyup/blob/main/agent/docs/docker-socket-proxy.md).

## Logs are not showing up {#no-logs}

**Symptom**: the container appears, but its **로그** (Logs) tab is empty.

**Check** (on the monitored server):

```bash
sudo docker logs <app container> --tail 20
```

**Fix**: send a request to the app and check `docker logs` again. If it is still empty, check the
app and proxy log-output settings. If they only write to files inside the container, configure
stdout/stderr output. The Docker Collector only collects what appears in `docker logs`.
