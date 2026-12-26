package handlers_test

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

func decodeData[T any](t *testing.T, data any) T {
	t.Helper()
	raw, err := json.Marshal(data)
	if err != nil {
		t.Fatalf("re-marshal data: %v", err)
	}
	var out T
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("decode data: %v", err)
	}
	return out
}

func seedMonitors(t *testing.T, ids ...string) {
	t.Helper()
	repo := database.NewServiceRepository()
	for _, id := range ids {
		if err := repo.Create(&models.Service{
			ID: id, Name: id, Type: "http", IsActive: true,
			URL: "https://" + id + ".example.com", Method: "GET", Interval: 60, Timeout: 5000,
		}); err != nil {
			t.Fatalf("create monitor: %v", err)
		}
	}
}

func TestUptimeListIncludesBoundedChecksAndCurrentOutages(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-list-details-1")
	now := time.Now()
	seedMonitors(t, "down", "healthy", "empty", "paused")
	repo := database.NewMetricRepository()
	for _, id := range []string{"down", "healthy"} {
		for index := 0; index < 30; index++ {
			status := models.CheckStatusSuccess
			code, latency, message := 200, 120, ""
			if id == "down" {
				status, code, latency, message = models.CheckStatusFailure, 503, 5000, "upstream unavailable"
			}
			if err := repo.Create(&models.Metric{ServiceID: id, Status: status, StatusCode: code, ResponseTime: latency, ErrorMessage: message, CheckedAt: now.Add(-time.Duration(index) * time.Minute)}); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := repo.Create(&models.Metric{ServiceID: "paused", Status: models.CheckStatusFailure, ResponseTime: 5000, CheckedAt: now.Add(-time.Hour)}); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`UPDATE services SET is_active = 0 WHERE id = 'paused'`); err != nil {
		t.Fatal(err)
	}
	if err := database.NewServerRepository().Create(&models.Server{ID: "server-down", Name: "web-down"}); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`UPDATE services SET server_id = 'server-down' WHERE id = 'down'`); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"down", "healthy", "paused"} {
		if err := database.NewIncidentRepository().Create(&models.Incident{ServiceID: id, Type: models.IncidentTypeDown, Message: id + " outage", StartedAt: now.AddDate(0, 0, -120)}); err != nil {
			t.Fatal(err)
		}
	}
	_, response := ts.doRequest(t, "GET", "/api/v1/services?type=http,tcp&include=checks", nil, authHeader(token)...)
	if !response.Success {
		t.Fatalf("list details: %+v", response.Error)
	}
	byID := make(map[string]models.Service)
	for _, service := range decodeData[[]models.Service](t, response.Data) {
		byID[service.ID] = service
		if service.RecentChecks == nil {
			t.Fatalf("%s: missing check details", service.ID)
		}
		checks := *service.RecentChecks
		for index, check := range checks {
			if check.ServiceID != service.ID || (index > 0 && check.CheckedAt.After(checks[index-1].CheckedAt)) {
				t.Fatalf("wrong scope or order for %s: %+v", service.ID, checks)
			}
		}
	}
	down := byID["down"]
	if len(*down.RecentChecks) != 10 || (*down.RecentChecks)[0].ErrorMessage != "upstream unavailable" || down.ActiveIncident == nil || !down.ActiveIncident.Active {
		t.Fatalf("down details: %+v", down)
	}
	if down.ResponseTime != nil || down.ActiveIncident.DurationSec < 119*86400 {
		t.Fatalf("timeout must not be latency; old active outages must remain visible: %+v", down)
	}
	// Same route shape as the timeline: the monitor under its server.
	if down.ActiveIncident.TargetPath != "/servers/server-down/monitors/down" {
		t.Fatalf("active incident targetPath = %q, want the server route", down.ActiveIncident.TargetPath)
	}
	if len(*byID["healthy"].RecentChecks) != 10 || byID["healthy"].ActiveIncident != nil || byID["paused"].ActiveIncident != nil {
		t.Fatalf("healthy or paused monitor presented as an active outage: %+v", byID)
	}
	if len(*byID["empty"].RecentChecks) != 0 || len(*byID["paused"].RecentChecks) != 1 {
		t.Fatalf("empty and paused histories: %+v", byID)
	}
	_, response = ts.doRequest(t, "GET", "/api/v1/services?type=http,tcp", nil, authHeader(token)...)
	for _, service := range decodeData[[]models.Service](t, response.Data) {
		if service.RecentChecks != nil || service.ActiveIncident != nil {
			t.Fatalf("ordinary list must not fetch check details: %+v", service)
		}
	}
}

