package handlers_test

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
)

// Fiber reuses the request buffer, so an evaluator that outlives the response must own its server ID:
// a mangled ID is a server nobody put in maintenance, and its alerts would go out.
func TestAgentSyncKeepsTheServerIDAfterTheResponse(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "agent-sync-1"))
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]any{"name": "srv"}, auth...)
	agentID := decodeData[struct{ ID string }](t, created.Data).ID
	_, rotated := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/rotate-key", nil, auth...)
	key := authHeader(decodeData[struct{ ApiKey string }](t, rotated.Data).ApiKey)
	for _, r := range []map[string]any{
		{"name": "cpu", "type": "resource", "metric": "cpu", "operator": "gt", "threshold": 80, "cooldown": 300},
		{"name": "down", "type": "service", "metric": "http_status", "operator": "gte", "threshold": 500},
	} {
		if _, res := ts.doRequest(t, "POST", "/api/v1/alert-rules", r, auth...); !res.Success {
			t.Fatalf("rule: %+v", res.Error)
		}
	}

	for i := 0; i < 40; i++ {
		ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/metrics", map[string]any{"cpuUsage": 97}, key...)
		ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/services", map[string]any{"observedAt": time.Now(),
			"services": []map[string]any{{"key": "ctr", "name": "ctr", "seen": true, "healthy": false, "lastStatus": 503}}}, key...)
		ts.doRequest(t, "GET", "/api/v1/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", nil)
	}
	time.Sleep(300 * time.Millisecond)

	rows, err := database.DB.Query(`SELECT host_id FROM alert_rule_state`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	seen := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		seen[id] = true
	}
	if len(seen) != 2 || !seen[agentID] || !seen[agentID+"/ctr"] {
		t.Fatalf("rules judged %v, want only %s and its container", seen, agentID)
	}
}

// A Collector with TZ set sends its times in that zone. They are stored in the server's zone: the driver
// cannot read back a zone without a name, and one such row broke every screen that lists containers.
func TestAgentSyncAcceptsAnotherTimeZone(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "agent-sync-zone-1"))
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]any{"name": "srv"}, auth...)
	agentID := decodeData[struct{ ID string }](t, created.Data).ID
	_, rotated := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/rotate-key", nil, auth...)
	key := authHeader(decodeData[struct{ ApiKey string }](t, rotated.Data).ApiKey)

	now := time.Now().Truncate(time.Second).In(time.FixedZone("", -5*3600))
	up, down, still := now.Add(-15*time.Minute), now.Add(-10*time.Minute), now.Add(-5*time.Minute)
	started := now.Add(-3 * time.Hour)
	send := func(path string, body map[string]any) {
		t.Helper()
		if resp, res := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+path, body, key...); resp.StatusCode != 204 {
			t.Errorf("POST %s: %d %+v", path, resp.StatusCode, res.Error)
		}
	}
	for _, at := range []time.Time{up, down, still} {
		send("/services", map[string]any{"observedAt": at, "services": []map[string]any{{"key": "ctr", "name": "ctr", "checkType": "http",
			"seen": true, "healthy": at.Equal(up), "lastLatency": "12ms", "startedAt": started, "updatedAt": at}}})
	}
	send("/events", map[string]any{"events": []map[string]any{{"type": "alert_sent", "time": down, "serviceName": "ctr", "targetKey": "ctr", "message": "ctr is down (Exited (1))"}}})
	send("/metrics", map[string]any{"cpuUsage": 42, "recordedAt": still})

	get := func(path string) json.RawMessage {
		t.Helper()
		resp, res := ts.doRequest(t, "GET", "/api/v1"+path, nil, auth...)
		if resp.StatusCode != 200 {
			t.Errorf("GET %s: %d %+v", path, resp.StatusCode, res.Error)
			return json.RawMessage("null")
		}
		return res.Data
	}
	same := func(what string, got []time.Time, want ...time.Time) {
		t.Helper()
		ok := len(got) == len(want)
		for i := 0; ok && i < len(want); i++ {
			ok = got[i].Equal(want[i])
		}
		if !ok {
			t.Errorf("%s: got %v, want %v", what, got, want)
		}
	}
	var got []time.Time
	for _, path := range []string{"/agents/services/all", "/agents/" + agentID + "/services"} {
		got = nil
		for _, s := range decodeData[[]struct{ UpdatedAt, StartedAt time.Time }](t, get(path)) {
			got = append(got, s.UpdatedAt, s.StartedAt)
		}
		same(path, got, still, started)
	}
	got = nil
	for _, in := range decodeData[[]struct {
		StartedAt time.Time
		Active    bool
	}](t, get("/agents/"+agentID+"/incidents?days=7")) {
		if in.Active {
			got = append(got, in.StartedAt)
		}
	}
	same("ongoing outages", got, down)
	got = nil
	for _, e := range decodeData[[]struct{ Time time.Time }](t, get("/agents/"+agentID+"/services/ctr/events")) {
		got = append(got, e.Time)
	}
	same("events", got, down)

	// Buckets start at or before their checks, so count the checks of the last hour instead.
	checks := 0
	for _, p := range decodeData[struct{ Points []struct{ Total int } }](t, get("/agents/"+agentID+"/services/ctr/response-history?range=1h")).Points {
		checks += p.Total
	}
	if checks != 3 {
		t.Errorf("the last hour has %d checks, want 3", checks)
	}
	// Points are 2-minute buckets named by their start.
	points := decodeData[struct{ Points []struct{ Timestamp time.Time } }](t, get("/hosts/"+agentID+"/system/metrics?range=1h")).Points
	if len(points) != 1 || still.Sub(points[0].Timestamp).Abs() > 2*time.Minute {
		t.Errorf("host metrics of the last hour: %v, want one point at %v", points, still)
	}
}

