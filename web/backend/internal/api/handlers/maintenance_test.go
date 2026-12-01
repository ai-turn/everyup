package handlers_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/api/handlers"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// Checks taken during maintenance leave uptime: numerator and denominator alike, in the 24h and 30d
// summaries, the 90-day days, the 24h buckets, and the isolated failures. They show on the
// maintenance run instead.
func TestMaintenanceExcludedFromUptime(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "maintenance-uptime-1")
	auth := authHeader(token)
	now := time.Now()
	seedMonitors(t, "api", "web")
	if err := database.NewServerRepository().Create(&models.Server{ID: "srv", Name: "db-01"}); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`UPDATE services SET server_id = 'srv' WHERE id = 'api'`); err != nil {
		t.Fatal(err)
	}

	// Validation: a target is required and must exist.
	for _, body := range []map[string]any{
		{"name": "x", "repeat": "once", "startsAt": now, "endsAt": now.Add(time.Hour), "timezone": "Asia/Seoul"},
		{"name": "x", "serverIds": []string{"nope"}, "repeat": "once", "startsAt": now, "endsAt": now.Add(time.Hour), "timezone": "Asia/Seoul"},
	} {
		if resp, _ := ts.doRequest(t, "POST", "/api/v1/maintenance-windows", body, auth...); resp.StatusCode != http.StatusBadRequest {
			t.Fatalf("invalid window accepted: %d", resp.StatusCode)
		}
	}
	resp, created := ts.doRequest(t, "POST", "/api/v1/maintenance-windows", map[string]any{
		"name": "DB 엔진 업그레이드", "serverIds": []string{"srv"}, "repeat": "once",
		"startsAt": now.Add(-time.Hour), "endsAt": now.Add(time.Hour), "timezone": "Asia/Seoul",
		"suppressAlerts": true, "showOnStatusPage": true,
	}, auth...)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create: %d %+v", resp.StatusCode, created.Error)
	}
	view := decodeData[handlers.MaintenanceView](t, created.Data)
	if view.State != "active" || view.MonitorCount != 1 || len(view.Targets) != 1 || view.Targets[0].Name != "db-01" || view.Targets[0].MonitorCount != 1 {
		t.Fatalf("view: %+v", view)
	}

	metrics := database.NewMetricRepository()
	add := func(id string, ok bool, at time.Time, maintenance string) {
		status := models.CheckStatusSuccess
		if !ok {
			status = models.CheckStatusFailure
		}
		if err := metrics.Create(&models.Metric{ServiceID: id, Status: status, ResponseTime: 100, CheckedAt: at, MaintenanceID: maintenance}); err != nil {
			t.Fatal(err)
		}
	}
	// 9 successes and one failure before the window, 4 failures inside it.
	for i := 0; i < 10; i++ {
		add("api", i != 0, now.Add(-3*time.Hour+time.Duration(i)*time.Minute), "")
	}
	for i := 0; i < 4; i++ {
		add("api", false, now.Add(-30*time.Minute+time.Duration(i)*time.Minute), view.ID)
	}

	_, summary := ts.doRequest(t, "GET", "/api/v1/services/api/metrics/summary?duration=24h", nil, auth...)
	s := decodeData[models.MetricSummary](t, summary.Data)
	if s.TotalChecks != 10 || s.SuccessfulChecks != 9 || s.Uptime != 90 {
		t.Fatalf("24h summary counts maintenance checks: %+v", s)
	}

	_, history := ts.doRequest(t, "GET", "/api/v1/services/api/uptime?days=90", nil, auth...)
	var h struct {
		Percentage float64 `json:"percentage"`
		Days       []struct {
			Checks, Success, Maintenance, MaintenanceFailures int
		} `json:"days"`
	}
	if err := json.Unmarshal(history.Data, &h); err != nil {
		t.Fatal(err)
	}
	var checks, maint, maintFail int
	for _, d := range h.Days {
		checks, maint, maintFail = checks+d.Checks, maint+d.Maintenance, maintFail+d.MaintenanceFailures
	}
	if checks != 10 || maint != 4 || maintFail != 4 {
		t.Fatalf("90-day days: checks %d maintenance %d/%d (%+v)", checks, maint, maintFail, h.Days)
	}

	_, buckets := ts.doRequest(t, "GET", "/api/v1/services/api/metrics/history?range=24h", nil, auth...)
	var total, inMaintenance int
	for _, p := range decodeData[[]models.ServiceHistoryPoint](t, buckets.Data) {
		total, inMaintenance = total+p.Total, inMaintenance+p.Maintenance
	}
	if total != 10 || inMaintenance != 4 {
		t.Fatalf("24h buckets: total %d maintenance %d", total, inMaintenance)
	}

	_, failures := ts.doRequest(t, "GET", "/api/v1/services/api/failures?days=90", nil, auth...)
	if got := decodeData[[]models.Metric](t, failures.Data); len(got) != 1 {
		t.Fatalf("isolated failures include maintenance checks: %+v", got)
	}

	_, runs := ts.doRequest(t, "GET", "/api/v1/services/api/maintenance?days=90", nil, auth...)
	r := decodeData[[]database.MonitorMaintenance](t, runs.Data)
	if len(r) != 1 || !r[0].Active || r[0].Checks != 4 || r[0].Failures != 4 || r[0].Name != "DB 엔진 업그레이드" {
		t.Fatalf("maintenance runs: %+v", r)
	}
	if _, other := ts.doRequest(t, "GET", "/api/v1/services/web/maintenance?days=90", nil, auth...); len(decodeData[[]database.MonitorMaintenance](t, other.Data)) != 0 {
		t.Fatal("a monitor on another server got the run")
	}

	_, list := ts.doRequest(t, "GET", "/api/v1/services?type=http", nil, auth...)
	for _, svc := range decodeData[[]models.Service](t, list.Data) {
		if (svc.ID == "api") != (svc.Maintenance != nil) {
			t.Fatalf("%s maintenance = %+v", svc.ID, svc.Maintenance)
		}
		if svc.ID == "api" && (!svc.Maintenance.SuppressAlerts || *svc.Uptime != 90) {
			t.Fatalf("api: %+v uptime %v", svc.Maintenance, *svc.Uptime)
		}
	}
}

