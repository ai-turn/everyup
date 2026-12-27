package handlers

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/aiturn/everyup/internal/clientip"
	appcrypto "github.com/aiturn/everyup/internal/crypto"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/gofiber/fiber/v2"
)

const agentJoinCodeTTL = 10 * time.Minute

// Official Web images select their matching Collector at build time via -ldflags -X.
var defaultAgentImage = "aiturn/everyup-agent:latest"

func newAgentJoinCode(now time.Time) (plain, hash string, expiresAt time.Time, err error) {
	b := make([]byte, 16)
	if _, err = rand.Read(b); err != nil {
		return "", "", time.Time{}, err
	}
	plain = "evup_join_" + hex.EncodeToString(b)
	hash = hashAgentKey(plain)
	expiresAt = now.Add(agentJoinCodeTTL)
	return plain, hash, expiresAt, nil
}

// IssueJoinCode replaces any unused installer code for an existing project.
func (h *AgentHandler) IssueJoinCode(c *fiber.Ctx) error {
	plain, hash, expiresAt, err := newAgentJoinCode(time.Now())
	if err != nil {
		return internalError(c, "KEY_GENERATION_ERROR", err)
	}
	if err := h.repo.IssueJoinCode(c.Params("agentId"), hash, expiresAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
				"success": false,
				"error":   fiber.Map{"code": ErrCodeNotFound, "message": "Docker environment not found"},
			})
		}
		return internalError(c, ErrCodeDatabase, err)
	}
	return c.JSON(fiber.Map{"success": true, "data": fiber.Map{
		"joinCode":  plain,
		"expiresAt": expiresAt,
	}})
}

// InstallScript serves the secret-free bootstrapper. The one-time code is
// supplied as an argument and exchanged only after local prerequisites pass.
func (h *AgentHandler) InstallScript(c *fiber.Ctx) error {
	c.Set(fiber.HeaderContentType, "text/x-shellscript; charset=utf-8")
	c.Set(fiber.HeaderCacheControl, "public, max-age=300")
	return c.SendString(agentInstallerScript)
}

// Join exchanges a valid one-time code for a generated Compose bundle. The
// response is deliberately not JSON so the installer can save it without jq.
func (h *AgentHandler) Join(c *fiber.Ctx) error {
	baseURL, err := normalizeAgentBaseURL(c.FormValue("baseUrl"))
	if err != nil {
		return agentBadRequest(c, "INVALID_BASE_URL", err.Error())
	}
	joinCode := extractBearerToken(c)
	if !strings.HasPrefix(joinCode, "evup_join_") || len(joinCode) != len("evup_join_")+32 {
		return invalidJoinCode(c)
	}

	credential, err := h.repo.ConsumeJoinCode(hashAgentKey(joinCode), time.Now())
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return invalidJoinCode(c)
		}
		return internalError(c, ErrCodeDatabase, err)
	}
	if credential.KeyEnc == "" {
		return internalError(c, ErrCodeSecret, errors.New("Docker collector API key is unavailable"))
	}
	apiKey, err := appcrypto.Decrypt(credential.KeyEnc)
	if err != nil {
		return internalError(c, ErrCodeSecret, err)
	}

	// The join code is the credential, not a person: recorded as 시스템 with the source IP.
	actor := models.SystemActor
	actor.IP = clientip.Of(c)
	database.NewAuditRepository().Record(actor, models.AuditMonitor, "collector.join", credential.AgentName, credential.AgentID, nil)

	c.Set(fiber.HeaderContentType, "application/yaml; charset=utf-8")
	c.Set(fiber.HeaderCacheControl, "no-store")
	return c.SendString(buildAgentCompose(baseURL, credential.AgentName, apiKey, credential.Profile, c.FormValue("ebpf") != "unsupported"))
}

func invalidJoinCode(c *fiber.Ctx) error {
	return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{
		"success": false,
		"error": fiber.Map{
			"code":    "INVALID_JOIN_CODE",
			"message": "join code is invalid, expired, or already used",
		},
	})
}