// A Collector that cannot read the server's network sends null. It stays unknown and does not become 0,
// and it does not pull the average of the samples around it down.
func TestAgentNetworkThatCannotBeMeasuredStaysEmpty(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "agent-sync-net-1"))
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]any{"name": "srv"}, auth...)
	agentID := decodeData[struct{ ID string }](t, created.Data).ID
	_, rotated := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/rotate-key", nil, auth...)
	key := authHeader(decodeData[struct{ ApiKey string }](t, rotated.Data).ApiKey)
	at := time.Now().Truncate(10 * time.Minute).Add(-20 * time.Minute)
	send := func(at time.Time, network any) {
		t.Helper()
		if resp, res := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/metrics", map[string]any{"cpuUsage": 1, "netIn": network, "netOut": network, "recordedAt": at}, key...); resp.StatusCode != 204 {
			t.Fatalf("metrics: %d %+v", resp.StatusCode, res.Error)
		}
	}
	send(at, 4)
	send(at.Add(time.Minute), nil)
	send(at.Add(10*time.Minute), nil)

	_, info := ts.doRequest(t, "GET", "/api/v1/hosts/"+agentID+"/system/info", nil, auth...)
	_, history := ts.doRequest(t, "GET", "/api/v1/hosts/"+agentID+"/system/metrics?range=6h", nil, auth...)
	if !strings.Contains(string(info.Data), `"network":{"in":null,"out":null}`) {
		t.Errorf("info = %s", info.Data)
	}
	points := decodeData[struct{ Points []struct{ NetIn *float64 } }](t, history.Data).Points
	if len(points) != 2 || points[0].NetIn == nil || *points[0].NetIn != 4 || points[1].NetIn != nil {
		t.Errorf("history = %s", history.Data)
	}
}

// The Docker Collector sends every disk by name. One that measures a single path sends the disk without a name.
func TestAgentSyncStoresEachDisk(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "agent-sync-disks-1"))
	const gib = 1 << 30
	one := map[string]any{"diskTotal": 100, "diskUsed": 45, "diskUsage": 50}
	every := map[string]any{"diskTotal": 100, "diskUsed": 72, "diskUsage": 80, "diskMount": "/data", "disks": []map[string]any{
		{"mount": "/", "used": 10 * gib, "size": 40 * gib}, {"mount": "/data", "used": 72 * gib, "size": 90 * gib}, {"mount": "/bad", "used": 1, "size": 0},
	}}
	for name, tc := range map[string]struct {
		body  map[string]any
		mount string
		disks map[string]float64
	}{
		"one path":   {one, "", map[string]float64{"": 50}},
		"every disk": {every, "/data", map[string]float64{"/": 25, "/data": 80}},
	} {
		_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]any{"name": name}, auth...)
		agentID := decodeData[struct{ ID string }](t, created.Data).ID
		_, rotated := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/rotate-key", nil, auth...)
		key := authHeader(decodeData[struct{ ApiKey string }](t, rotated.Data).ApiKey)
		if resp, res := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/metrics", tc.body, key...); resp.StatusCode != 204 {
			t.Fatalf("%s: %d %+v", name, resp.StatusCode, res.Error)
		}
		var mount string
		if err := database.DB.QueryRow(`SELECT disk_mount FROM system_metrics WHERE host_id = ?`, agentID).Scan(&mount); err != nil || mount != tc.mount {
			t.Fatalf("%s: disk_mount %q, %v", name, mount, err)
		}
		rows, err := database.DB.Query(`SELECT mount, 100.0 * used / size FROM disk_usage WHERE host_id = ?`, agentID)
		if err != nil {
			t.Fatal(err)
		}
		got := map[string]float64{}
		for rows.Next() {
			var disk string
			var percent float64
			if err := rows.Scan(&disk, &percent); err != nil {
				t.Fatal(err)
			}
			got[disk] = percent
		}
		rows.Close()
		if len(got) != len(tc.disks) {
			t.Fatalf("%s: %v", name, got)
		}
		for disk, percent := range tc.disks {
			if got[disk] < percent-0.01 || got[disk] > percent+0.01 {
				t.Fatalf("%s: %v, want %v", name, got, tc.disks)
			}
		}
	}
}
