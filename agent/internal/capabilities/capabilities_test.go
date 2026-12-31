package capabilities

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestCheckSupportedHost(t *testing.T) {
	root := supportedHost(t, "6.8.0-55-generic", "[none] integrity confidentiality")
	report := Check(Inputs{
		HostRoot:           root,
		Arch:               "amd64",
		DockerEnabled:      true,
		DockerReachable:    true,
		HostMetricsEnabled: true,
		ObserverFound:      true,
		ObserverState:      "running",
		Now:                time.Unix(100, 0).UTC(),
	})

	if report.ContainerMonitoring.State != StateAvailable || report.HostMetrics.State != StateAvailable {
		t.Fatalf("base capabilities = %+v", report)
	}
	if report.AutomaticTracing.State != StateAvailable {
		t.Fatalf("AutomaticTracing = %+v", report.AutomaticTracing)
	}
	if report.ContextPropagation.State != StateDegraded || report.ContextPropagation.Reason != "not_enabled" {
		t.Fatalf("ContextPropagation = %+v", report.ContextPropagation)
	}
	if !report.Host.BTF || report.Host.Lockdown != "none" || report.Host.CPUCores != 2 || report.Host.MemoryTotal != 1<<20 {
		t.Fatalf("Host = %+v", report.Host)
	}
}

func TestCheckReportsMissingBTFWithoutDisablingBaseMonitoring(t *testing.T) {
	root := supportedHost(t, "5.15.0", "none [integrity] confidentiality")
	if err := os.Remove(filepath.Join(root, "sys", "kernel", "btf", "vmlinux")); err != nil {
		t.Fatal(err)
	}
	report := Check(Inputs{
		HostRoot:           root,
		Arch:               "arm64",
		DockerEnabled:      true,
		DockerReachable:    true,
		HostMetricsEnabled: true,
		ObserverFound:      true,
		ObserverState:      "running",
	})

	if report.AutomaticTracing.State != StateUnavailable || report.AutomaticTracing.Reason != "btf_missing" {
		t.Fatalf("AutomaticTracing = %+v", report.AutomaticTracing)
	}
	if report.ContainerMonitoring.State != StateAvailable || report.HostMetrics.State != StateAvailable {
		t.Fatalf("base capabilities should remain available: %+v", report)
	}
}

func TestCheckKernelVersion(t *testing.T) {
	for kernel, supported := range map[string]bool{
		"4.18.0-553.el8_10.x86_64": true,
		"4.18.0-25-generic":        false,
		"5.4.0-216-generic":        false,
		"5.10.0-32-amd64":          true,
	} {
		report := Check(Inputs{
			HostRoot:        supportedHost(t, kernel, "[none]"),
			Arch:            "amd64",
			DockerEnabled:   true,
			DockerReachable: true,
			ObserverFound:   true,
			ObserverState:   "running",
		})
		if got := report.AutomaticTracing; (got.State == StateAvailable) != supported || !supported && got.Reason != "unsupported_kernel" {
			t.Errorf("%s: AutomaticTracing = %+v", kernel, got)
		}
	}
}

func TestCheckTellsMissingObserverFromStoppedOne(t *testing.T) {
	in := Inputs{HostRoot: supportedHost(t, "6.8.0", "[none]"), Arch: "amd64", DockerEnabled: true, DockerReachable: true}
	if got := Check(in).AutomaticTracing; got.State != StateUnavailable || got.Reason != "observer_not_installed" {
		t.Errorf("without the observer: %+v", got)
	}
	in.ObserverFound, in.ObserverState = true, "exited"
	if got := Check(in).AutomaticTracing; got.State != StateDegraded || got.Reason != "observer_not_running" {
		t.Errorf("with a stopped observer: %+v", got)
	}
}

func supportedHost(t *testing.T, kernel, lockdown string) string {
	t.Helper()
	root := t.TempDir()
	writeHostFile(t, root, "etc/os-release", "ID=ubuntu\nPRETTY_NAME=\"Ubuntu 24.04 LTS\"\n")
	writeHostFile(t, root, "proc/sys/kernel/osrelease", kernel)
	writeHostFile(t, root, "proc/stat", "cpu 1 2 3 4\ncpu0 1 1 1 1\ncpu1 1 1 1 1\n")
	writeHostFile(t, root, "proc/meminfo", "MemTotal: 1024 kB\n")
	writeHostFile(t, root, "sys/kernel/btf/vmlinux", "btf")
	writeHostFile(t, root, "sys/kernel/security/lockdown", lockdown)
	return root
}

func writeHostFile(t *testing.T, root, relative, content string) {
	t.Helper()
	path := filepath.Join(root, filepath.FromSlash(relative))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}
