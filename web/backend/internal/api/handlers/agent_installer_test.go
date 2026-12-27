package handlers

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

func TestNewAgentJoinCodeShapeAndTTL(t *testing.T) {
	now := time.Date(2026, 7, 17, 0, 0, 0, 0, time.UTC)
	plain, hash, expiresAt, err := newAgentJoinCode(now)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(plain, "evup_join_") || len(plain) != len("evup_join_")+32 {
		t.Fatalf("unexpected join code shape: %q", plain)
	}
	if len(hash) != 64 || !expiresAt.Equal(now.Add(10*time.Minute)) {
		t.Fatalf("hash length=%d expiresAt=%s", len(hash), expiresAt)
	}
}

func TestBuildAgentComposePassesDockerComposeValidation(t *testing.T) {
	docker, err := exec.LookPath("docker")
	if err != nil {
		t.Skip("docker CLI is not installed")
	}
	compose := buildAgentCompose("https://everyup.example.com", "edge \"east\"", "evup_svc_test", models.DefaultAgentProfile(), true)
	path := filepath.Join(t.TempDir(), "compose.yaml")
	if err := os.WriteFile(path, []byte(compose), 0o600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(docker, "compose", "-f", path, "config", "--quiet")
	cmd.Env = append(os.Environ(), "EVERYUP_DOCKER_GID=999")
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("docker compose config: %v\n%s", err, output)
	}
}

func TestAgentBundleIncludesSharedMonitoringNetwork(t *testing.T) {
	compose := buildAgentCompose("https://everyup.example.com", "edge", "evup_svc_test", models.DefaultAgentProfile(), true)
	for _, expected := range []string{
		"everyup-monitoring:",
		"name: everyup-monitoring",
		"OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: \"http://everyup-agent:4318/v1/traces\"",
	} {
		if !strings.Contains(compose, expected) {
			t.Fatalf("generated Compose is missing %q", expected)
		}
	}
	if !strings.Contains(agentInstallerScript, "/usr/local/bin/everyup-otel") {
		t.Fatal("installer does not install the OTel helper")
	}
}

func TestBuildAgentComposeOmitsUnselectedPrivileges(t *testing.T) {
	profile := models.AgentProfile{
		Kind:         models.AgentProfileBasic,
		Capabilities: []string{models.AgentCapabilityUptime, models.AgentCapabilityLogs},
	}
	compose := buildAgentCompose("https://everyup.example.com", "edge", "evup_svc_test", profile, true)
	for _, unwanted := range []string{"everyup-ebpf:", "privileged: true", "pid: \"host\"", "- /:/hostfs:ro"} {
		if strings.Contains(compose, unwanted) {
			t.Fatalf("basic Compose must omit %q", unwanted)
		}
	}
	for _, expected := range []string{
		"EVERYUP_DOCKER_DISCOVERY_ENABLED: \"true\"",
		"EVERYUP_DOCKER_LOGS_ENABLED: \"true\"",
		"EVERYUP_HOST_METRICS_ENABLED: \"false\"",
		"EVERYUP_TELEMETRY_GATEWAY_ENABLED: \"false\"",
		"group_add:",
		"- /var/run/docker.sock:/var/run/docker.sock:ro",
		"security_opt:\n      - label=disable",
	} {
		if !strings.Contains(compose, expected) {
			t.Fatalf("basic Compose is missing %q", expected)
		}
	}
}

func TestBuildAgentComposeLeavesOutObserverOnUnsupportedKernel(t *testing.T) {
	compose := buildAgentCompose("https://everyup.example.com", "edge", "evup_svc_test", models.DefaultAgentProfile(), false)
	for _, unwanted := range []string{"everyup-ebpf:", "privileged: true", "everyup-obi-config"} {
		if strings.Contains(compose, unwanted) {
			t.Fatalf("Compose must omit %q", unwanted)
		}
	}
	for _, expected := range []string{"# everyup-ebpf is left out", "EVERYUP_TELEMETRY_GATEWAY_ENABLED: \"true\"", "- /:/hostfs:ro"} {
		if !strings.Contains(compose, expected) {
			t.Fatalf("Compose is missing %q", expected)
		}
	}
}