func TestUptimeListCheckDetailsFailureIsNotAnEmptyHistory(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-list-error-1")
	seedMonitors(t, "monitor")
	if _, err := database.DB.Exec(`DROP TABLE incidents`); err != nil {
		t.Fatal(err)
	}
	status, response := ts.doRequest(t, "GET", "/api/v1/services?type=http,tcp&include=checks", nil, authHeader(token)...)
	if status.StatusCode != 500 || response.Success {
		t.Fatalf("missing incident data must be a visible failure, got %d: %+v", status.StatusCode, response)
	}
}

// The monitor detail lists that monitor's outage episodes only — the
// cross-target timeline already exists on the overview.
func TestUptimeMonitorIncidentsAreScopedToTheMonitor(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-incidents-1")
	now := time.Now()
	seedMonitors(t, "mon-a", "mon-b")
	for _, seed := range []struct {
		service  string
		started  time.Time
		resolved any
		message  string
	}{
		{"mon-a", now.Add(-5 * time.Hour), now.Add(-4 * time.Hour), "503 from origin"},
		{"mon-a", now.Add(-30 * time.Minute), nil, "connection refused"},
		{"mon-b", now.Add(-1 * time.Hour), nil, "other monitor"},
	} {
		if _, err := database.DB.Exec(
			`INSERT INTO incidents (service_id, type, message, started_at, resolved_at) VALUES (?, 'down', ?, ?, ?)`,
			seed.service, seed.message, seed.started, seed.resolved,
		); err != nil {
			t.Fatalf("seed incident: %v", err)
		}
	}

	_, result := ts.doRequest(t, "GET", "/api/v1/services/mon-a/incidents?days=90", nil, authHeader(token)...)
	if !result.Success {
		t.Fatalf("incidents request failed: %+v", result.Error)
	}
	episodes := decodeData[[]models.TimelineIncident](t, result.Data)
	if len(episodes) != 2 {
		t.Fatalf("want mon-a's 2 episodes only, got %d: %+v", len(episodes), episodes)
	}
	open, resolved := episodes[0], episodes[1]
	if !open.Active || open.Message != "connection refused" || open.EndedAt != nil {
		t.Errorf("newest episode should be the open one: %+v", open)
	}
	if resolved.Active || resolved.DurationSec != 3600 || resolved.Message != "503 from origin" {
		t.Errorf("resolved episode wrong: %+v", resolved)
	}
}

// Buckets average successful checks only and keep every check's count.
func TestUptimeMonitorHistoryRanges(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-history-1")
	now := time.Now()
	seedMonitors(t, "mon-h")
	metricRepo := database.NewMetricRepository()
	for _, m := range []models.Metric{
		{ServiceID: "mon-h", Status: models.CheckStatusSuccess, ResponseTime: 100, CheckedAt: now.Add(-3 * time.Minute)},
		{ServiceID: "mon-h", Status: models.CheckStatusFailure, ResponseTime: 5000, CheckedAt: now.Add(-2 * time.Minute)},
		{ServiceID: "mon-h", Status: models.CheckStatusSuccess, ResponseTime: 300, CheckedAt: now.Add(-1 * time.Minute)},
		{ServiceID: "mon-h", Status: models.CheckStatusSuccess, ResponseTime: 999, CheckedAt: now.Add(-3 * time.Hour)},
	} {
		m := m
		if err := metricRepo.Create(&m); err != nil {
			t.Fatalf("seed metric: %v", err)
		}
	}

	_, result := ts.doRequest(t, "GET", "/api/v1/services/mon-h/metrics/history?range=24h", nil, authHeader(token)...)
	if !result.Success {
		t.Fatalf("history 24h failed: %+v", result.Error)
	}
	day := decodeData[[]models.ServiceHistoryPoint](t, result.Data)
	total, success := 0, 0.0
	for _, p := range day {
		total += p.Total
		success += p.UptimePct * float64(p.Total) / 100
	}
	if total != 4 || success != 3 {
		t.Fatalf("24h buckets should hold all 4 checks, 3 successful: total=%d success=%v %+v", total, success, day)
	}
	for _, p := range day {
		if p.LatencyMs >= 5000 {
			t.Errorf("a failed check's timeout leaked into a bucket average: %+v", p)
		}
	}
}

