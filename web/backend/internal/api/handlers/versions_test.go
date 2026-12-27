package handlers_test

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	collectortracepb "go.opentelemetry.io/proto/otlp/collector/trace/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
	tracepb "go.opentelemetry.io/proto/otlp/trace/v1"
)

func (ts *testServer) sendInventory(t *testing.T, key, body string) int {
	t.Helper()
	req := httptest.NewRequest("POST", "/api/v1/inventory", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "text/tab-separated-values")
	resp, err := ts.App.Test(req, 10_000)
	if err != nil {
		t.Fatal(err)
	}
	return resp.StatusCode
}

// versions lists rows as "name version @ place, place".
func (ts *testServer) versions(t *testing.T, query string, auth ...string) ([]string, models.VersionList) {
	t.Helper()
	_, result := ts.doRequest(t, "GET", "/api/v1/versions?"+query, nil, auth...)
	if !result.Success {
		t.Fatalf("versions: %+v", result.Error)
	}
	list := decodeData[models.VersionList](t, result.Data)
	rows := []string{}
	for _, row := range list.Rows {
		places := []string{}
		for _, place := range row.Places {
			places = append(places, place.Kind+":"+place.Name)
		}
		rows = append(rows, row.Name+" "+row.Version+" @ "+strings.Join(places, ", "))
	}
	return rows, list
}

func expectRows(t *testing.T, what string, got []string, want ...string) {
	t.Helper()
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("%s:\n got %q\nwant %q", what, got, want)
	}
}

func TestVersions(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "versions-test-1"))

	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]any{"name": "docker-01"}, auth...)
	agentID := decodeData[struct{ ID string }](t, created.Data).ID
	_, rotated := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/rotate-key", nil, auth...)
	agentKey := decodeData[struct{ ApiKey string }](t, rotated.Data).ApiKey
	_, created = ts.doRequest(t, "POST", "/api/v1/infrastructure-resources", map[string]any{"name": "web-01"}, auth...)
	infra := decodeData[models.InfrastructureResourceSetup](t, created.Data)
	_, created = ts.doRequest(t, "POST", "/api/v1/observed-services", map[string]any{"name": "orders-api", "serverId": infra.ServerID, "signals": []string{"traces"}}, auth...)
	app := decodeData[models.ObservedServiceSetup](t, created.Data)

	if _, list := ts.versions(t, "", auth...); len(list.Silent) != 2 {
		t.Errorf("silent servers before the first list = %+v", list.Silent)
	}
	host := "os\tUbuntu\t24.04.3\npackage\tnginx\t1.24.0-2ubuntu7\npackage\tlibssl3t64\t3.0.13-0ubuntu3.6\topenssl\n"
	if status := ts.sendInventory(t, infra.ApiKey, host); status != 204 {
		t.Fatalf("infrastructure key: %d", status)
	}
	docker := "os\tUbuntu\t24.04.3\npackage\topenssl\t3.0.13-0ubuntu3.6\nin\tshop:gateway\nprogram\tnginx\t1.27.0\npackage\tlibssl3\t3.3.5-r0\topenssl\nin\tprobe\nunread\tpackages\t\n"
	if status := ts.sendInventory(t, agentKey, docker); status != 204 {
		t.Fatalf("Docker Collector key: %d", status)
	}
	for key, want := range map[string]int{app.ApiKey: 403, "evup_svc_wrong": 401, "": 401} {
		if status := ts.sendInventory(t, key, host); status != want {
			t.Errorf("key %q: %d, want %d", key, status, want)
		}
	}
	if status := ts.sendInventory(t, infra.ApiKey, "not a list"); status != 400 {
		t.Errorf("malformed list: %d", status)
	}

	attr := func(key, value string) *commonpb.KeyValue {
		return &commonpb.KeyValue{Key: key, Value: &commonpb.AnyValue{Value: &commonpb.AnyValue_StringValue{StringValue: value}}}
	}
	if status := postOTLPStatus(t, ts, "/api/v1/otlp/v1/traces", app.ApiKey, &collectortracepb.ExportTraceServiceRequest{ResourceSpans: []*tracepb.ResourceSpans{{
		Resource: &resourcepb.Resource{Attributes: []*commonpb.KeyValue{attr("process.runtime.name", "nodejs"), attr("process.runtime.version", "22.11.0")}},
	}}}); status != 200 {
		t.Fatalf("traces: %d", status)
	}

	rows, list := ts.versions(t, "", auth...)
	expectRows(t, "main programs", rows,
		"nginx 1.24.0-2ubuntu7 @ server:web-01", "nginx 1.27.0 @ container:shop/gateway",
		"Node.js 22.11.0 @ app:orders-api", "Ubuntu 24.04.3 @ server:docker-01, server:web-01")
	if list.Packages != 3 || len(list.Silent) != 0 || len(list.Unread) != 1 || list.Unread[0].Name != "probe" {
		t.Errorf("packages=%d silent=%+v unread=%+v", list.Packages, list.Silent, list.Unread)
	}
	rows, _ = ts.versions(t, "q=OpenSSL", auth...)
	expectRows(t, "search by source package", rows, "openssl 3.0.13-0ubuntu3.6 @ server:docker-01",
		"libssl3 3.3.5-r0 @ container:shop/gateway", "libssl3t64 3.0.13-0ubuntu3.6 @ server:web-01")
	rows, _ = ts.versions(t, "q=openssl%203.3", auth...)
	expectRows(t, "every word has to match", rows, "libssl3 3.3.5-r0 @ container:shop/gateway")
	rows, _ = ts.versions(t, "q=%25", auth...)
	expectRows(t, "a wildcard is an ordinary character", rows)
	rows, _ = ts.versions(t, "serverId="+infra.ServerID, auth...)
	expectRows(t, "one server", rows, "nginx 1.24.0-2ubuntu7 @ server:web-01", "Node.js 22.11.0 @ app:orders-api", "Ubuntu 24.04.3 @ server:web-01")

	// An upgrade replaces the list, and a list a day old says when it is from.
	ts.sendInventory(t, infra.ApiKey, strings.Replace(host, "1.24.0-2ubuntu7", "1.24.0-2ubuntu7.5", 1))
	rows, _ = ts.versions(t, "q=nginx&serverId="+infra.ServerID, auth...)
	expectRows(t, "after an upgrade", rows, "nginx 1.24.0-2ubuntu7.5 @ server:web-01")
	if _, err := database.DB.Exec(`UPDATE inventory_reports SET collected_at = ? WHERE host_id = ?`, time.Now().Add(-25*time.Hour).UTC(), infra.ID); err != nil {
		t.Fatal(err)
	}
	_, list = ts.versions(t, "q=nginx&serverId="+infra.ServerID, auth...)
	if len(list.Silent) != 1 || list.Silent[0].CollectedAt == nil || list.Rows[0].Places[0].CollectedAt == nil {
		t.Errorf("a day without a list: %+v", list)
	}

	// Deleting the owner deletes the list.
	ts.doRequest(t, "DELETE", "/api/v1/infrastructure-resources/"+infra.ID, nil, auth...)
	ts.doRequest(t, "DELETE", "/api/v1/observed-services/"+app.ID, nil, auth...)
	ts.doRequest(t, "DELETE", "/api/v1/agents/"+agentID, nil, auth...)
	var left int
	if err := database.DB.QueryRow(`SELECT (SELECT COUNT(*) FROM inventory_reports) + (SELECT COUNT(*) FROM inventory_items) + (SELECT COUNT(*) FROM app_runtimes)`).Scan(&left); err != nil || left != 0 {
		t.Errorf("%d rows left (%v)", left, err)
	}
	if status := ts.sendInventory(t, agentKey, docker); status != 401 {
		t.Errorf("the key of a deleted connection: %d", status)
	}
}

