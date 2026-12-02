package handlers_test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/api/handlers"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

type statusPageBody struct {
	ID        int64                    `json:"id"`
	Slug      string                   `json:"slug"`
	Name      string                   `json:"name"`
	Theme     string                   `json:"theme"`
	Timezone  string                   `json:"timezone"`
	Published bool                     `json:"published"`
	HasLogo   bool                     `json:"hasLogo"`
	Entries   []models.StatusPageEntry `json:"entries"`

	ShowUptime       bool `json:"showUptime"`
	ShowIncidents    bool `json:"showIncidents"`
	ShowMaintenance  bool `json:"showMaintenance"`
	ShowResponseTime bool `json:"showResponseTime"`
}

func createStatusPage(t *testing.T, ts *testServer, token string) statusPageBody {
	t.Helper()
	resp, body := ts.doRequest(t, "POST", "/api/v1/status-pages", map[string]string{"name": "Acme", "timezone": "Asia/Seoul"}, authHeader(token)...)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create: %d %+v", resp.StatusCode, body.Error)
	}
	return decodeData[statusPageBody](t, body.Data)
}

func saveStatusPage(t *testing.T, ts *testServer, token string, page statusPageBody) (int, apiResponse) {
	t.Helper()
	resp, body := ts.doRequest(t, "PUT", "/api/v1/status-pages/"+jsonID(page.ID), page, authHeader(token)...)
	return resp.StatusCode, body
}

func jsonID(id int64) string { b, _ := json.Marshal(id); return string(b) }

func rawGet(t *testing.T, ts *testServer, path string) (*http.Response, string) {
	t.Helper()
	resp, err := ts.App.Test(httptest.NewRequest("GET", path, nil), -1)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	return resp, string(b)
}

func TestStatusPageCreateAndValidate(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "status-page-validate-1")
	seedMonitors(t, "web")
	if _, err := database.DB.Exec(`INSERT INTO services (id, name, type) VALUES ('applog', 'applog', 'log')`); err != nil {
		t.Fatal(err)
	}

	first := createStatusPage(t, ts, token)
	if first.Slug != "status" || first.Published || first.Theme != "visitor" || first.Timezone != "Asia/Seoul" || !first.ShowUptime || first.ShowResponseTime {
		t.Fatalf("defaults: %+v", first)
	}
	if second := createStatusPage(t, ts, token); second.Slug != "status-2" {
		t.Fatalf("second page should get a free slug, got %q", second.Slug)
	}

	for name, mutate := range map[string]func(p *statusPageBody){
		"bad slug":    func(p *statusPageBody) { p.Slug = "Acme!" },
		"taken slug":  func(p *statusPageBody) { p.Slug = "status-2" },
		"bad theme":   func(p *statusPageBody) { p.Theme = "neon" },
		"bad zone":    func(p *statusPageBody) { p.Timezone = "Mars/Base" },
		"log service": func(p *statusPageBody) { p.Entries = []models.StatusPageEntry{{ServiceID: "applog", Name: "Logs"}} },
		"unknown":     func(p *statusPageBody) { p.Entries = []models.StatusPageEntry{{ServiceID: "nope", Name: "X"}} },
		"duplicate": func(p *statusPageBody) {
			p.Entries = []models.StatusPageEntry{{ServiceID: "web", Name: "A"}, {ServiceID: "web", Name: "B"}}
		},
		"blank row name": func(p *statusPageBody) { p.Entries = []models.StatusPageEntry{{Name: "  "}} },
	} {
		page := first
		mutate(&page)
		if code, _ := saveStatusPage(t, ts, token, page); code != http.StatusBadRequest {
			t.Errorf("%s: want 400, got %d", name, code)
		}
	}

	page := first
	page.Slug = "acme"
	page.Entries = []models.StatusPageEntry{{Name: "웹"}, {ServiceID: "web", Name: "결제 API"}}
	code, body := saveStatusPage(t, ts, token, page)
	if code != http.StatusOK {
		t.Fatalf("save: %d %+v", code, body.Error)
	}
	saved := decodeData[statusPageBody](t, body.Data)
	if saved.Slug != "acme" || len(saved.Entries) != 2 || saved.Entries[1].BadgeSlug != "결제-api" || saved.Entries[0].BadgeSlug != "" {
		t.Fatalf("saved: %+v", saved)
	}

	// Deleting the monitor drops its row and keeps the section title.
	if _, err := database.DB.Exec(`DELETE FROM services WHERE id = 'web'`); err != nil {
		t.Fatal(err)
	}
	_, body = ts.doRequest(t, "GET", "/api/v1/status-pages/"+jsonID(first.ID), nil, authHeader(token)...)
	if got := decodeData[statusPageBody](t, body.Data); len(got.Entries) != 1 || got.Entries[0].Name != "웹" {
		t.Fatalf("after monitor delete: %+v", got.Entries)
	}
}

