package handlers_test

import (
	"encoding/json"
	"net/http"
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
		"suppressAlerts": true,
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

func TestMaintenancePastIsReadOnly(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "maintenance-past-1")
	auth := authHeader(token)
	now := time.Now()
	seedMonitors(t, "api")
	repo := database.NewMaintenanceRepository()
	start, end := now.Add(-3*time.Hour), now.Add(-2*time.Hour)
	past := &models.MaintenanceWindow{ID: "past", Name: "지난 점검", MonitorIDs: []string{"api"}, Repeat: "once", StartsAt: &start, EndsAt: &end,
		Timezone: "UTC", SuppressAlerts: true, CreatedAt: start, UpdatedAt: start}
	if err := repo.Create(past); err != nil {
		t.Fatal(err)
	}
	resp, _ := ts.doRequest(t, "PUT", "/api/v1/maintenance-windows/past", map[string]any{
		"name": "x", "monitorIds": []string{"api"}, "repeat": "once", "startsAt": now, "endsAt": now.Add(time.Hour), "timezone": "UTC",
	}, auth...)
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("past window edited: %d", resp.StatusCode)
	}
}

// The screen hides the controls from a read-only account; the server is what refuses.
func TestMaintenanceIsReadOnlyForViewers(t *testing.T) {
	ts := setupTestServer(t)
	admin := authHeader(ts.setupAdmin(t, "admin", "maintenance-viewer-1"))
	_, token := createUser(t, "viewer@example.com", models.RoleViewer, "viewerpass1")
	viewer := authHeader(token)
	seedMonitors(t, "api")
	body := map[string]any{"name": "x", "monitorIds": []string{"api"}, "repeat": "once",
		"startsAt": time.Now(), "endsAt": time.Now().Add(time.Hour), "timezone": "UTC"}
	_, created := ts.doRequest(t, "POST", "/api/v1/maintenance-windows", body, admin...)
	path := "/api/v1/maintenance-windows/" + decodeData[handlers.MaintenanceView](t, created.Data).ID
	for _, r := range [][2]string{{"POST", "/api/v1/maintenance-windows"}, {"PUT", path}, {"POST", path + "/end"}, {"DELETE", path}} {
		if resp, _ := ts.doRequest(t, r[0], r[1], body, viewer...); resp.StatusCode != http.StatusForbidden {
			t.Errorf("viewer %s = %d, want 403", r[0], resp.StatusCode)
		}
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/maintenance-windows", nil, viewer...); resp.StatusCode != http.StatusOK {
		t.Errorf("viewer list = %d", resp.StatusCode)
	}
}

