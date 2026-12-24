package handlers_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/aiturn/everyup/internal/config"
)

type settingsBody struct {
	Alerts struct {
		ConsecutiveFailures int  `json:"consecutiveFailures"`
		AckNotify           bool `json:"ackNotify"`
	} `json:"alerts"`
	Retention struct {
		Metrics   string `json:"metrics"`
		Logs      string `json:"logs"`
		AuditDays int    `json:"auditDays"`
	} `json:"retention"`
	System struct {
		CollectInterval        int `json:"collectInterval"`
		RunningCollectInterval int `json:"runningCollectInterval"`
	} `json:"system"`
	FromEnv []string `json:"fromEnv"`
}

// PUT /settings is a merge: a field the body leaves out keeps its stored value.
// The settings screen saves one field per click, so a replace would reset its siblings.
func TestSettings_PartialUpdateKeepsOtherFields(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(path, []byte(`{}`), 0644); err != nil {
		t.Fatal(err)
	}
	var prev *config.Config
	if cur := config.Get(); cur != nil {
		saved := *cur
		prev = &saved
	}
	if _, err := config.Load(path); err != nil {
		t.Fatal(err)
	}
	// config is process-global; put the values back so later tests see the defaults they expect.
	t.Cleanup(func() {
		if prev != nil {
			*config.Get() = *prev
		} else if err := os.WriteFile(path, []byte(`{}`), 0644); err == nil {
			_, _ = config.Load(path)
		}
	})
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	// The screen locks what an environment variable sets; a value that does not parse sets nothing.
	t.Setenv("EVERYUP_RETENTION_METRICS", "90d")
	t.Setenv("EVERYUP_SYSTEM_COLLECTINTERVAL", "90")
	t.Setenv("EVERYUP_RETENTION_AUDITDAYS", "ninety")

	put := func(body map[string]any) {
		t.Helper()
		if resp, got := ts.doRequest(t, "PUT", "/api/v1/settings", body, auth...); resp.StatusCode != http.StatusOK {
			t.Fatalf("PUT %v status=%d body=%s", body, resp.StatusCode, got.Data)
		}
	}
	put(map[string]any{
		"alerts":    map[string]any{"consecutiveFailures": 5, "ackNotify": false},
		"retention": map[string]any{"metrics": "30d", "logs": "30d", "auditDays": 365},
		"system":    map[string]any{"collectInterval": 60},
	})

	// One field per request, as the screen sends them.
	put(map[string]any{"retention": map[string]any{"metrics": "90d"}})
	put(map[string]any{"alerts": map[string]any{"ackNotify": true}})
	put(map[string]any{"system": map[string]any{"collectInterval": 15}})

	_, got := ts.doRequest(t, "GET", "/api/v1/settings", nil, auth...)
	var s settingsBody
	if err := json.Unmarshal(got.Data, &s); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(s.FromEnv, " "); got != "system.collectInterval retention.metrics" {
		t.Fatalf("fromEnv = %q", got)
	}
	// Saving through the API still works for them.
	if s.Retention.Metrics != "90d" || s.Retention.Logs != "30d" || s.Retention.AuditDays != 365 {
		t.Fatalf("retention after partial updates: %+v", s.Retention)
	}
	if s.Alerts.ConsecutiveFailures != 5 || !s.Alerts.AckNotify {
		t.Fatalf("alerts after partial updates: %+v", s.Alerts)
	}
	// The collector still runs with the interval it started with (default 5) until the next start.
	if s.System.CollectInterval != 15 || s.System.RunningCollectInterval != 5 {
		t.Fatalf("system after partial updates: %+v", s.System)
	}
}