// The response card's p95 is nearest-rank over the window's raw successful checks: failures
// (their timeout) and maintenance checks stay out, and fewer than 20 successes give no p95.
func TestUptimeMonitorResponseHistoryP95(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-p95-1")
	now := time.Now()
	seedMonitors(t, "mon-p", "mon-few", "mon-zero")
	metricRepo := database.NewMetricRepository()
	seed := func(m models.Metric) {
		if err := metricRepo.Create(&m); err != nil {
			t.Fatalf("seed metric: %v", err)
		}
	}
	// 1..40 ms: nearest-rank p95 of 40 values is the 38th, 38 ms.
	for i := 1; i <= 40; i++ {
		seed(models.Metric{ServiceID: "mon-p", Status: models.CheckStatusSuccess, ResponseTime: i, CheckedAt: now.Add(-time.Duration(i) * 10 * time.Second)})
	}
	seed(models.Metric{ServiceID: "mon-p", Status: models.CheckStatusFailure, ResponseTime: 5000, CheckedAt: now.Add(-30 * time.Second)})
	for i := 0; i < 5; i++ {
		seed(models.Metric{ServiceID: "mon-few", Status: models.CheckStatusSuccess, ResponseTime: 100, CheckedAt: now.Add(-time.Duration(i+1) * time.Minute)})
	}
	for i := 1; i <= 20; i++ {
		seed(models.Metric{ServiceID: "mon-zero", Status: models.CheckStatusSuccess, CheckedAt: now.Add(-time.Duration(i) * time.Second)})
	}

	_, result := ts.doRequest(t, "GET", "/api/v1/services/mon-p/metrics/response-history?range=1h", nil, authHeader(token)...)
	if !result.Success {
		t.Fatalf("response-history failed: %+v", result.Error)
	}
	hist := decodeData[models.ResponseHistory](t, result.Data)
	if hist.P95Ms == nil {
		t.Fatal("window p95 is missing")
	}
	if *hist.P95Ms != 38 {
		t.Fatalf("window p95 = %d, want 38 (the 5000 ms failure must not count)", *hist.P95Ms)
	}
	if len(hist.Points) == 0 {
		t.Fatal("response-history should carry the buckets too")
	}

	_, result = ts.doRequest(t, "GET", "/api/v1/services/mon-few/metrics/response-history?range=1h", nil, authHeader(token)...)
	if few := decodeData[models.ResponseHistory](t, result.Data); few.P95Ms != nil {
		t.Fatalf("5 checks should give no p95, got %d", *few.P95Ms)
	}
	_, result = ts.doRequest(t, "GET", "/api/v1/services/mon-zero/metrics/response-history?range=1h", nil, authHeader(token)...)
	if zero := decodeData[map[string]any](t, result.Data); zero["p95Ms"] != float64(0) {
		t.Fatalf("window p95 = %v, want a numeric 0", zero["p95Ms"])
	}
}

// Certificate expiry is recorded by the checker and returned with the monitor.
func TestUptimeMonitorReturnsCertificateExpiry(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-cert-1")
	seedMonitors(t, "mon-tls")
	expires := time.Date(2027, 1, 15, 12, 0, 0, 0, time.UTC)
	if err := database.NewServiceRepository().SetCertExpiry("mon-tls", expires); err != nil {
		t.Fatalf("SetCertExpiry: %v", err)
	}

	_, result := ts.doRequest(t, "GET", "/api/v1/services/mon-tls", nil, authHeader(token)...)
	if !result.Success {
		t.Fatalf("get monitor failed: %+v", result.Error)
	}
	monitor := decodeData[map[string]any](t, result.Data)
	got, _ := time.Parse(time.RFC3339, monitor["certExpiresAt"].(string))
	if !got.Equal(expires) {
		t.Errorf("certExpiresAt = %v, want %v", monitor["certExpiresAt"], expires)
	}
}