func TestMaintenancePastIsReadOnlyAndPublicPayload(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "maintenance-public-1")
	auth := authHeader(token)
	now := time.Now()
	seedMonitors(t, "api", "secret")
	repo := database.NewMaintenanceRepository()
	start, end := now.Add(-3*time.Hour), now.Add(-2*time.Hour)
	past := &models.MaintenanceWindow{ID: "past", Name: "지난 점검", MonitorIDs: []string{"api"}, Repeat: "once", StartsAt: &start, EndsAt: &end,
		Timezone: "UTC", SuppressAlerts: true, ShowOnStatusPage: true, CreatedAt: start, UpdatedAt: start}
	if err := repo.Create(past); err != nil {
		t.Fatal(err)
	}
	resp, _ := ts.doRequest(t, "PUT", "/api/v1/maintenance-windows/past", map[string]any{
		"name": "x", "monitorIds": []string{"api"}, "repeat": "once", "startsAt": now, "endsAt": now.Add(time.Hour), "timezone": "UTC",
	}, auth...)
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("past window edited: %d", resp.StatusCode)
	}

	soon, soonEnd := now.Add(2*time.Hour), now.Add(3*time.Hour)
	for _, w := range []*models.MaintenanceWindow{
		{ID: "shown", Name: "CDN 인증서 교체", MonitorIDs: []string{"api", "secret"}, Repeat: "once", StartsAt: &soon, EndsAt: &soonEnd, Timezone: "UTC", ShowOnStatusPage: true},
		{ID: "hidden", Name: "내부 작업", MonitorIDs: []string{"api"}, Repeat: "once", StartsAt: &soon, EndsAt: &soonEnd, Timezone: "UTC"},
		{ID: "weekly", Name: "주간 재시작", MonitorIDs: []string{"api"}, Repeat: "weekly", Weekdays: []int{0, 1, 2, 3, 4, 5, 6},
			StartTime: now.Add(time.Hour).UTC().Format("15:04"), EndTime: now.Add(90 * time.Minute).UTC().Format("15:04"), Timezone: "UTC", ShowOnStatusPage: true},
	} {
		w.CreatedAt, w.UpdatedAt = now, now
		if err := repo.Create(w); err != nil {
			t.Fatal(err)
		}
	}
	// The page publishes only "api", under its own display name.
	got, err := repo.PublicForMonitors(map[string]string{"api": "결제"}, now, 24*time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Name != "주간 재시작" || got[1].Name != "CDN 인증서 교체" || got[0].Ongoing {
		t.Fatalf("public maintenance: %+v", got)
	}
	raw, _ := json.Marshal(got)
	for _, leak := range []string{"api", "secret", "shown", "UTC\"", "serverIds", "monitorIds"} {
		if strings.Contains(string(raw), leak) {
			t.Fatalf("public payload leaks %q: %s", leak, raw)
		}
	}
	if len(got[1].Monitors) != 1 || got[1].Monitors[0] != "결제" {
		t.Fatalf("affected names: %+v", got[1].Monitors)
	}
}