func TestStatusPagePublicPayloadShowsOnlyDisplayData(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "status-page-public-1")
	seedMonitors(t, "internal-api", "internal-web", "hidden-monitor")
	metrics := database.NewMetricRepository()
	now := time.Now()
	for _, m := range []models.Metric{
		{ServiceID: "internal-api", Status: models.CheckStatusFailure, StatusCode: 503, ErrorMessage: "dial tcp 10.0.0.7:443: connection refused", CheckedAt: now},
		{ServiceID: "internal-api", Status: models.CheckStatusSuccess, StatusCode: 200, ResponseTime: 80, CheckedAt: now.AddDate(0, 0, -2)},
		{ServiceID: "internal-web", Status: models.CheckStatusSuccess, StatusCode: 200, ResponseTime: 40, CheckedAt: now},
	} {
		if err := metrics.Create(&m); err != nil {
			t.Fatal(err)
		}
	}
	incidents := database.NewIncidentRepository()
	resolved := now.AddDate(0, 0, -3).Add(20 * time.Minute)
	for _, in := range []models.Incident{
		{ServiceID: "internal-api", Type: models.IncidentTypeDown, Message: "secret-error-text", StartedAt: now.Add(-14 * time.Minute)},
		{ServiceID: "internal-web", Type: models.IncidentTypeDown, Message: "old outage", StartedAt: now.AddDate(0, 0, -3), ResolvedAt: &resolved},
	} {
		if err := incidents.Create(&in); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := database.DB.Exec(`UPDATE incidents SET resolved_at = ? WHERE service_id = 'internal-web'`, resolved); err != nil {
		t.Fatal(err)
	}

	page := createStatusPage(t, ts, token)
	page.Slug = "acme"
	page.Entries = []models.StatusPageEntry{{Name: "API"}, {ServiceID: "internal-api", Name: "결제 API"}, {ServiceID: "internal-web", Name: "웹사이트"}}
	if code, body := saveStatusPage(t, ts, token, page); code != http.StatusOK {
		t.Fatalf("save: %d %+v", code, body.Error)
	}

	// Unpublished: the API, the HTML shell and badges are all 404.
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/public/status/acme", nil); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("unpublished page: %d", resp.StatusCode)
	}
	if resp, _ := rawGet(t, ts, "/status/acme/badge/"+url.PathEscape("결제-api")+"/status.svg"); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("unpublished badge: %d", resp.StatusCode)
	}
	// The editor's preview works before publishing.
	if _, body := ts.doRequest(t, "GET", "/api/v1/status-pages/"+jsonID(page.ID)+"/preview", nil, authHeader(token)...); !body.Success {
		t.Fatalf("preview: %+v", body.Error)
	}

	page.Published = true
	page.ShowIncidents = true
	if code, body := saveStatusPage(t, ts, token, page); code != http.StatusOK {
		t.Fatalf("publish: %d %+v", code, body.Error)
	}
	resp, body := ts.doRequest(t, "GET", "/api/v1/public/status/acme", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("public: %d %+v", resp.StatusCode, body.Error)
	}
	assertNoPublicLeak(t, body.Data, []string{"id", "serviceId", "url", "host", "statusCode", "errorMessage", "message"},
		[]string{"internal-api", "internal-web", "hidden-monitor", "example.com", "10.0.0.7", "connection refused", "secret-error-text", "old outage", "503"})
	var payload struct {
		Name  string `json:"name"`
		Items []struct {
			Section string `json:"section"`
			Monitor *struct {
				Name      string     `json:"name"`
				Status    string     `json:"status"`
				Uptime    *float64   `json:"uptime"`
				Days      []struct{} `json:"days"`
				DownSince *time.Time `json:"downSince"`
			} `json:"monitor"`
		} `json:"items"`
		Incidents []struct {
			Monitor string     `json:"monitor"`
			EndedAt *time.Time `json:"endedAt"`
		} `json:"incidents"`
	}
	if err := json.Unmarshal(body.Data, &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Name != "Acme" || len(payload.Items) != 3 || payload.Items[0].Section != "API" {
		t.Fatalf("items: %s", body.Data)
	}
	api, web := payload.Items[1].Monitor, payload.Items[2].Monitor
	if api.Name != "결제 API" || api.Status != "down" || api.DownSince == nil || len(api.Days) != 2 || api.Uptime == nil || *api.Uptime != 50 {
		t.Fatalf("down monitor: %s", body.Data)
	}
	if web.Status != "up" || *web.Uptime != 100 {
		t.Fatalf("up monitor: %s", body.Data)
	}
	if len(payload.Incidents) != 2 || payload.Incidents[0].Monitor != "결제 API" || payload.Incidents[0].EndedAt != nil || payload.Incidents[1].EndedAt == nil {
		t.Fatalf("incidents newest first, ongoing open: %s", body.Data)
	}

	// Without the history option only the ongoing outage stays.
	page.ShowIncidents = false
	saveStatusPage(t, ts, token, page)
	_, body = ts.doRequest(t, "GET", "/api/v1/public/status/acme", nil)
	_ = json.Unmarshal(body.Data, &payload)
	if len(payload.Incidents) != 1 || payload.Incidents[0].EndedAt != nil {
		t.Fatalf("history off: %s", body.Data)
	}

	// The HTML shell answers 200 for a published page and 404 for an unknown one.
	if resp, _ := rawGet(t, ts, "/status/nope"); resp.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown page shell: %d", resp.StatusCode)
	}
}