func TestNormalizeAgentProfileAddsDockerDiscoveryPrerequisites(t *testing.T) {
	profile, err := normalizeAgentProfile(models.AgentProfile{
		Kind:         models.AgentProfileCustom,
		Capabilities: []string{models.AgentCapabilityLogs, models.AgentCapabilityMetrics},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !profile.Has(models.AgentCapabilityUptime) || !profile.Has(models.AgentCapabilityLogs) || !profile.Has(models.AgentCapabilityMetrics) {
		t.Fatalf("unexpected effective profile: %+v", profile)
	}
	if profile.Has(models.AgentCapabilityInfrastructure) || profile.Has(models.AgentCapabilityAPI) {
		t.Fatalf("profile gained unrelated capabilities: %+v", profile)
	}
	if _, err := normalizeAgentProfile(models.AgentProfile{Kind: models.AgentProfileCustom}); err == nil {
		t.Fatal("empty custom profile must be rejected")
	}
}

func TestAgentOTelCLIScriptShapeAndSyntax(t *testing.T) {
	for _, expected := range []string{
		"everyup-otel apply",
		"verify_instrumentation",
		"rollback_internal",
		"docker-compose.everyup.yml",
		"everyup-monitoring",
	} {
		if !strings.Contains(agentOTelCLIScript, expected) {
			t.Fatalf("OTel CLI is missing %q", expected)
		}
	}
	if strings.Contains(agentOTelCLIScript, "evup_svc_") || strings.Contains(agentOTelCLIScript, "evup_join_") {
		t.Fatal("public OTel CLI must not contain an Agent credential")
	}

	if sh, err := exec.LookPath("sh"); err == nil {
		path := filepath.Join(t.TempDir(), "everyup-otel")
		if err := os.WriteFile(path, []byte(agentOTelCLIScript), 0o700); err != nil {
			t.Fatal(err)
		}
		if output, err := exec.Command(sh, "-n", path).CombinedOutput(); err != nil {
			t.Fatalf("sh -n: %v\n%s", err, output)
		}
		if output, err := exec.Command(sh, path, "--help").CombinedOutput(); err != nil {
			t.Fatalf("help command: %v\n%s", err, output)
		}
		return
	}

	// Windows development machines commonly have a POSIX shell only through
	// WSL. Feed the script over stdin so the same syntax and help checks run.
	wsl, err := exec.LookPath("wsl.exe")
	if err != nil {
		t.Skip("POSIX shell is not installed")
	}
	for _, args := range [][]string{{"sh", "-n"}, {"sh", "-s", "--", "--help"}} {
		cmd := exec.Command(wsl, args...)
		cmd.Stdin = strings.NewReader(agentOTelCLIScript)
		if output, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("wsl %s: %v\n%s", strings.Join(args, " "), err, output)
		}
	}
}

func TestNormalizeAgentBaseURL(t *testing.T) {
	if got, err := normalizeAgentBaseURL(" https://example.com/everyup/ "); err != nil || got != "https://example.com/everyup" {
		t.Fatalf("got=%q err=%v", got, err)
	}
	for _, value := range []string{"localhost:3001", "file:///tmp/x", "https://user:pass@example.com", "https://example.com?q=1"} {
		if _, err := normalizeAgentBaseURL(value); err == nil {
			t.Fatalf("normalizeAgentBaseURL(%q) should fail", value)
		}
	}
}

// OBI traces every child of a traced process, so the Collector stays untouched only while its parents are excluded.
func TestBuildAgentComposeKeepsObserverOffTheCollectorAndDocker(t *testing.T) {
	compose := buildAgentCompose("https://everyup.example.com", "edge", "evup_svc_test", models.DefaultAgentProfile(), true)
	for _, excluded := range []string{"*everyup-agent*", "*containerd*", "*/dockerd", "*/docker-proxy", "*/systemd", "*/runc", "/memfd:runc*"} {
		if !strings.Contains(compose, "          - exe_path: \""+excluded+"\"\n") {
			t.Fatalf("Compose does not exclude %q from the observer", excluded)
		}
	}
	// Without it, an app that is still runc when the observer starts and listens later is never observed.
	if !strings.Contains(compose, "          - open_ports: \"1-65535\"\n            container_name: \"*\"\n") {
		t.Fatal("the observer does not look at processes again when a port opens")
	}
	// Smaller maps with the default wakeup_len lose requests from 200 a second on. Both kinds of server need the pair.
	server, err := os.ReadFile("collector_install.sh")
	if err != nil {
		t.Fatal(err)
	}
	for name, config := range map[string]string{"Docker": compose, "Linux": string(server)} {
		if !strings.Contains(config, "global_scale_factor: -2\n") || !strings.Contains(config, "wakeup_len: 100\n") {
			t.Fatalf("%s: the map size and wakeup_len belong together", name)
		}
	}
	// Without it, running the installer again leaves the observer on its old configuration.
	if !strings.Contains(compose, "    labels:\n      everyup.obi-config: \"") {
		t.Fatal("the observer service does not change with its configuration")
	}
}

// The programs that run on the server itself are not the observer's: OBI would load its agent into their
// JVMs and open the debugger port of their Node.js.
func TestBuildAgentComposeKeepsObserverOffTheServersOwnPrograms(t *testing.T) {
	compose := buildAgentCompose("https://everyup.example.com", "edge", "evup_svc_test", models.DefaultAgentProfile(), true)
	_, observer, _ := strings.Cut(compose, "  everyup-ebpf:\n")
	if strings.Contains(observer, "containers_only") || strings.Count(observer, "            container_name: \"*\"\n") != 2 {
		t.Fatal("the observer selects processes that Docker does not know")
	}
	for _, expected := range []string{"    cgroup: private\n", "    stop_grace_period: 60s\n", "    oom_score_adj: 1000\n", "      - /var/run/docker.sock:/var/run/docker.sock:ro\n"} {
		if !strings.Contains(observer, expected) {
			t.Fatalf("the observer cannot tell containers apart without %q", expected)
		}
	}
}

// agent/docker-compose.yml is for installing by hand. Its observer must be the one the install command sets up.
func TestManualComposeHasTheSameObserver(t *testing.T) {
	manual, err := os.ReadFile("../../../../../agent/docker-compose.yml")
	if err != nil {
		t.Fatal(err)
	}
	// The service and its configuration, without comments, indentation and the label that marks a new configuration.
	observer := func(compose string) string {
		var lines []string
		in := false
		for _, line := range strings.Split(strings.ReplaceAll(compose, "\r\n", "\n"), "\n") {
			text, _, _ := strings.Cut(line, " #")
			text = strings.TrimSpace(text)
			if text == "" || strings.HasPrefix(text, "#") || strings.HasPrefix(text, "everyup.obi-config:") {
				continue
			}
			if indent := len(line) - len(strings.TrimLeft(line, " ")); indent == 0 {
				in = text == "configs:"
			} else if indent == 2 {
				in = text == "everyup-ebpf:" || text == "everyup-obi-config:"
			}
			if in {
				lines = append(lines, text)
			}
		}
		return strings.Join(lines, "\n")
	}
	installed := observer(buildAgentCompose("https://everyup.example.com", "edge", "evup_svc_test", models.DefaultAgentProfile(), true))
	if !strings.Contains(installed, "privileged: true") || !strings.Contains(installed, "wakeup_len: 100") {
		t.Fatalf("the comparison misses the observer:\n%s", installed)
	}
	if got := observer(string(manual)); got != installed {
		t.Fatalf("agent/docker-compose.yml has another observer. Change it as well, and raise everyup.obi-config in it.\n--- by hand\n%s\n--- install command\n%s", got, installed)
	}
}

// With an empty lockdown file OBI never writes to the memory of the apps it observes.
func TestBuildAgentComposeKeepsObserverFromWritingToApps(t *testing.T) {
	compose := buildAgentCompose("https://everyup.example.com", "edge", "evup_svc_test", models.DefaultAgentProfile(), true)
	if !strings.Contains(compose, "    tmpfs:\n      - /sys/kernel/security\n    volumes:\n      - /dev/null:/sys/kernel/security/lockdown:ro\n") {
		t.Fatal("the observer does not see an empty lockdown file")
	}
}