// A server in maintenance says so with or without monitors: its alerts are off, so the screens must be
// able to tell why. A window that picked only some monitors is not the server's.
func TestServersCarryTheirActiveMaintenance(t *testing.T) {
	ts := setupTestServer(t)
	ts.setupAdmin(t, "admin", "maintenance-server-1")
	_, token := createUser(t, "viewer@example.com", models.RoleViewer, "viewerpass1")
	viewer := authHeader(token)
	now := time.Now()
	seedMonitors(t, "api")
	for _, id := range []string{"silent", "loud", "ended", "monitor-only"} {
		if err := database.NewServerRepository().Create(&models.Server{ID: id, Name: id}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := database.DB.Exec(`UPDATE services SET server_id = 'monitor-only' WHERE id = 'api'`); err != nil {
		t.Fatal(err)
	}
	add := func(id string, servers, monitors []string, end time.Time, suppress bool) {
		start := now.Add(-2 * time.Hour)
		if err := database.NewMaintenanceRepository().Create(&models.MaintenanceWindow{ID: id, Name: id, ServerIDs: servers, MonitorIDs: monitors,
			Repeat: "once", StartsAt: &start, EndsAt: &end, Timezone: "UTC", SuppressAlerts: suppress, CreatedAt: start, UpdatedAt: start}); err != nil {
			t.Fatal(err)
		}
	}
	add("w-silent", []string{"silent"}, nil, now.Add(time.Hour), true)
	add("w-loud", []string{"loud"}, nil, now.Add(time.Hour), false)
	add("w-ended", []string{"ended"}, nil, now.Add(-time.Hour), true)
	add("w-monitor", nil, []string{"api"}, now.Add(time.Hour), true)

	check := func(from string, s models.Server) {
		t.Helper()
		want := map[string]string{"silent": "w-silent", "loud": "w-loud"}[s.ID]
		if want == "" {
			if s.Maintenance != nil {
				t.Errorf("%s: %s shows maintenance %+v", from, s.ID, s.Maintenance)
			}
			return
		}
		if s.Maintenance == nil || s.Maintenance.ID != want || s.Maintenance.SuppressAlerts != (s.ID == "silent") || !s.Maintenance.EndsAt.After(now) {
			t.Errorf("%s: %s maintenance = %+v", from, s.ID, s.Maintenance)
		}
	}
	for _, path := range []string{"/api/v1/servers", "/api/v1/servers?include=docker"} {
		_, list := ts.doRequest(t, "GET", path, nil, viewer...)
		servers := decodeData[[]models.Server](t, list.Data)
		if len(servers) < 4 {
			t.Fatalf("%s: %d servers", path, len(servers))
		}
		for _, s := range servers {
			check(path, s)
		}
	}
	for _, id := range []string{"silent", "loud", "ended", "monitor-only"} {
		_, one := ts.doRequest(t, "GET", "/api/v1/servers/"+id, nil, viewer...)
		check("single", decodeData[models.Server](t, one.Data))
	}
}

// The windows below keep a zone whose name has no letters, which SQLite text times do not read back.
var kathmandu, _ = time.LoadLocation("Asia/Kathmandu")

// dailyWindow has run every day for three weeks and is running now (an hour in, an hour to go).
func dailyWindow(t *testing.T, id string, now time.Time) *models.MaintenanceWindow {
	t.Helper()
	created := now.AddDate(0, 0, -21)
	w := &models.MaintenanceWindow{ID: id, Name: "주간 재시작", MonitorIDs: []string{"api"}, Repeat: "weekly", Weekdays: []int{0, 1, 2, 3, 4, 5, 6},
		StartTime: now.In(kathmandu).Add(-time.Hour).Format("15:04"), EndTime: now.In(kathmandu).Add(time.Hour).Format("15:04"), Timezone: "Asia/Kathmandu",
		SuppressAlerts: true, CreatedAt: created, UpdatedAt: created}
	if err := database.NewMaintenanceRepository().Create(w); err != nil {
		t.Fatal(err)
	}
	return w
}

func weeklyBody(w *models.MaintenanceWindow, change map[string]any) map[string]any {
	body := map[string]any{"name": w.Name, "serverIds": w.ServerIDs, "monitorIds": w.MonitorIDs, "repeat": w.Repeat, "weekdays": w.Weekdays,
		"startTime": w.StartTime, "endTime": w.EndTime, "timezone": w.Timezone, "suppressAlerts": w.SuppressAlerts}
	for k, v := range change {
		body[k] = v
	}
	return body
}

// A weekly window that has run keeps its record when its schedule or targets change: the old row ends now
// under its own ID and the change starts now in a new row.
func TestWeeklyMaintenanceEditKeepsPastRuns(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "maintenance-edit-1"))
	seedMonitors(t, "api", "web")
	repo := database.NewMaintenanceRepository()
	now := time.Now()
	runsOf := func(id string) []database.MonitorMaintenance {
		_, res := ts.doRequest(t, "GET", "/api/v1/services/"+id+"/maintenance?days=90", nil, auth...)
		return decodeData[[]database.MonitorMaintenance](t, res.Data)
	}
	put := func(w *models.MaintenanceWindow, change map[string]any) handlers.MaintenanceView {
		t.Helper()
		resp, res := ts.doRequest(t, "PUT", "/api/v1/maintenance-windows/"+w.ID, weeklyBody(w, change), auth...)
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("PUT %v: %d %+v", change, resp.StatusCode, res.Error)
		}
		return decodeData[handlers.MaintenanceView](t, res.Data)
	}
	later := now.In(kathmandu).Add(3 * time.Hour)

	for name, change := range map[string]map[string]any{
		"time":     {"startTime": later.Format("15:04"), "endTime": later.Add(time.Hour).Format("15:04")},
		"weekdays": {"weekdays": []int{int(now.In(kathmandu).AddDate(0, 0, 3).Weekday())}},
		"targets":  {"monitorIds": []string{"web"}},
		"once":     {"repeat": "once", "startsAt": later, "endsAt": later.Add(time.Hour)},
	} {
		w := dailyWindow(t, "daily-"+name, now)
		if err := database.NewMetricRepository().Create(&models.Metric{ServiceID: "api", Status: models.CheckStatusFailure, CheckedAt: now.Add(-24 * time.Hour), MaintenanceID: w.ID}); err != nil {
			t.Fatal(err)
		}
		before := runsOf("api")
		v := put(w, change)
		if v.ID == w.ID {
			t.Fatalf("%s: the new schedule took the old row's ID", name)
		}
		after := runsOf("api")
		if name == "targets" && len(runsOf("web")) != 1 {
			t.Fatalf("targets: the new monitor got past runs: %+v", runsOf("web"))
		}
		var past []database.MonitorMaintenance
		failures := 0
		for _, r := range after {
			if r.WindowID == w.ID {
				past, failures = append(past, r), failures+r.Failures
			} else {
				t.Errorf("%s: the new schedule reaches into the past: %+v", name, r)
			}
		}
		if len(past) != len(before) || failures != 1 {
			t.Fatalf("%s: %d past runs with %d failures, want %d with 1", name, len(past), failures, len(before))
		}
		old, _ := repo.Get(w.ID)
		if old.EndsAt == nil || old.EndsAt.After(time.Now()) {
			t.Fatalf("%s: the old row did not end: %+v", name, old)
		}
		// Clean up for the next case.
		for _, id := range []string{w.ID, v.ID} {
			if err := repo.Delete(id); err != nil {
				t.Fatal(err)
			}
		}
	}

	// Name and alerts only: the same row.
	w := dailyWindow(t, "daily", now)
	if v := put(w, map[string]any{"name": "새 이름", "suppressAlerts": false}); v.ID != w.ID || v.Name != "새 이름" || v.State != "active" {
		t.Fatalf("a rename split the window: %+v", v)
	}
	// Never run yet: the same row, and the new schedule has no runs before now.
	created := now.AddDate(0, 0, -2)
	unused := &models.MaintenanceWindow{ID: "unused", Name: "x", MonitorIDs: []string{"web"}, Repeat: "weekly", Weekdays: []int{int(now.In(kathmandu).AddDate(0, 0, 2).Weekday())},
		StartTime: "03:00", EndTime: "04:00", Timezone: "Asia/Kathmandu", SuppressAlerts: true, CreatedAt: created, UpdatedAt: created}
	if err := repo.Create(unused); err != nil {
		t.Fatal(err)
	}
	if v := put(unused, map[string]any{"weekdays": []int{int(now.In(kathmandu).AddDate(0, 0, -1).Weekday())}}); v.ID != "unused" {
		t.Fatalf("a window that never ran was split: %+v", v)
	}
	if runs := runsOf("web"); len(runs) != 0 {
		t.Fatalf("the new weekday made up a run: %+v", runs)
	}
}

