package handlers

import (
	"os/exec"
	"strings"
	"testing"
)

func TestOTelCLIPlanSelectionAndRollback(t *testing.T) {
	harness := `set -eu
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/bin" "$work/app"
export CALLS="$work/calls"
export PATH="$work/bin:$PATH"
cat > "$work/helper" <<'EVERYUP_CLI'
` + agentOTelCLIScript + `
EVERYUP_CLI
cat > "$work/bin/id" <<'ID'
#!/bin/sh
echo 0
ID
cat > "$work/bin/docker" <<'DOCKER'
#!/bin/sh
printf '%s\n' "$*" >> "$CALLS"
for last do :; done
case "$*" in
 *'config --services'*) printf 'app\nother\n' ;;
 *' config') printf 'name: demo\nservices:\n  app:\n    networks:\n      default: null\n  other:\n    networks:\n      back: null\nnetworks:\n  default:\n    name: demo_default\n' ;;
 *'network ls'*) echo everyup-app-demo ;;
 *'network inspect --format'*) echo everyup-agent ;;
 *'ps -q'*) echo "$last" ;;
 *'State.Running'*) echo true ;;
 *'State.Health'*) echo none ;;
 *'Config.Labels'*) echo demo ;;
 *'Config.Env'*)
   echo EVERYUP_WEB_BASE_URL=https://monitor.example.com
   echo EVERYUP_AGENT_API_KEY=test-local-only
   echo "OTEL_SERVICE_NAME=demo/$last"
   echo "EVERYUP_TELEMETRY_GATEWAY_ENABLED=${GATEWAY:-true}"
   echo OTEL_EXPORTER_OTLP_ENDPOINT=http://everyup-agent:4318
   echo OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
   echo EVERYUP_CAPTURE_BODIES=false
   if [ "${FAIL_VERIFY:-}" != true ]; then echo 'NODE_OPTIONS=--require /everyup/node/register.js'; fi ;;
 *'.Mounts'*) echo /everyup ;;
 *'NetworkSettings.Networks'*) if [ "$last" != everyup-agent ]; then echo everyup-app-demo; fi ;;
 *'up -d'*) if [ "${FAIL_UP:-}" = true ]; then exit 1; fi ;;
esac
DOCKER
cat > "$work/bin/curl" <<'CURL'
#!/bin/sh
printf 'report %s\n' "$*" >> "$CALLS"
CURL
chmod +x "$work/bin/"*
printf 'services:\n  app:\n    image: test\n' > "$work/app/compose.yml"
sh "$work/helper" plan "$work/app/compose.yml" --project=demo app=node > "$work/plan"
grep -F 'Restart: app=node' "$work/plan"
grep -F 'join everyup-app-demo' "$work/plan"
test ! -e "$work/app/docker-compose.everyup.yml"
test ! -e "$work/app/.everyup"
if grep -E 'up -d|network create|volume create|^run ' "$CALLS"; then exit 1; fi

# A Collector that does not listen on 4318: nothing is restarted.
if GATEWAY=false sh "$work/helper" plan "$work/app/compose.yml" --project=demo app=node; then exit 1; fi
if GATEWAY=false sh "$work/helper" apply "$work/app/compose.yml" --project=demo --report=agent_test/run0 app=node; then exit 1; fi
grep -F '"status":"failed","reason":"preflight_failed"' "$CALLS"
if grep -F 'up -d' "$CALLS"; then exit 1; fi
test ! -e "$work/app/docker-compose.everyup.yml"

sh "$work/helper" apply "$work/app/compose.yml" --project=demo other=node
if grep -F 'default: {}' "$work/app/docker-compose.everyup.yml"; then exit 1; fi
# Written before each project had its own network: re-applying another service moves it.
sed -i "s/everyup-collector:/everyup-monitoring:/" "$work/app/docker-compose.everyup.yml"
: > "$CALLS"
sh "$work/helper" apply "$work/app/compose.yml" --project=demo --report=agent_test/run app=node
grep -F "  'other':" "$work/app/docker-compose.everyup.yml"
grep -F "  'app':" "$work/app/docker-compose.everyup.yml"
grep -F "OTEL_SERVICE_NAME: 'demo/app'" "$work/app/docker-compose.everyup.yml"
if grep -F everyup-monitoring "$work/app/docker-compose.everyup.yml"; then exit 1; fi
test "$(grep -c -F '      everyup-collector: {}' "$work/app/docker-compose.everyup.yml")" = 2
# app only has the implicit default network, which the override must not take away.
test "$(grep -c -F '      default: {}' "$work/app/docker-compose.everyup.yml")" = 1
grep -A1 -F '      default: {}' "$work/app/docker-compose.everyup.yml" | grep -F everyup-collector
grep -F "name: 'everyup-app-demo'" "$work/app/docker-compose.everyup.yml"
grep -F 'network connect --alias everyup-agent everyup-app-demo everyup-agent' "$CALLS"
grep 'up -d.* app$' "$CALLS"
if grep 'up -d.* other' "$CALLS"; then exit 1; fi
grep -F '"status":"verified"' "$CALLS"
test ! -d "$work/app/.everyup-otel.lock"

sh "$work/helper" rollback "$work/app/compose.yml"
grep -F '"status":"rolled_back"' "$CALLS"
if grep -F "  'app':" "$work/app/docker-compose.everyup.yml"; then exit 1; fi
grep -F "  'other':" "$work/app/docker-compose.everyup.yml"

: > "$CALLS"
if FAIL_VERIFY=true sh "$work/helper" apply "$work/app/compose.yml" --project=demo --report=agent_test/run2 app=node; then exit 1; fi
grep -F '"status":"rolled_back","reason":"verification_failed"' "$CALLS"
if grep -F '"status":"verified"' "$CALLS"; then exit 1; fi
test ! -d "$work/app/.everyup-otel.lock"

: > "$CALLS"
if FAIL_UP=true sh "$work/helper" apply "$work/app/compose.yml" --project=demo --report=agent_test/run3 app=node; then exit 1; fi
grep -F '"status":"rollback_failed","reason":"restart_failed"' "$CALLS"

: > "$CALLS"
sh "$work/helper" reconnect
grep -F 'network connect --alias everyup-agent everyup-app-demo everyup-agent' "$CALLS"

sh "$work/helper" apply "$work/app/compose.yml" --project=demo --report=agent_test/run4 app=node
: > "$CALLS"
sh "$work/helper" remove "$work/app/compose.yml"
grep 'compose.yml up -d.* other app' "$CALLS" || grep 'compose.yml up -d.* app other' "$CALLS"
if grep -F 'docker-compose.everyup.yml up' "$CALLS"; then exit 1; fi
test ! -e "$work/app/docker-compose.everyup.yml"
test ! -e "$work/app/.everyup"
grep -F 'network rm everyup-app-demo' "$CALLS"
grep -F '"status":"rolled_back"' "$CALLS"
`
	var shell []string
	if sh, err := exec.LookPath("sh"); err == nil {
		shell = []string{sh}
	} else if wsl, err := exec.LookPath("wsl.exe"); err == nil {
		shell = []string{wsl, "sh"}
	} else {
		t.Skip("POSIX shell unavailable")
	}

	// The installer under test refuses to run anywhere but Linux. A Git Bash or
	// MSYS shell reaches that guard and dies there, which reports a failure
	// about the host rather than about anything this test asserts.
	probe := exec.Command(shell[0], append(append([]string{}, shell[1:]...), "-c", "uname -s")...)
	kernel, err := probe.Output()
	if err != nil || strings.TrimSpace(string(kernel)) != "Linux" {
		t.Skipf("Linux shell required; this one reports %q", strings.TrimSpace(string(kernel)))
	}

	cmd := exec.Command(shell[0], append(append([]string{}, shell[1:]...), "-s")...)
	cmd.Stdin = strings.NewReader(harness)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("CLI execution: %v\n%s", err, out)
	}
}
