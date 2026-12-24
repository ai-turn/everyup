package config

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// TestLoadFileAndEnvOverride verifies precedence: env > config file > defaults. Settings saved on
// the screen are covered by cmd/server/settings_restart_test.go.
func TestLoadFileAndEnvOverride(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	fileJSON := `{
		"server": {"host": "127.0.0.1", "port": 4000, "mode": "development"},
		"alerts": {"consecutiveFailures": 5},
		"retention": {"metrics": "14d"}
	}`
	if err := os.WriteFile(path, []byte(fileJSON), 0644); err != nil {
		t.Fatal(err)
	}

	t.Setenv("EVERYUP_SERVER_PORT", "5555")
	t.Setenv("EVERYUP_SERVER_ALLOWORIGINS", "https://example.com")

	c, err := Load(path)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}

	if c.Server.Port != 5555 {
		t.Errorf("env should override file: port = %d, want 5555", c.Server.Port)
	}
	if c.Server.Host != "127.0.0.1" {
		t.Errorf("file should override default: host = %q", c.Server.Host)
	}
	if c.Server.AllowOrigins != "https://example.com" {
		t.Errorf("env-only key not applied: allowOrigins = %q", c.Server.AllowOrigins)
	}
	if c.Alerts.ConsecutiveFailures != 5 {
		t.Errorf("consecutiveFailures = %d, want 5 (from file)", c.Alerts.ConsecutiveFailures)
	}
	if c.Alerts.LogAlertCooldown != 5 {
		t.Errorf("logAlertCooldown = %d, want default 5", c.Alerts.LogAlertCooldown)
	}
	if c.Retention.Metrics != "14d" || c.Retention.Logs != "3d" {
		t.Errorf("retention = %q/%q, want 14d (file) / 3d (default)", c.Retention.Metrics, c.Retention.Logs)
	}
}

// Every retention value the settings screen offers, plus the units docs/reference/web.md lists.
func TestGetRetentionDuration(t *testing.T) {
	day := 24 * time.Hour
	for in, want := range map[string]time.Duration{
		"1d": day, "7d": 7 * day, "90d": 90 * day, "1y": 365 * day, "2Y": 730 * day,
		"12h": 12 * time.Hour, "30m": 30 * time.Minute, "14": 14 * day, "": 7 * day,
	} {
		if got := GetRetentionDuration(in); got != want {
			t.Errorf("GetRetentionDuration(%q) = %v, want %v", in, got, want)
		}
	}
}