// 지금 끝내기 ends the run in progress, keeps it as history and lets the next week's run come.
func TestEndMaintenanceNow(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "maintenance-end-1"))
	seedMonitors(t, "api")
	repo := database.NewMaintenanceRepository()
	now := time.Now()
	start, end := now.Add(-time.Hour), now.Add(time.Hour)
	once := &models.MaintenanceWindow{ID: "once", Name: "DB 업그레이드", MonitorIDs: []string{"api"}, Repeat: "once", StartsAt: &start, EndsAt: &end,
		Timezone: "UTC", SuppressAlerts: true, CreatedAt: start, UpdatedAt: start}
	if err := repo.Create(once); err != nil {
		t.Fatal(err)
	}
	endNow := func(id string) (int, handlers.MaintenanceView) {
		resp, res := ts.doRequest(t, "POST", "/api/v1/maintenance-windows/"+id+"/end", nil, auth...)
		if resp.StatusCode != http.StatusOK {
			return resp.StatusCode, handlers.MaintenanceView{}
		}
		return resp.StatusCode, decodeData[handlers.MaintenanceView](t, res.Data)
	}
	if code, v := endNow("once"); code != http.StatusOK || v.ID != "once" || v.State != "past" || v.Occurrence.End.After(time.Now()) {
		t.Fatalf("end once: %d %+v", code, v)
	}
	if code, _ := endNow("once"); code != http.StatusConflict {
		t.Fatalf("ended twice: %d", code)
	}
	if code, _ := endNow("nope"); code != http.StatusNotFound {
		t.Fatalf("unknown window: %d", code)
	}

	dailyWindow(t, "daily", now)
	code, next := endNow("daily")
	if code != http.StatusOK || next.ID == "daily" || next.State != "upcoming" || !next.Occurrence.Start.After(end) {
		t.Fatalf("end weekly: %d %+v", code, next)
	}
	if m, err := repo.ActiveFor("api", "", time.Now()); err != nil || m != nil {
		t.Fatalf("still in maintenance: %+v %v", m, err)
	}
	_, list := ts.doRequest(t, "GET", "/api/v1/maintenance-windows", nil, auth...)
	states := map[string]handlers.MaintenanceView{}
	for _, v := range decodeData[[]handlers.MaintenanceView](t, list.Data) {
		states[v.ID] = v
	}
	// The past row shows its last run, cut at the moment it was ended.
	past := states["daily"]
	if len(states) != 3 || past.State != "past" || past.Occurrence == nil || past.Occurrence.End.After(time.Now()) || time.Since(past.Occurrence.End) > time.Minute {
		t.Fatalf("list: %+v", states)
	}
	// Renaming the new row must not bring the ended run back.
	resp, _ := ts.doRequest(t, "PUT", "/api/v1/maintenance-windows/"+next.ID, weeklyBody(&next.MaintenanceWindow, map[string]any{"name": "새 이름"}), auth...)
	if m, _ := repo.ActiveFor("api", "", time.Now()); resp.StatusCode != http.StatusOK || m != nil {
		t.Fatalf("rename after the end: %d, active %+v", resp.StatusCode, m)
	}
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/maintenance-windows/daily", weeklyBody(&past.MaintenanceWindow, nil), auth...); resp.StatusCode != http.StatusConflict {
		t.Fatalf("ended weekly window edited: %d", resp.StatusCode)
	}

	events, _, err := database.NewAuditRepository().List(database.AuditFilter{Since: now.Add(-time.Minute), Action: "maintenance.end", Limit: 10})
	if err != nil || len(events) != 2 || events[0].Target != "주간 재시작" {
		t.Fatalf("audit: %+v %v", events, err)
	}
}

// A monitor picked next to its own server is already covered by it; the list names the server only.
func TestMaintenanceListFoldsMonitorsIntoTheirServer(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "maintenance-fold-1"))
	seedMonitors(t, "api", "web")
	if err := database.NewServerRepository().Create(&models.Server{ID: "srv", Name: "db-01"}); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DB.Exec(`UPDATE services SET server_id = 'srv' WHERE id = 'api'`); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	_, res := ts.doRequest(t, "POST", "/api/v1/maintenance-windows", map[string]any{"name": "x", "serverIds": []string{"srv"}, "monitorIds": []string{"api", "web"},
		"repeat": "once", "startsAt": now, "endsAt": now.Add(time.Hour), "timezone": "UTC"}, auth...)
	v := decodeData[handlers.MaintenanceView](t, res.Data)
	if len(v.Targets) != 2 || v.Targets[0].ID != "srv" || v.Targets[1].ID != "web" || v.MonitorCount != 2 {
		t.Fatalf("targets: %+v", v.Targets)
	}
}