func TestStatusPageBadges(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "status-page-badge-1")
	seedMonitors(t, "pay", "site")
	metrics := database.NewMetricRepository()
	now := time.Now()
	for i := 0; i < 4; i++ {
		status := models.CheckStatusSuccess
		if i == 3 {
			status = models.CheckStatusFailure
		}
		if err := metrics.Create(&models.Metric{ServiceID: "pay", Status: status, CheckedAt: now.Add(-time.Duration(i) * time.Minute)}); err != nil {
			t.Fatal(err)
		}
	}
	page := createStatusPage(t, ts, token)
	page.Slug = "acme"
	page.Published = true
	page.Entries = []models.StatusPageEntry{{ServiceID: "pay", Name: "결제 API"}, {ServiceID: "site", Name: "Web <site>"}}
	if code, body := saveStatusPage(t, ts, token, page); code != http.StatusOK {
		t.Fatalf("save: %d %+v", code, body.Error)
	}

	base := "/status/acme/badge/" + url.PathEscape("결제-api")
	resp, svg := rawGet(t, ts, base+"/status.svg")
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Cache-Control") != "max-age=60" || !strings.HasPrefix(resp.Header.Get("Content-Type"), "image/svg+xml") {
		t.Fatalf("status badge: %d %v", resp.StatusCode, resp.Header)
	}
	if !strings.Contains(svg, ">상태<") || !strings.Contains(svg, ">정상<") || !strings.Contains(svg, "#1f8f5a") || !strings.Contains(svg, "<circle") {
		t.Fatalf("korean status badge: %s", svg)
	}
	if _, svg = rawGet(t, ts, base+"/status.svg?lang=en&label="+url.QueryEscape("pay <api>")); !strings.Contains(svg, ">up<") || !strings.Contains(svg, "pay &lt;api&gt;") {
		t.Fatalf("english badge with escaped label: %s", svg)
	}
	if _, svg = rawGet(t, ts, base+"/uptime.svg"); !strings.Contains(svg, ">75%<") || !strings.Contains(svg, "업타임 24시간") || !strings.Contains(svg, "#a06e14") {
		t.Fatalf("uptime badge: %s", svg)
	}
	if _, svg = rawGet(t, ts, "/status/acme/badge/web-site/uptime.svg?lang=en"); !strings.Contains(svg, ">no data<") {
		t.Fatalf("no data badge: %s", svg)
	}
	if _, svg = rawGet(t, ts, "/status/acme/badge/web-site/status.svg"); !strings.Contains(svg, ">대기<") || !strings.Contains(svg, "stroke-dasharray") {
		t.Fatalf("pending badge: %s", svg)
	}
	for _, path := range []string{"/status/acme/badge/nope/status.svg", base + "/ping.svg", "/status/other/badge/web-site/status.svg"} {
		if resp, _ := rawGet(t, ts, path); resp.StatusCode != http.StatusNotFound {
			t.Errorf("%s: want 404, got %d", path, resp.StatusCode)
		}
	}
}

