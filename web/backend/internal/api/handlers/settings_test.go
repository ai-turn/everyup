package handlers_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/config"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

type settingsBody struct {
	Alerts struct {
		ConsecutiveFailures int  `json:"consecutiveFailures"`
		AckNotify           bool `json:"ackNotify"`
		FollowingRules      int  `json:"followingRules"`
	} `json:"alerts"`
	Retention struct {
		Metrics         string    `json:"metrics"`
		Logs            string    `json:"logs"`
		AuditDays       int       `json:"auditDays"`
		ApiRequestsDays int       `json:"apiRequestsDays"`
		SpansDays       int       `json:"spansDays"`
		OtelMetricsDays int       `json:"otelMetricsDays"`
		SystemMetrics   string    `json:"systemMetrics"`
		NextCleanupAt   time.Time `json:"nextCleanupAt"`
	} `json:"retention"`
	System struct {
		CollectInterval        int `json:"collectInterval"`
		RunningCollectInterval int `json:"runningCollectInterval"`
	} `json:"system"`
	FromEnv []string `json:"fromEnv"`
}

// loadTestConfig starts from the defaults and puts the previous config back afterwards.
func loadTestConfig(t *testing.T) {
	t.Helper()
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
}

// PUT /settings is a merge: a field the body leaves out keeps its stored value.
// The settings screen saves one field per click, so a replace would reset its siblings.
func TestSettings_PartialUpdateKeepsOtherFields(t *testing.T) {
	loadTestConfig(t)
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

// The traces, API request and metric retentions save like the other three. A value under a day is
// refused before anything is written, and an unchanged value a client echoes back is not checked.
func TestSettings_EveryRetention(t *testing.T) {
	loadTestConfig(t)
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	get := func() (s settingsBody) {
		t.Helper()
		_, got := ts.doRequest(t, "GET", "/api/v1/settings", nil, auth...)
		if err := json.Unmarshal(got.Data, &s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	put := func(body map[string]any) int {
		t.Helper()
		resp, _ := ts.doRequest(t, "PUT", "/api/v1/settings", body, auth...)
		return resp.StatusCode
	}

	r := get().Retention
	if r.ApiRequestsDays != 14 || r.SpansDays != 7 || r.OtelMetricsDays != 7 || r.SystemMetrics != "7d" {
		t.Fatalf("defaults: %+v", r)
	}
	if until := time.Until(r.NextCleanupAt); until <= 0 || until > 25*time.Hour || r.NextCleanupAt.In(time.Local).Hour() != 0 {
		t.Fatalf("nextCleanupAt = %v, want the next midnight", r.NextCleanupAt)
	}

	if code := put(map[string]any{"retention": map[string]any{"apiRequestsDays": 3, "spansDays": 1, "otelMetricsDays": 3, "systemMetrics": "3d"}}); code != http.StatusOK {
		t.Fatalf("PUT status %d", code)
	}
	if c := config.Get().Retention; c.ApiRequestsDays != 3 || c.SpansDays != 1 || c.OtelMetricsDays != 3 || c.SystemMetrics != "3d" {
		t.Fatalf("the cleanup reads %+v", c)
	}
	saved, err := database.SavedSettings()
	if err != nil || saved["retention.spansDays"] != "1" || saved["retention.nextCleanupAt"] != "" {
		t.Fatalf("saved %v (%v)", saved, err)
	}

	for _, bad := range []map[string]any{
		{"apiRequestsDays": 0}, {"spansDays": -1}, {"otelMetricsDays": 0}, {"spansDays": 200000},
		{"systemMetrics": "0d"}, {"systemMetrics": "12h"}, {"systemMetrics": "soon"}, {"systemMetrics": "200000d"}, {"logs": "30m"},
	} {
		if code := put(map[string]any{"retention": bad, "alerts": map[string]any{"ackNotify": false}}); code != http.StatusBadRequest {
			t.Errorf("PUT %v status %d, want 400", bad, code)
		}
	}
	if s := get(); !s.Alerts.AckNotify || s.Retention.SpansDays != 1 || s.Retention.SystemMetrics != "3d" {
		t.Errorf("a refused request changed something: %+v", s)
	}

	config.Get().Retention.SystemMetrics = "12h" // e.g. from an environment variable
	if code := put(map[string]any{"retention": map[string]any{"systemMetrics": "12h", "logs": "7d"}}); code != http.StatusOK {
		t.Errorf("echoing the value in use: status %d", code)
	}
}

// Saving the failure count also moves the down rules that used the old count, so the incident and the
// alert keep agreeing on "down". Rules with their own count and push monitors keep theirs.
func TestSettings_FailureCountMovesTheRulesThatFollowIt(t *testing.T) {
	loadTestConfig(t)
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	now := time.Now()
	for id, typ := range map[string]models.ServiceType{"web": models.ServiceTypeHTTP, "beat": models.ServiceTypePush} {
		if err := database.NewServiceRepository().Create(&models.Service{ID: id, Name: id, Type: typ, URL: "https://a.example.com", Interval: 60, Timeout: 5000}); err != nil {
			t.Fatal(err)
		}
	}
	rules := database.NewAlertRuleRepository()
	rule := func(id, service string, metric models.AlertMetric, duration int, enabled bool) {
		t.Helper()
		r := &models.AlertRule{ID: id, Name: id, Type: models.AlertRuleTypeService, Metric: metric, Operator: models.AlertOperatorGTE,
			Threshold: 400, Duration: duration, Severity: models.AlertSeverityCritical, IsEnabled: enabled, CreatedAt: now, UpdatedAt: now}
		if service != "" {
			r.ServiceID = &service
		}
		if err := rules.Create(r); err != nil {
			t.Fatal(err)
		}
	}
	rule("same", "web", models.AlertMetricHTTPStatus, 3, true)
	rule("every", "", models.AlertMetricHTTPStatus, 3, true)
	rule("off", "web", models.AlertMetricHTTPStatus, 3, false)
	rule("own", "web", models.AlertMetricHTTPStatus, 5, true)
	rule("push", "beat", models.AlertMetricHTTPStatus, 3, true)
	rule("slow", "web", models.AlertMetricResponseTime, 3, true)
	durations := func() string {
		t.Helper()
		var out []string
		for _, id := range []string{"same", "every", "off", "own", "push", "slow"} {
			r, err := rules.GetByID(id)
			if err != nil || r == nil {
				t.Fatal(id, err)
			}
			out = append(out, fmt.Sprintf("%s=%d", id, r.Duration))
		}
		return strings.Join(out, " ")
	}
	var before settingsBody
	_, got := ts.doRequest(t, "GET", "/api/v1/settings", nil, auth...)
	if err := json.Unmarshal(got.Data, &before); err != nil {
		t.Fatal(err)
	}
	put := func(n int) (*http.Response, apiResponse) {
		return ts.doRequest(t, "PUT", "/api/v1/settings", map[string]any{"alerts": map[string]any{"consecutiveFailures": n}}, auth...)
	}

	// Both or neither: when the rules cannot be written, the setting stays too.
	if _, err := database.DB.Exec(`CREATE TRIGGER no_rules BEFORE UPDATE ON alert_rules BEGIN SELECT RAISE(ABORT, 'no'); END`); err != nil {
		t.Fatal(err)
	}
	if resp, _ := put(2); resp.StatusCode != http.StatusInternalServerError || config.Get().Alerts.ConsecutiveFailures != 3 {
		t.Fatalf("status %d, failures %d after a failed write", resp.StatusCode, config.Get().Alerts.ConsecutiveFailures)
	}
	if saved, _ := database.SavedSettings(); len(saved) != 0 {
		t.Fatalf("saved %v although the rules failed", saved)
	}
	if _, err := database.DB.Exec(`DROP TRIGGER no_rules`); err != nil {
		t.Fatal(err)
	}

	resp, got := put(2)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status %d", resp.StatusCode)
	}
	if want := "same=2 every=2 off=2 own=5 push=3 slow=3"; durations() != want {
		t.Fatalf("rules %s, want %s", durations(), want)
	}
	if before.Alerts.FollowingRules != 3 {
		t.Fatalf("followingRules = %d, want the 3 rules the save moved", before.Alerts.FollowingRules)
	}
	var metadata string
	if err := database.DB.QueryRow(`SELECT changes FROM audit_events WHERE action = 'settings.update' ORDER BY id DESC LIMIT 1`).Scan(&metadata); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(metadata, `"alerts.changedRules"`) || !strings.Contains(metadata, `3`) {
		t.Fatalf("audit changes %s, want the 3 rules", metadata)
	}
}