func normalizeAgentBaseURL(value string) (string, error) {
	value = strings.TrimRight(strings.TrimSpace(value), "/")
	parsed, err := url.ParseRequestURI(value)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return "", errors.New("baseUrl must be an absolute http or https URL")
	}
	if parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", errors.New("baseUrl must not include credentials, a query, or a fragment")
	}
	return value, nil
}

// obiConfig is the eBPF observer's configuration. Compose does not recreate a container when only an
// inline config changes, so the service carries its hash as a label.
//
// OBI also attaches to every child of a process it already traces, so excluding the Collector has no
// effect unless its parents (containerd-shim, systemd) are excluded too. Probes on Docker itself would
// show nothing, and Docker then cannot stop the observer in time.
//
// A container's process is runc until its app starts, and OBI judges a process only once unless it is
// excluded. Without excluding runc, apps that start together with the observer after a reboot stay unseen.
// An excluded process is judged again only when OBI scans ports. The open_ports entry makes it scan whenever
// a port opens; with exe_path alone it scans only at its start, and apps that listen later stay unseen.
//
// container_name keeps OBI off the programs that run on the server itself. Its containers_only setting cannot:
// it takes every process outside the observer's own network namespace for a container. The name comes from
// Docker, which is why the service mounts the Docker socket.
//
// The last two sections keep the protocols and attributes EveryUp stores: query strings, user agents, the
// cloud account and instance the server belongs to, and the like stay out. collector_install.sh has the same two
// for servers without Docker.
const obiConfig = `      discovery:
        instrument:
          - exe_path: "*"
            container_name: "*"
          - open_ports: "1-65535"
            container_name: "*"
        exclude_instrument:
          - exe_path: "*everyup-agent*"
          - exe_path: "*containerd*"
          - exe_path: "*/dockerd"
          - exe_path: "*/docker-proxy"
          - exe_path: "*/systemd"
          - exe_path: "*/runc"
          - exe_path: "/memfd:runc*"
        exclude_otel_instrumented_services: true
      otel_traces_export:
        instrumentations: [http, grpc, sql, redis, kafka, mqtt, mongo, couchbase, memcached]
        # By default OBI holds requests for 15 seconds before it sends them.
        batch_timeout: 1s
      ebpf:
        # Most of OBI's memory is maps whose size is set at its start. Each step below 0 halves them.
        maps_config:
          global_scale_factor: -2
        # The event buffer shrinks as well. At the default of 500, OBI would wait for more than fits in it.
        wakeup_len: 100
      attributes:
        select:
          resource:
            exclude: ["cloud.*", "azure.*", "aws.*", "gcp.*", "host.id", "host.type", "host.image.*"]
          traces:
            exclude:
              - url.query
              - user_agent.original
              - network.peer.address
              - network.peer.port
              - network.protocol.version
              - http.request.method_original
              - db.query.summary
              - dns.question.name
`