func TestStatusPageLogo(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "status-page-logo-1")
	page := createStatusPage(t, ts, token)
	page.Slug = "acme"
	page.Published = true
	body := map[string]any{"slug": "acme", "name": "Acme", "theme": "light", "timezone": "UTC", "published": true, "entries": []any{}, "logo": "data:text/html;base64,PGgxPg=="}
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/status-pages/"+jsonID(page.ID), body, authHeader(token)...); resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("html logo: want 400, got %d", resp.StatusCode)
	}
	body["logo"] = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4="
	if _, res := ts.doRequest(t, "PUT", "/api/v1/status-pages/"+jsonID(page.ID), body, authHeader(token)...); !decodeData[statusPageBody](t, res.Data).HasLogo {
		t.Fatalf("logo not stored: %+v", res.Error)
	}
	resp, svg := rawGet(t, ts, "/api/v1/public/status/acme/logo")
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "image/svg+xml" || !strings.Contains(resp.Header.Get("Content-Security-Policy"), "sandbox") || !strings.Contains(svg, "<svg") {
		t.Fatalf("logo: %d %v %s", resp.StatusCode, resp.Header, svg)
	}
	// Omitting logo keeps it; "" clears it.
	delete(body, "logo")
	if _, res := ts.doRequest(t, "PUT", "/api/v1/status-pages/"+jsonID(page.ID), body, authHeader(token)...); !decodeData[statusPageBody](t, res.Data).HasLogo {
		t.Fatal("omitted logo should be kept")
	}
	body["logo"] = ""
	if _, res := ts.doRequest(t, "PUT", "/api/v1/status-pages/"+jsonID(page.ID), body, authHeader(token)...); decodeData[statusPageBody](t, res.Data).HasLogo {
		t.Fatal("empty logo should clear it")
	}
}

func TestStatusPagesRequireLogin(t *testing.T) {
	ts := setupTestServer(t)
	ts.setupAdmin(t, "admin", "status-page-auth-1")
	for _, path := range []string{"/api/v1/status-pages", "/api/v1/status-pages/1", "/api/v1/status-pages/1/preview"} {
		if resp, _ := ts.doRequest(t, "GET", path, nil); resp.StatusCode != http.StatusUnauthorized {
			t.Errorf("%s: want 401, got %d", path, resp.StatusCode)
		}
	}
}

