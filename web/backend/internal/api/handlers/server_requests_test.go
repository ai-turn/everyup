package handlers_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// TestServerRequests reads the server's API requests tab end to end: every app and container of the
// server together, each row saying whose it is, and nothing of another server.
func TestServerRequests(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	serverA := mustCreateServer(t, ts, auth, "a")
	serverB := mustCreateServer(t, ts, auth, "b")
	app := func(name, server string) string {
		return mustCreateApp(t, ts, auth, map[string]interface{}{"name": name, "signals": []string{"traces"}, "serverId": server}).ID
	}
	orders, billing, other := app("orders", serverA.ID), app("billing", serverA.ID), app("other", serverB.ID)
	repo := database.NewApiRequestRepository()
	for _, r := range []struct {
		app    string
		status int
	}{{orders, 200}, {orders, 500}, {billing, 200}, {other, 500}} {
		if err := repo.Create(&models.ApiRequest{
			ServiceID: r.app, Method: "GET", Path: "/health", PathTemplate: "/health", StatusCode: r.status,
			DurationMs: 12, IsError: r.status >= 500, CreatedAt: time.Now().UTC().Add(-time.Minute),
		}); err != nil {
			t.Fatal(err)
		}
	}
	base := "/api/v1/servers/" + serverA.ID

	var list struct {
		Data  []models.ApiRequest `json:"data"`
		Total int                 `json:"total"`
	}
	getJSON(t, ts, base+"/requests?limit=2", &list, auth...)
	if list.Total != 3 || len(list.Data) != 2 {
		t.Errorf("requests = %d of %d, want 2 of 3", len(list.Data), list.Total)
	}
	var stats struct {
		Targets []models.ApiRequestTargetCount `json:"targets"`
	}
	getJSON(t, ts, base+"/request-stats?range=1h", &stats, auth...)
	counts := map[string][2]int{}
	for _, target := range stats.Targets {
		counts[target.ServiceID] = [2]int{target.Count, target.ErrorCount}
	}
	if len(counts) != 2 || counts[orders] != [2]int{2, 1} || counts[billing] != [2]int{1, 0} {
		t.Errorf("targets = %+v, want orders 2 (1 failed) and billing 1", counts)
	}
	var summary struct {
		Count2xx int `json:"count2xx"`
		Count5xx int `json:"count5xx"`
	}
	getJSON(t, ts, base+"/request-status-summary", &summary, auth...)
	if summary.Count2xx != 2 || summary.Count5xx != 1 {
		t.Errorf("status summary = %+v, want 2 and 1", summary)
	}
	// The same path of two apps is two endpoints.
	var endpoints struct {
		Endpoints []struct {
			ServiceID string `json:"serviceId"`
		} `json:"endpoints"`
		Total int `json:"total"`
	}
	getJSON(t, ts, base+"/request-endpoints", &endpoints, auth...)
	if endpoints.Total != 2 || len(endpoints.Endpoints) != 2 || endpoints.Endpoints[0].ServiceID == endpoints.Endpoints[1].ServiceID {
		t.Errorf("endpoints = %+v, want /health of each app", endpoints)
	}
	var failures struct {
		Groups []struct {
			ServiceID string `json:"serviceId"`
			Count     int    `json:"count"`
		} `json:"groups"`
	}
	getJSON(t, ts, base+"/request-errors", &failures, auth...)
	if len(failures.Groups) != 1 || failures.Groups[0].ServiceID != orders || failures.Groups[0].Count != 1 {
		t.Errorf("errors = %+v, want the one of orders", failures)
	}

	var overview struct {
		Stats struct {
			Targets []models.ApiRequestTargetCount `json:"targets"`
		} `json:"stats"`
		Errors    struct{ Groups []any } `json:"errors"`
		Endpoints struct{ Total int }    `json:"endpoints"`
	}
	getJSON(t, ts, base+"/request-overview?range=1h", &overview, auth...)
	if len(overview.Stats.Targets) != 2 || len(overview.Errors.Groups) != 1 || overview.Endpoints.Total != 2 {
		t.Errorf("overview = %+v, want 2 targets, 1 failure and 2 endpoints", overview)
	}

	for _, path := range []string{"requests", "request-overview", "request-stats", "request-status-summary", "request-endpoints", "request-errors"} {
		if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers/none/"+path, nil, auth...); resp.StatusCode != http.StatusNotFound {
			t.Errorf("%s of an unknown server: status %d, want 404", path, resp.StatusCode)
		}
	}
}