// ebpfSupported is false when the installer found that the server lacks the kernel or the memory for the
// eBPF Observer. The rest of the profile, including the OTLP gateway, stays as selected.
func buildAgentCompose(baseURL, agentName, apiKey string, profile models.AgentProfile, ebpfSupported bool) string {
	if profile.Kind == "" {
		profile = models.DefaultAgentProfile()
	}
	quote := strconv.Quote
	docker := profile.Has(models.AgentCapabilityUptime)
	hostfs := profile.Has(models.AgentCapabilityInfrastructure) || profile.Has(models.AgentCapabilityAPI)
	gateway := profile.ReceivesTelemetry()
	automaticTracing := profile.Has(models.AgentCapabilityAPI)

	var compose strings.Builder
	if automaticTracing && !ebpfSupported {
		compose.WriteString("# everyup-ebpf is left out: this server did not have the kernel or the memory for it. Run the install command again once it does.\n")
		automaticTracing = false
	}
	compose.WriteString(`services:
  everyup-agent:
    image: ` + quote(defaultAgentImage) + `
    container_name: everyup-agent
`)
	if docker {
		compose.WriteString(`    group_add:
      - "${EVERYUP_DOCKER_GID:-0}"
`)
	}
	// Where Docker runs with selinux-enabled, a confined container cannot open the Docker socket or read
	// /hostfs. This lifts that for the Docker collector only; SELinux stays on for the server.
	compose.WriteString(`    security_opt:
      - label=disable
    networks:
      everyup-monitoring: {}
    environment:
      EVERYUP_AGENT_NAME: ` + quote(agentName) + `
      EVERYUP_WEB_SYNC_ENABLED: "true"
      EVERYUP_WEB_BASE_URL: ` + quote(baseURL) + `
      EVERYUP_AGENT_API_KEY: ` + quote(apiKey) + `
      EVERYUP_CONFIG_HASH: ` + quote(profile.ConfigHash()) + `
      EVERYUP_EXCLUDE: "everyup-ebpf"
      EVERYUP_DOCKER_DISCOVERY_ENABLED: "` + strconv.FormatBool(docker) + `"
      EVERYUP_DOCKER_LOGS_ENABLED: "` + strconv.FormatBool(profile.Has(models.AgentCapabilityLogs)) + `"
      EVERYUP_HOST_METRICS_ENABLED: "` + strconv.FormatBool(profile.Has(models.AgentCapabilityInfrastructure)) + `"
      EVERYUP_TELEMETRY_GATEWAY_ENABLED: "` + strconv.FormatBool(gateway) + `"
      EVERYUP_EBPF_CONTEXT_PROPAGATION_ENABLED: "false"
    volumes:
`)
	if docker {
		compose.WriteString(`      - /var/run/docker.sock:/var/run/docker.sock:ro
`)
	}
	if hostfs {
		compose.WriteString(`      - /:/hostfs:ro
`)
	}
	compose.WriteString(`      - everyup-agent-data:/data
    restart: unless-stopped
`)

	if automaticTracing {
		compose.WriteString(`
  everyup-ebpf:
    image: otel/ebpf-instrument:v1.0.1
    container_name: everyup-ebpf
    restart: unless-stopped
    privileged: true
    pid: "host"
    # OBI can take 20 seconds to detach. When it outlives a restart of Docker, Docker does not start it again.
    stop_grace_period: 60s
    # When the server runs out of memory, the kernel ends OBI before any app.
    oom_score_adj: 1000
    # On cgroup v1 OBI recognizes the containers of other processes only from a cgroup namespace of its own.
    cgroup: private
    # OBI writes to the memory of Go apps unless the kernel is locked down. It takes an empty file as locked down.
    tmpfs:
      - /sys/kernel/security
    volumes:
      - /dev/null:/sys/kernel/security/lockdown:ro
      - /var/run/docker.sock:/var/run/docker.sock:ro
    networks:
      everyup-monitoring: {}
    depends_on:
      everyup-agent:
        condition: service_started
    configs:
      - source: everyup-obi-config
        target: /etc/obi/config.yml
        mode: 0444
    environment:
      OTEL_EBPF_CONFIG_PATH: "/etc/obi/config.yml"
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://everyup-agent:4318/v1/traces"
      OTEL_EXPORTER_OTLP_TRACES_PROTOCOL: "http/protobuf"
      OTEL_RESOURCE_ATTRIBUTES: "everyup.source=ebpf"
    labels:
      everyup.obi-config: "` + fmt.Sprintf("%x", sha256.Sum256([]byte(obiConfig)))[:12] + `"

`)
	}

	compose.WriteString(`volumes:
  everyup-agent-data:
    driver: local

networks:
  everyup-monitoring:
    name: everyup-monitoring
`)
	if automaticTracing {
		compose.WriteString(`
configs:
  everyup-obi-config:
    content: |
` + obiConfig)
	}
	return compose.String()
}