// Failed checks that never became an outage are listed on their own; the ones
// inside an outage, or the consecutive failures that opened it, are not.
func TestUptimeMonitorFailuresExcludeOutageChecks(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-failures-1")
	now := time.Now()
	seedMonitors(t, "mon-f") // interval 60s; the default threshold is 3 consecutive failures
	if _, err := database.DB.Exec(
		`INSERT INTO incidents (service_id, type, message, started_at, resolved_at) VALUES ('mon-f', 'down', 'refused', ?, ?)`,
		now.Add(-60*time.Minute), now.Add(-30*time.Minute),
	); err != nil {
		t.Fatalf("seed incident: %v", err)
	}
	metricRepo := database.NewMetricRepository()
	for _, at := range []time.Duration{200 * time.Minute, 62 * time.Minute, 61 * time.Minute, 45 * time.Minute, 10 * time.Minute} {
		if err := metricRepo.Create(&models.Metric{ServiceID: "mon-f", Status: models.CheckStatusFailure, ResponseTime: 5000, ErrorMessage: "x", CheckedAt: now.Add(-at)}); err != nil {
			t.Fatalf("seed metric: %v", err)
		}
	}
	if err := metricRepo.Create(&models.Metric{ServiceID: "mon-f", Status: models.CheckStatusSuccess, ResponseTime: 100, CheckedAt: now.Add(-5 * time.Minute)}); err != nil {
		t.Fatalf("seed metric: %v", err)
	}

	_, result := ts.doRequest(t, "GET", "/api/v1/services/mon-f/failures?days=90", nil, authHeader(token)...)
	if !result.Success {
		t.Fatalf("failures request failed: %+v", result.Error)
	}
	failures := decodeData[[]models.Metric](t, result.Data)
	var ago []int
	for _, f := range failures {
		ago = append(ago, int(now.Sub(f.CheckedAt).Round(time.Minute).Minutes()))
	}
	if fmt.Sprint(ago) != "[10 200]" {
		t.Fatalf("want the two isolated failures newest first (10, 200 min ago), got %v", ago)
	}
}

// The container runs in UTC, so a check at 00:30 KST is still the day before there. The bar, the list's
// headline and the browser in Korea all call it the new day.
func TestUptimeHistoryDaysAreKST(t *testing.T) {
	local := time.Local
	time.Local = time.UTC
	t.Cleanup(func() { time.Local = local })
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-history-kst-1")
	seedMonitors(t, "web")
	repo := database.NewMetricRepository()
	y, m, d := time.Now().In(models.KST).AddDate(0, 0, -1).Date()
	midnight := time.Date(y, m, d, 0, 0, 0, 0, models.KST)
	for at, status := range map[time.Duration]models.CheckStatus{
		-time.Minute: models.CheckStatusSuccess, 10 * time.Minute: models.CheckStatusSuccess, 30 * time.Minute: models.CheckStatusFailure,
	} {
		if err := repo.Create(&models.Metric{ServiceID: "web", Status: status, CheckedAt: midnight.Add(at).In(time.Local)}); err != nil {
			t.Fatal(err)
		}
	}
	_, response := ts.doRequest(t, "GET", "/api/v1/services/web/uptime?days=90", nil, authHeader(token)...)
	history := decodeData[struct {
		Percentage float64 `json:"percentage"`
		Days       []struct {
			Date   string  `json:"date"`
			Uptime float64 `json:"uptime"`
		} `json:"days"`
	}](t, response.Data)
	want := fmt.Sprintf("[{%s 50} {%s 100}]", midnight.Format("2006-01-02"), midnight.AddDate(0, 0, -1).Format("2006-01-02"))
	if got := fmt.Sprint(history.Days); got != want {
		t.Fatalf("days = %s, want %s", got, want)
	}
	_, list := ts.doRequest(t, "GET", "/api/v1/services?type=http", nil, authHeader(token)...)
	monitors := decodeData[[]struct {
		Uptime90d *float64 `json:"uptime90d"`
	}](t, list.Data)
	if len(monitors) != 1 || monitors[0].Uptime90d == nil || *monitors[0].Uptime90d != history.Percentage {
		t.Fatalf("list uptime90d = %+v, want the history percentage %v", monitors, history.Percentage)
	}
}

