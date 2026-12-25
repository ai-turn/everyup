package handlers_test

import (
	"encoding/json"
	"fmt"
	"net/url"
	"reflect"
	"strconv"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// One call answers the server list for every app and container, with the same
// counts the per-target status summaries give.
func TestRequestCountsCoverAppsContainersAndCollectors(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	create := func(path string, body map[string]interface{}) string {
		t.Helper()
		_, created := ts.doRequest(t, "POST", path, body, auth...)
		var target struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(created.Data, &target); err != nil || target.ID == "" {
			t.Fatalf("create %s: %s, %v", path, created.Data, err)
		}
		return target.ID
	}
	orders := create("/api/v1/observed-services", map[string]interface{}{"name": "orders-api", "signals": []string{"traces"}})
	create("/api/v1/observed-services", map[string]interface{}{"name": "quiet-api", "signals": []string{"traces"}})
	agent := create("/api/v1/agents", map[string]interface{}{"name": "docker"})
	if err := database.NewAgentRepository().UpsertServices(agent, time.Now(), []models.AgentService{
		{AgentID: agent, Key: "shop:web", Name: "web", CheckType: "http", Endpoint: "http://x"},
		{AgentID: agent, Key: "shop:idle", Name: "idle", CheckType: "http", Endpoint: "http://y"},
	}); err != nil {
		t.Fatal(err)
	}

	now := time.Now().UTC()
	from := now.Add(-10 * time.Minute)
	var rows []models.ApiRequest
	add := func(n, errors int, at time.Time, scope models.ApiRequest) {
		for i := 0; i < n; i++ {
			row := scope
			row.Method, row.Path, row.StatusCode, row.CreatedAt = "GET", "/x", 200, at
			row.RequestID = strconv.Itoa(len(rows))
			row.IsError = i < errors
			rows = append(rows, row)
		}
	}
	app, web := models.ApiRequest{ServiceID: orders}, models.ApiRequest{AgentID: agent, ServiceName: "web"}
	add(5, 2, now.Add(-time.Minute), app)
	add(3, 3, from.Add(-time.Second), app) // before the window
	add(2, 2, now.Add(time.Second), app)   // after the window
	add(4, 1, now.Add(-time.Minute), web)
	add(1, 1, from.Add(-time.Second), web)
	// A container the Collector no longer reports still counts in the total, as on the card.
	add(6, 6, now.Add(-time.Minute), models.ApiRequest{AgentID: agent, ServiceName: "gone"})
	if _, err := database.NewApiRequestRepository().CreateBatch(rows); err != nil {
		t.Fatal(err)
	}

	window := fmt.Sprintf("?from=%s&to=%s", url.QueryEscape(from.Format(time.RFC3339Nano)), url.QueryEscape(now.Format(time.RFC3339Nano)))
	read := func(window string) []models.ApiRequestCount {
		t.Helper()
		_, response := ts.doRequest(t, "GET", "/api/v1/observed-services/request-counts"+window, nil, auth...)
		var counts []models.ApiRequestCount
		if err := json.Unmarshal(response.Data, &counts); err != nil {
			t.Fatalf("%s: %v", response.Data, err)
		}
		return counts
	}
	// quiet-api and idle received nothing, so they are not listed.
	want := []models.ApiRequestCount{
		{ServiceID: orders, Count: 5, ErrorCount: 2},
		{AgentID: agent, Count: 10, ErrorCount: 7},
		{AgentID: agent, ServiceKey: "shop:web", Count: 4, ErrorCount: 1},
	}
	if got := read(window); !reflect.DeepEqual(got, want) {
		t.Fatalf("counts=%+v, want %+v", got, want)
	}
	// The same instants with an offset select the same rows (stored times are compared as text).
	kst := time.FixedZone("KST", 9*3600)
	shifted := fmt.Sprintf("?from=%s&to=%s", url.QueryEscape(from.Add(-5*time.Second).In(kst).Format(time.RFC3339Nano)), url.QueryEscape(now.In(kst).Format(time.RFC3339Nano)))
	if got := read(shifted); got[0].Count != 8 {
		t.Fatalf("offset window counts=%+v, want 8 requests of orders-api", got)
	}

	for _, bad := range []string{"", "?from=" + url.QueryEscape(from.Format(time.RFC3339)), "?from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z"} {
		if resp, _ := ts.doRequest(t, "GET", "/api/v1/observed-services/request-counts"+bad, nil, auth...); resp.StatusCode != 400 {
			t.Fatalf("%q: status %d, want 400", bad, resp.StatusCode)
		}
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/observed-services/request-counts"+window, nil); resp.StatusCode != 401 {
		t.Fatalf("without a login: status %d, want 401", resp.StatusCode)
	}
}
