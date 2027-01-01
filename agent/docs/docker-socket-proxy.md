# Docker Socket Proxy

Access to the Docker socket is equivalent to administrator access on the host,
even with a `:ro` mount. For stricter production deployments, put a Docker socket proxy between the Docker
collector and the Docker Engine. The Docker collector only needs read access for
container discovery, container logs, events, stats, and the image settings and package lists behind the versions screen.

```yaml
services:
  docker-socket-proxy:
    image: tecnativa/docker-socket-proxy:latest
    container_name: docker-socket-proxy
    environment:
      CONTAINERS: "1"
      EVENTS: "1"
      IMAGES: "1"
      INFO: "1"
      VERSION: "1"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    restart: unless-stopped

  everyup-agent:
    image: aiturn/everyup-agent:latest
    container_name: everyup-agent
    environment:
      EVERYUP_WEB_SYNC_ENABLED: "true"
      EVERYUP_WEB_BASE_URL: "http://your-everyup-web:3001"
      EVERYUP_AGENT_API_KEY: "evup_svc_replace_me"
      EVERYUP_DOCKER_SOCKET_PATH: "tcp://docker-socket-proxy:2375"
    depends_on:
      - docker-socket-proxy
    volumes:
      - /:/hostfs:ro
      - everyup-agent-data:/data
    restart: unless-stopped

volumes:
  everyup-agent-data:
```

Use this pattern when you do not want the Docker collector container to mount the Docker
socket directly.

## Databases in containers

To read a [database in a container](https://github.com/ai-turn/everyup/blob/main/docs/en/guide/databases.md#container), the Docker collector has to be in the Docker network of that
container. It joins by itself, which a read-only proxy refuses. Choose one of these.

**Put the collector into the network yourself.** The proxy stays read-only. Add the network to the collector's
`compose.yaml` and run `docker compose up -d`:

```yaml
services:
  everyup-agent:
    networks:
      everyup-monitoring: {}
      shop_default: {}

networks:
  shop_default:
    external: true
```

The collector never leaves a network that you gave it. Stop the collector before `docker compose down` in that
app, or Docker cannot remove the network.

**Let the proxy pass the requests.** Set `NETWORKS: "1"` and `POST: "1"`. `POST` is not limited to networks: together
with `CONTAINERS: "1"` it also lets the collector create, stop and delete containers, which gives it the same
access as the Docker socket itself.

After either change, run the connect command again.