// pinClockToSeoulNoon pins the handlers' clock to noon of real's day in Seoul, so checks a few minutes
// apart share a day and the 03:00 weekly window is never running, whenever the test runs. The time stays in
// time.Local because metrics are stored and read back as host-zone text; it stays within a day of real
// because the uptime query cuts its 90 days from the real clock.
func pinClockToSeoulNoon(t *testing.T, real time.Time) time.Time {
	t.Helper()
	seoul, err := time.LoadLocation("Asia/Seoul")
	if err != nil {
		t.Fatal(err)
	}
	d := real.In(seoul)
	noon := time.Date(d.Year(), d.Month(), d.Day(), 12, 0, 0, 0, seoul).In(time.Local)
	t.Cleanup(handlers.SetClock(func() time.Time { return noon }))
	return noon
}

// A monitor under maintenance reads 점검 중 (not 장애) on the page and its badge, the window's checks
// stay out of its uptime, its day is striped, and the window is listed with display names only.
func TestStatusPageMaintenance(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "status-page-maint-1")
	auth := authHeader(token)
	now := pinClockToSeoulNoon(t, time.Now())
	seedMonitors(t, "pay", "site")
	resp, created := ts.doRequest(t, "POST", "/api/v1/maintenance-windows", map[string]any{
		"name": "DB 엔진 업그레이드", "monitorIds": []string{"pay"}, "repeat": "once",
		"startsAt": now.Add(-10 * time.Minute), "endsAt": now.Add(time.Hour), "timezone": "Asia/Seoul",
		"suppressAlerts": true, "showOnStatusPage": true,
	}, auth...)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("create window: %d %+v", resp.StatusCode, created.Error)
	}
	var window struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(created.Data, &window)
	// A weekly window is listed once, at its next run, not once per week of the horizon.
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/maintenance-windows", map[string]any{
		"name": "주간 재시작", "monitorIds": []string{"site"}, "repeat": "weekly", "weekdays": []int{0, 1, 2, 3, 4, 5, 6},
		"startTime": "03:00", "endTime": "03:30", "timezone": "Asia/Seoul", "showOnStatusPage": true,
	}, auth...); resp.StatusCode != http.StatusCreated {
		t.Fatalf("create weekly window: %d", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/maintenance-windows", map[string]any{
		"name": "숨긴 점검", "monitorIds": []string{"pay"}, "repeat": "once",
		"startsAt": now.Add(24 * time.Hour), "endsAt": now.Add(25 * time.Hour), "timezone": "Asia/Seoul",
	}, auth...); resp.StatusCode != http.StatusCreated {
		t.Fatalf("create hidden window: %d", resp.StatusCode)
	}
	metrics := database.NewMetricRepository()
	for _, m := range []models.Metric{
		// Both of today's checks at the same instant: 20 minutes apart, they fell on different Seoul days
		// between 00:00 and 00:20, and today then had no counted check (uptime null).
		{ServiceID: "pay", Status: models.CheckStatusSuccess, CheckedAt: now},
		{ServiceID: "pay", Status: models.CheckStatusFailure, CheckedAt: now, MaintenanceID: window.ID},
		{ServiceID: "pay", Status: models.CheckStatusFailure, CheckedAt: now.AddDate(0, 0, -2), MaintenanceID: window.ID},
		{ServiceID: "site", Status: models.CheckStatusSuccess, CheckedAt: now},
	} {
		if err := metrics.Create(&m); err != nil {
			t.Fatal(err)
		}
	}
	page := createStatusPage(t, ts, token)
	page.Slug, page.Published, page.ShowMaintenance = "acme", true, true
	page.Entries = []models.StatusPageEntry{{ServiceID: "pay", Name: "결제 API"}, {ServiceID: "site", Name: "웹사이트"}}
	if code, body := saveStatusPage(t, ts, token, page); code != http.StatusOK {
		t.Fatalf("save: %d %+v", code, body.Error)
	}

	_, body := ts.doRequest(t, "GET", "/api/v1/public/status/acme", nil)
	var payload struct {
		Items []struct {
			Monitor struct {
				Status string   `json:"status"`
				Uptime *float64 `json:"uptime"`
				Days   []struct {
					Date        string   `json:"date"`
					Uptime      *float64 `json:"uptime"`
					Maintenance bool     `json:"maintenance"`
				} `json:"days"`
			} `json:"monitor"`
		} `json:"items"`
		Maintenances []models.PublicMaintenance `json:"maintenances"`
	}
	if err := json.Unmarshal(body.Data, &payload); err != nil {
		t.Fatal(err)
	}
	pay := payload.Items[0].Monitor
	if pay.Status != "maintenance" || pay.Uptime == nil || *pay.Uptime != 100 {
		t.Fatalf("monitor under maintenance: %s", body.Data)
	}
	// Days are cut in the page's zone (createStatusPage sets Asia/Seoul), not the test host's.
	seoul, _ := time.LoadLocation("Asia/Seoul")
	var today, twoDaysAgo bool
	for _, d := range pay.Days {
		if d.Date == now.In(seoul).Format("2006-01-02") {
			today = d.Maintenance && d.Uptime != nil && *d.Uptime == 100
		}
		if d.Date == now.AddDate(0, 0, -2).In(seoul).Format("2006-01-02") {
			twoDaysAgo = d.Maintenance && d.Uptime == nil
		}
	}
	if !today || !twoDaysAgo {
		t.Fatalf("maintenance days: %s", body.Data)
	}
	if len(payload.Maintenances) != 2 || payload.Maintenances[1].Name != "주간 재시작" || payload.Maintenances[1].Monitors[0] != "웹사이트" ||
		payload.Maintenances[0].Name != "DB 엔진 업그레이드" || !payload.Maintenances[0].Ongoing ||
		len(payload.Maintenances[0].Monitors) != 1 || payload.Maintenances[0].Monitors[0] != "결제 API" {
		t.Fatalf("maintenances: %s", body.Data)
	}
	assertNoPublicLeak(t, body.Data, []string{"id", "serviceId", "monitorIds"}, []string{window.ID, "pay"})
	if _, svg := rawGet(t, ts, "/status/acme/badge/"+url.PathEscape("결제-api")+"/status.svg"); !strings.Contains(svg, ">점검 중<") {
		t.Fatalf("badge under maintenance: %s", svg)
	}

	// With the option off the page lists no maintenance.
	page.ShowMaintenance = false
	saveStatusPage(t, ts, token, page)
	_, body = ts.doRequest(t, "GET", "/api/v1/public/status/acme", nil)
	_ = json.Unmarshal(body.Data, &payload)
	if len(payload.Maintenances) != 0 {
		t.Fatalf("maintenance listed with the option off: %s", body.Data)
	}
}