// The 90-day bar read DATE(checked_at), which is NULL for the stored time text, so it never had a day.
func TestUptimeHistoryGroupsChecksByDay(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-history-days-1")
	seedMonitors(t, "web")
	repo := database.NewMetricRepository()
	now := time.Now()
	for _, check := range []struct {
		at     time.Time
		status models.CheckStatus
	}{
		{now, models.CheckStatusSuccess},
		{now, models.CheckStatusFailure},
		{now.AddDate(0, 0, -3), models.CheckStatusSuccess},
		{now.AddDate(0, 0, -120), models.CheckStatusFailure},
	} {
		if err := repo.Create(&models.Metric{ServiceID: "web", Status: check.status, CheckedAt: check.at}); err != nil {
			t.Fatal(err)
		}
	}
	_, response := ts.doRequest(t, "GET", "/api/v1/services/web/uptime?days=90", nil, authHeader(token)...)
	if !response.Success {
		t.Fatalf("uptime: %+v", response.Error)
	}
	history := decodeData[struct {
		Percentage float64 `json:"percentage"`
		Days       []struct {
			Date   string  `json:"date"`
			Uptime float64 `json:"uptime"`
		} `json:"days"`
	}](t, response.Data)
	if len(history.Days) != 2 {
		t.Fatalf("want today and 3 days ago, got %+v", history.Days)
	}
	if history.Days[0].Date != now.In(models.KST).Format("2006-01-02") || history.Days[0].Uptime != 50 {
		t.Fatalf("today should be first at 50%%: %+v", history.Days[0])
	}
	if history.Days[1].Date != now.In(models.KST).AddDate(0, 0, -3).Format("2006-01-02") || history.Days[1].Uptime != 100 {
		t.Fatalf("3 days ago should be 100%%: %+v", history.Days[1])
	}
	// The list's headline uptime is the same 90-day figure as the history bar; 24h stays beside it.
	_, list := ts.doRequest(t, "GET", "/api/v1/services?type=http", nil, authHeader(token)...)
	monitors := decodeData[[]struct {
		ID        string   `json:"id"`
		Uptime    *float64 `json:"uptime"`
		Uptime90d *float64 `json:"uptime90d"`
	}](t, list.Data)
	if len(monitors) != 1 || monitors[0].Uptime90d == nil || *monitors[0].Uptime90d != history.Percentage {
		t.Fatalf("list uptime90d=%+v, want the history percentage %v", monitors, history.Percentage)
	}
	if monitors[0].Uptime == nil || *monitors[0].Uptime != 50 {
		t.Fatalf("list 24h uptime=%v, want 50", monitors[0].Uptime)
	}
}

// The batch history gives every asked monitor its own buckets in one response, the same
// buckets as the single-monitor history, and an empty list for a monitor without checks.
func TestUptimeMonitorHistoryBatch(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "uptime-batch-1")
	now := time.Now()
	seedMonitors(t, "mon-a", "mon-b")
	metricRepo := database.NewMetricRepository()
	for _, m := range []models.Metric{
		{ServiceID: "mon-a", Status: models.CheckStatusSuccess, ResponseTime: 100, CheckedAt: now.Add(-3 * time.Minute)},
		{ServiceID: "mon-a", Status: models.CheckStatusSuccess, ResponseTime: 300, CheckedAt: now.Add(-50 * time.Minute)},
	} {
		m := m
		if err := metricRepo.Create(&m); err != nil {
			t.Fatalf("seed metric: %v", err)
		}
	}
	_, result := ts.doRequest(t, "GET", "/api/v1/metrics/history?range=1h&ids=mon-a,mon-b", nil, authHeader(token)...)
	if !result.Success {
		t.Fatalf("batch history failed: %+v", result.Error)
	}
	got := decodeData[map[string][]models.ServiceHistoryPoint](t, result.Data)
	_, single := ts.doRequest(t, "GET", "/api/v1/services/mon-a/metrics/history?range=1h", nil, authHeader(token)...)
	want := decodeData[[]models.ServiceHistoryPoint](t, single.Data)
	if len(got["mon-a"]) != 2 || len(got["mon-a"]) != len(want) {
		t.Fatalf("mon-a should have the single history's 2 buckets: got %+v want %+v", got["mon-a"], want)
	}
	if b, ok := got["mon-b"]; !ok || len(b) != 0 {
		t.Fatalf("mon-b without checks should be an empty list: %+v", got)
	}
}