func TestManualVersions(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "versions-test-2"))
	_, created := ts.doRequest(t, "POST", "/api/v1/servers", map[string]any{"name": "file-01"}, auth...)
	server := decodeData[models.Server](t, created.Data)

	resp, created := ts.doRequest(t, "POST", "/api/v1/versions", map[string]any{"name": " Redis ", "version": "8.8", "place": "외부 캐시"}, auth...)
	if resp.StatusCode != 201 {
		t.Fatalf("create: %d %+v", resp.StatusCode, created.Error)
	}
	id := decodeData[models.ManualVersion](t, created.Data).ID
	for _, test := range []struct {
		body map[string]any
		want int
	}{
		{map[string]any{"name": "redis", "version": "8.8", "place": "외부 캐시"}, 409},
		{map[string]any{"name": "Redis", "version": "", "place": "외부 캐시"}, 400},
		{map[string]any{"name": "Redis", "version": "8.8"}, 400},
		{map[string]any{"name": "Redis", "version": "8.8", "serverId": "nope"}, 400},
		{map[string]any{"name": "Redis", "version": "8.8", "serverId": server.ID, "place": "외부 캐시"}, 400},
	} {
		if resp, _ := ts.doRequest(t, "POST", "/api/v1/versions", test.body, auth...); resp.StatusCode != test.want {
			t.Errorf("create %v: %d, want %d", test.body, resp.StatusCode, test.want)
		}
	}
	if resp, result := ts.doRequest(t, "PUT", "/api/v1/versions/"+id, map[string]any{"name": "Redis", "version": "8.10", "serverId": server.ID}, auth...); resp.StatusCode != 200 {
		t.Fatalf("update: %d %+v", resp.StatusCode, result.Error)
	}
	rows, list := ts.versions(t, "", auth...)
	expectRows(t, "entries", rows, "Redis 8.10 @ server:file-01")
	if !list.Rows[0].Manual || list.Rows[0].ID != id {
		t.Errorf("row = %+v", list.Rows[0])
	}
	var actions string
	if err := database.DB.QueryRow(`SELECT group_concat(action) FROM (SELECT action FROM audit_events WHERE action LIKE 'version.%' ORDER BY id)`).Scan(&actions); err != nil || actions != "version.create,version.update" {
		t.Errorf("audit log: %q %v", actions, err)
	}
	ts.doRequest(t, "DELETE", "/api/v1/servers/"+server.ID, nil, auth...)
	if rows, _ := ts.versions(t, "", auth...); len(rows) != 0 {
		t.Errorf("entries of a deleted server: %q", rows)
	}
}