// assertNoPublicLeak walks a public JSON payload: no key may be in forbiddenKeys, and no value may contain
// forbiddenText. Timestamps and dates are skipped, so a digit string like "503" cannot match by chance
// inside generatedAt's nanoseconds (that made the old whole-body strings.Contains check flaky).
// Numbers must not equal a forbidden text (a leaked status code 503 is a number).
func assertNoPublicLeak(t *testing.T, data []byte, forbiddenKeys, forbiddenText []string) {
	t.Helper()
	var root any
	if err := json.Unmarshal(data, &root); err != nil {
		t.Fatal(err)
	}
	var walk func(path string, v any)
	walk = func(path string, v any) {
		switch v := v.(type) {
		case map[string]any:
			for k, child := range v {
				if slices.Contains(forbiddenKeys, k) {
					t.Errorf("public payload has key %s.%s: %s", path, k, data)
				}
				walk(path+"."+k, child)
			}
		case []any:
			for i, child := range v {
				walk(fmt.Sprintf("%s[%d]", path, i), child)
			}
		case string:
			if _, err := time.Parse(time.RFC3339Nano, v); err == nil {
				return
			}
			if _, err := time.Parse(time.DateOnly, v); err == nil {
				return
			}
			for _, text := range forbiddenText {
				if strings.Contains(v, text) {
					t.Errorf("public payload leaks %q at %s: %s", text, path, data)
				}
			}
		case float64:
			for _, text := range forbiddenText {
				if strconv.FormatFloat(v, 'f', -1, 64) == text {
					t.Errorf("public payload leaks %q at %s: %s", text, path, data)
				}
			}
		}
	}
	walk("$", root)
}