const agentInstallerScript = `#!/bin/sh
set -eu

if [ "$#" -ne 2 ]; then
  echo "Usage: install.sh <everyup-base-url> <join-code>" >&2
  exit 2
fi

base_url=${1%/}
join_code=$2
install_dir=/opt/everyup-agent
compose_file=$install_dir/compose.yaml
env_file=$install_dir/.env
otel_tmp=

if [ "$(uname -s)" != "Linux" ]; then
  echo "EveryUp Docker collector installation currently requires Linux." >&2
  exit 1
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required." >&2
  exit 1
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required. Install Docker Engine first." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker Engine is not reachable." >&2
  exit 1
fi
if ! compose_version=$(docker compose version --short 2>/dev/null); then
  echo "Docker Compose v2.23.1 or newer is required." >&2
  exit 1
fi

compose_version=${compose_version#v}
major=$(printf '%s' "$compose_version" | cut -d. -f1)
minor=$(printf '%s' "$compose_version" | cut -d. -f2)
patch=$(printf '%s' "$compose_version" | cut -d. -f3 | cut -d- -f1)
case "$major" in ''|*[!0-9]*) echo "Could not parse Docker Compose version: $compose_version" >&2; exit 1 ;; esac
case "$minor" in ''|*[!0-9]*) echo "Could not parse Docker Compose version: $compose_version" >&2; exit 1 ;; esac
case "$patch" in ''|*[!0-9]*) echo "Could not parse Docker Compose version: $compose_version" >&2; exit 1 ;; esac
if [ "$major" -lt 2 ] || { [ "$major" -eq 2 ] && [ "$minor" -lt 23 ]; } || { [ "$major" -eq 2 ] && [ "$minor" -eq 23 ] && [ "$patch" -lt 1 ]; }; then
  echo "Docker Compose v2.23.1 or newer is required (found $compose_version)." >&2
  exit 1
fi
if [ ! -r /var/run/docker.sock ]; then
  echo "/var/run/docker.sock is not readable." >&2
  exit 1
fi

# The eBPF Observer is left out where it exits right away (kernel) or would push other programs out of memory.
ebpf=supported
ebpf_reason=
kernel=$(uname -r)
kernel_major=${kernel%%.*}
kernel_minor=${kernel#*.}
kernel_minor=${kernel_minor%%[!0-9]*}
case "$kernel" in
  4.18.*.el8*) kernel_major= kernel_minor= ;; # RHEL 8 has the eBPF features it needs backported.
esac
case "$kernel_major$kernel_minor" in
  ''|*[!0-9]*) ;;
  *)
    if [ "$kernel_major" -lt 5 ] || { [ "$kernel_major" -eq 5 ] && [ "${kernel_minor:-0}" -lt 8 ]; }; then
      ebpf=unsupported
      ebpf_reason="It needs Linux kernel 5.8 or newer (RHEL 8 or newer on RHEL-family servers). This server runs $kernel."
    fi
    ;;
esac
if [ "$ebpf" = supported ] && [ ! -r /sys/kernel/btf/vmlinux ]; then
  ebpf=unsupported
  ebpf_reason="It needs a kernel with BTF (/sys/kernel/btf/vmlinux). This server runs $kernel without it."
fi
# An Observer that is already installed is part of what the server uses, so replacing it needs no more.
ebpf_memory=400
if [ "$ebpf" = supported ] && [ -z "$(docker ps -aq --filter label=com.docker.compose.service=everyup-ebpf)" ]; then
  available=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo)
  if [ "${available:-$ebpf_memory}" -lt "$ebpf_memory" ]; then
    ebpf=unsupported
    ebpf_reason="It needs $ebpf_memory MB of available memory, and this server has $available MB. Once there is enough, run a new install command from Web."
  fi
fi

docker_gid=$(stat -c '%g' /var/run/docker.sock)
mkdir -p "$install_dir"
umask 077
tmp_file=$(mktemp "${TMPDIR:-/tmp}/everyup-compose.XXXXXX")
cleanup() {
  if [ -n "${tmp_file:-}" ]; then rm -f "$tmp_file"; fi
  if [ -n "${otel_tmp:-}" ]; then rm -f "$otel_tmp"; fi
}
trap cleanup EXIT INT TERM

echo "Exchanging the one-time EveryUp join code..."
curl -fsS --retry 2 \
  -X POST \
  -H "Authorization: Bearer $join_code" \
  --data-urlencode "baseUrl=$base_url" \
  --data-urlencode "ebpf=$ebpf" \
  "$base_url/api/v1/agents/join" \
  -o "$tmp_file"

EVERYUP_DOCKER_GID="$docker_gid" docker compose -f "$tmp_file" config --quiet
if [ -f "$compose_file" ]; then
  backup_file="$compose_file.bak.$(date +%Y%m%d%H%M%S)"
  cp -p "$compose_file" "$backup_file"
  echo "Previous configuration backed up to $backup_file"
fi
mv "$tmp_file" "$compose_file"
tmp_file=
chmod 600 "$compose_file"
printf 'EVERYUP_DOCKER_GID=%s\n' "$docker_gid" > "$env_file"
chmod 600 "$env_file"

if ! docker compose --env-file "$env_file" -f "$compose_file" pull; then
  echo "Image pull did not fully complete; cached images will be tried." >&2
fi
remove_ebpf() {
  for container in $(docker ps -aq --filter label=com.docker.compose.service=everyup-ebpf); do
    docker rm -f "$container" >/dev/null 2>&1 || true
  done
}
# One installed earlier keeps restarting there.
if [ "$ebpf" = unsupported ]; then remove_ebpf; fi
# Replacing the eBPF container can fail with "PID ... is zombie and can not be
# killed" until the kernel has released its probes. A moment later it works, but
# the half-replaced container is left created, or runs under a temporary name the
# Docker collector does not accept eBPF data from.
start_containers() {
  docker compose --env-file "$env_file" -f "$compose_file" up -d || return 1
  ! docker ps -a --filter label=com.docker.compose.service=everyup-ebpf --format '{{.Names}} {{.State}}' | grep -Eq '_everyup-ebpf |created$'
}
attempt=1
until start_containers; do
  if [ "$attempt" -lt 4 ]; then
    attempt=$((attempt + 1))
    echo "Docker could not start every container. Trying again in 5 seconds..." >&2
    sleep 5
    remove_ebpf
    continue
  fi
  echo "Configuration was saved. Retry with:" >&2
  echo "  docker compose --env-file $env_file -f $compose_file up -d" >&2
  exit 1
done

otel_tmp=$(mktemp "${TMPDIR:-/tmp}/everyup-otel.XXXXXX")
if curl -fsS "$base_url/api/v1/agents/otel.sh" -o "$otel_tmp" && install -m 0755 "$otel_tmp" /usr/local/bin/everyup-otel; then
  # sudo on RHEL-family servers does not look in /usr/local/bin.
  ln -sf /usr/local/bin/everyup-otel /usr/bin/everyup-otel
  echo "Installed advanced instrumentation CLI: /usr/local/bin/everyup-otel"
  /usr/local/bin/everyup-otel reconnect || echo "Instrumented apps cannot reach the Docker collector yet. Run: sudo everyup-otel reconnect" >&2
else
  echo "Could not install the optional everyup-otel CLI; it can be downloaded later from Web." >&2
fi
rm -f "$otel_tmp"
otel_tmp=

echo "EveryUp Docker collector installation complete."
echo "Configuration: $compose_file"
echo "Check status: docker compose --env-file $env_file -f $compose_file ps"
if grep -q '^# everyup-ebpf is left out' "$compose_file"; then
  echo
  echo "Automatic API request collection was not installed on this server."
  echo "$ebpf_reason"
  echo "Everything else you selected is installed. To collect API requests, open this server in Web and set up"
  echo "detailed collection (상세 수집 설정) for its Java and Node.js containers, or connect your app with OpenTelemetry."
fi
`
