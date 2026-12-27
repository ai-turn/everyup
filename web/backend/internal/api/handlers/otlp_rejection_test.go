package handlers_test

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/rejection"
	collectorlogspb "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	collectortracepb "go.opentelemetry.io/proto/otlp/collector/trace/v1"
	collectormetricspb "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	logspb "go.opentelemetry.io/proto/otlp/logs/v1"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"
	"google.golang.org/protobuf/proto"
)

func postOTLPBody(t *testing.T, ts *testServer, signal, key, contentType string, body []byte) int {
	t.Helper()
	req := httptest.NewRequest("POST", "/api/v1/otlp/v1/"+signal, bytes.NewReader(body))
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	req.Header.Set("Content-Type", contentType)
	resp, err := ts.App.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	return resp.StatusCode
}

func TestRejectionReasonsReachTheAppScreen(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	app := mustCreateApp(t, ts, auth, map[string]interface{}{"name": "orders-api", "signals": []string{"logs", "metrics"}})
	path := "/api/v1/observed-services/" + app.ID
	reasons := func() map[string]rejection.Reason {
		t.Helper()
		_, result := ts.doRequest(t, "GET", path+"/setup-status", nil, auth...)
		out := map[string]rejection.Reason{}
		for _, item := range decodeSetup(t, result).Rejections {
			if item.At.Before(time.Now().Add(-time.Minute)) {
				t.Fatalf("rejection without a time: %+v", item)
			}
			out[item.Signal] = item.Reason
		}
		return out
	}
	want := func(signal string, reason rejection.Reason) {
		t.Helper()
		if got := reasons()[signal]; got != reason {
			t.Fatalf("%s: got %q, want %q", signal, got, reason)
		}
	}

	if status := postOTLPBody(t, ts, "logs", app.ApiKey, "application/json", []byte(`{"resourceLogs":[]}`)); status != 400 {
		t.Fatalf("JSON export: %d", status)
	}
	want("logs", rejection.ReasonJSON)
	// The metric SDK of the same app is judged on its own.
	if status := postOTLPBody(t, ts, "metrics", app.ApiKey, "application/x-protobuf", []byte("\xff\xff\xff")); status != 400 {
		t.Fatalf("garbage export: %d", status)
	}
	want("metrics", rejection.ReasonUnreadable)
	want("logs", rejection.ReasonJSON)
	// Over the server's body limit no route runs; the error handler remembers it.
	// (App.Test reports the refused read as an error; the answer itself is a plain 413.)
	big := httptest.NewRequest("POST", "/api/v1/otlp/v1/logs", bytes.NewReader(make([]byte, 4<<20+1)))
	big.Header.Set("Authorization", "Bearer "+app.ApiKey)
	if _, err := ts.App.Test(big, -1); err == nil {
		t.Fatal("an oversized export must be refused")
	}
	want("logs", rejection.ReasonTooLarge)
	if status := postOTLPBody(t, ts, "traces", app.ApiKey, "application/x-protobuf", nil); status != 403 {
		t.Fatalf("disabled signal: %d", status)
	}
	want("traces", rejection.ReasonSignalOff)

	// A refused body, or the empty body of the setup check, is not a receipt.
	if status := postOTLPBody(t, ts, "logs", app.ApiKey, "application/x-protobuf", nil); status != 200 {
		t.Fatalf("setup check: %d", status)
	}
	want("logs", rejection.ReasonTooLarge)
	if got := getApp(t, ts, auth, app.ID); got.LastSeenAt != nil {
		t.Fatalf("nothing was received yet, lastSeenAt = %v", got.LastSeenAt)
	}

	payload := &collectorlogspb.ExportLogsServiceRequest{ResourceLogs: []*logspb.ResourceLogs{{ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{
		{SeverityNumber: logspb.SeverityNumber_SEVERITY_NUMBER_INFO, Body: stringValue("ready")},
	}}}}}}
	if status := postOTLPStatus(t, ts, "/api/v1/otlp/v1/logs", app.ApiKey, payload); status != 200 {
		t.Fatalf("logs: %d", status)
	}
	want("logs", "")
	want("metrics", rejection.ReasonUnreadable)
	if got := getApp(t, ts, auth, app.ID); got.LastSeenAt == nil {
		t.Fatal("received logs must move lastSeenAt")
	}

	// Turning the signal on answers its refusal.
	mustUpdateApp(t, ts, auth, app.ID, map[string]interface{}{"name": app.Name, "signals": []string{"logs", "metrics", "traces"}})
	want("traces", "")

	ts.doRequest(t, "POST", path+"/revoke-key", nil, auth...)
	if status := postOTLPStatus(t, ts, "/api/v1/otlp/v1/logs", app.ApiKey, payload); status != 403 {
		t.Fatalf("stopped app: %d", status)
	}
	want("logs", rejection.ReasonInactive)
	ts.doRequest(t, "POST", path+"/rotate-key", nil, auth...)
	if got := reasons(); len(got) != 0 {
		t.Fatalf("a new key starts clean: %v", got)
	}
}

func TestUnknownSendersAreShownToAdminsWithoutTheKey(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	app := mustCreateApp(t, ts, auth, map[string]interface{}{"name": "orders-api", "signals": []string{"logs"}})
	_, viewer := createUser(t, "viewer", models.RoleViewer, "viewerpass1")
	const wrongKey = "everyup_wrongkey_secret"

	for i := 0; i < 3; i++ {
		if status := postOTLPBody(t, ts, "logs", wrongKey, "application/x-protobuf", nil); status != 401 {
			t.Fatalf("wrong key: %d", status)
		}
	}
	read := func(headers []string) (string, setupStatusResponse) {
		resp, result := ts.doRequest(t, "GET", "/api/v1/observed-services/"+app.ID+"/setup-status", nil, headers...)
		if resp.StatusCode != 200 {
			t.Fatalf("setup status: %d", resp.StatusCode)
		}
		return string(result.Data), decodeSetup(t, result)
	}
	raw, status := read(auth)
	if len(status.Unidentified) != 1 || status.Unidentified[0].Reason != rejection.ReasonInvalidKey || status.Unidentified[0].Source == "" {
		t.Fatalf("want one merged row, got %+v", status.Unidentified)
	}
	if len(status.Rejections) != 0 {
		t.Fatalf("an unknown key must not be blamed on an app: %+v", status.Rejections)
	}
	if strings.Contains(raw, "wrongkey") || strings.Contains(raw, "secret") {
		t.Fatalf("the received key leaked: %s", raw)
	}
	if raw, status := read(authHeader(viewer)); status.Unidentified != nil || strings.Contains(raw, "unidentified") {
		t.Fatalf("viewers must not see unknown senders: %s", raw)
	}

	postOTLPBody(t, ts, "logs", "", "application/x-protobuf", nil)
	if _, status := read(auth); len(status.Unidentified) != 1 || status.Unidentified[0].Reason != rejection.ReasonMissingKey {
		t.Fatalf("the same address keeps one row with the last reason: %+v", status.Unidentified)
	}
}

func TestInfrastructureRejectionAndLastSeen(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	_, result := ts.doRequest(t, "POST", "/api/v1/infrastructure-resources", map[string]interface{}{"name": "web-01"}, auth...)
	var created models.InfrastructureResourceSetup
	if err := json.Unmarshal(result.Data, &created); err != nil {
		t.Fatal(err)
	}
	reasons := func() map[string]rejection.Reason {
		_, result := ts.doRequest(t, "GET", "/api/v1/infrastructure-resources/"+created.ID+"/setup-status", nil, auth...)
		out := map[string]rejection.Reason{}
		for _, item := range decodeSetup(t, result).Rejections {
			out[item.Signal] = item.Reason
		}
		return out
	}
	postOTLPBody(t, ts, "metrics", created.ApiKey, "application/json", []byte(`{}`))
	postOTLPBody(t, ts, "logs", created.ApiKey, "application/x-protobuf", nil)
	postOTLPBody(t, ts, "metrics", created.ApiKey, "application/x-protobuf", nil)
	if got := reasons(); got["infrastructure"] != rejection.ReasonJSON || got["logs"] != rejection.ReasonMetricsOnly {
		t.Fatalf("unexpected reasons: %v", got)
	}
	seen := func() bool {
		var last *string
		if err := database.DB.QueryRow(`SELECT last_seen_at FROM hosts WHERE id = ?`, created.ID).Scan(&last); err != nil {
			t.Fatal(err)
		}
		return last != nil
	}
	if seen() {
		t.Fatal("refused and empty exports must not count as seen")
	}
	payload, err := proto.Marshal(&collectormetricspb.ExportMetricsServiceRequest{ResourceMetrics: []*metricspb.ResourceMetrics{{ScopeMetrics: []*metricspb.ScopeMetrics{{Metrics: []*metricspb.Metric{{
		Name: "system.cpu.usage", Data: &metricspb.Metric_Gauge{Gauge: &metricspb.Gauge{DataPoints: []*metricspb.NumberDataPoint{{Value: &metricspb.NumberDataPoint_AsDouble{AsDouble: 0.4}}}}},
	}}}}}}})
	if err != nil {
		t.Fatal(err)
	}
	if status := postOTLPBody(t, ts, "metrics", created.ApiKey, "application/x-protobuf", payload); status != 200 {
		t.Fatalf("host metrics: %d", status)
	}
	if _, left := reasons()["infrastructure"]; left || !seen() {
		t.Fatal("received metrics must clear the refusal and move last_seen_at")
	}
}

// The dialogs show the steps an app was connected with, so the choice is kept and nothing else is taken.
func TestAppRemembersHowItWasConnected(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	for _, setup := range []string{"node", "python", "java", "dotnet", "go"} {
		app := mustCreateApp(t, ts, auth, map[string]interface{}{"name": setup, "signals": []string{"logs"}, "setup": setup})
		_, result := ts.doRequest(t, "POST", "/api/v1/observed-services/"+app.ID+"/rotate-key", nil, auth...)
		if !strings.Contains(string(result.Data), `"setup":"`+setup+`"`) {
			t.Fatalf("%s is not remembered: %s", setup, result.Data)
		}
	}
	if response, _ := ts.doRequest(t, "POST", "/api/v1/observed-services", map[string]interface{}{"name": "x", "signals": []string{"logs"}, "setup": "ruby"}, auth...); response.StatusCode != 400 {
		t.Fatalf("unknown setup: %d, want 400", response.StatusCode)
	}
}

// A Collector drops lines refused with 401 for good and retries 503, so after a reissue the lines
// between the old key and the new install command must not be lost.
func TestReissuedKeyOfServerLogsAsksTheCollectorToWait(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	payload := &collectorlogspb.ExportLogsServiceRequest{ResourceLogs: []*logspb.ResourceLogs{{ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{{Body: stringValue("ready")}}}}}}}
	send := func(key string) int {
		t.Helper()
		return postOTLPStatus(t, ts, "/api/v1/otlp/v1/logs", key, payload)
	}
	rotate := func(id string) appResponse {
		t.Helper()
		_, result := ts.doRequest(t, "POST", "/api/v1/observed-services/"+id+"/rotate-key", nil, auth...)
		return decodeApp(t, result)
	}
	outside := mustCreateApp(t, ts, auth, map[string]interface{}{"name": "shop", "signals": []string{"traces", "logs"}, "setup": "auto"})
	rotate(outside.ID)
	if status := postOTLPStatus(t, ts, "/api/v1/otlp/v1/traces", outside.ApiKey, &collectortracepb.ExportTraceServiceRequest{}); status != 503 {
		t.Fatalf("requests with a key from before: %d, want 503", status)
	}
	app := mustCreateApp(t, ts, auth, map[string]interface{}{"name": "nginx", "signals": []string{"logs"}, "setup": "server-logs"})
	path := "/api/v1/observed-services/" + app.ID
	if _, result := ts.doRequest(t, "GET", path, nil, auth...); !strings.Contains(string(result.Data), `"setup":"server-logs"`) {
		t.Fatalf("setup is not remembered: %s", result.Data)
	}
	second := rotate(app.ID)
	third := rotate(app.ID)
	for _, old := range []string{app.ApiKey, second.ApiKey} {
		if status := send(old); status != 503 {
			t.Fatalf("a key from before: %d, want 503", status)
		}
	}
	_, result := ts.doRequest(t, "GET", path+"/setup-status", nil, auth...)
	if got := decodeSetup(t, result).Rejections; len(got) != 1 || got[0].Reason != rejection.ReasonReissuedKey {
		t.Fatalf("rejections = %+v", got)
	}
	if status := send(third.ApiKey); status != 200 {
		t.Fatalf("new key: %d", status)
	}
	ts.doRequest(t, "POST", path+"/revoke-key", nil, auth...)
	if status := send(app.ApiKey); status != 403 {
		t.Fatalf("stopped app: %d", status)
	}
	ts.doRequest(t, "DELETE", path, nil, auth...)
	if status := send(app.ApiKey); status != 401 {
		t.Fatalf("deleted app: %d", status)
	}

	// An app's own SDK keeps nothing for later, so its old key is simply wrong.
	sdk := mustCreateApp(t, ts, auth, map[string]interface{}{"name": "orders", "signals": []string{"logs"}})
	rotate(sdk.ID)
	if status := send(sdk.ApiKey); status != 401 {
		t.Fatalf("SDK key from before: %d", status)
	}
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/observed-services", map[string]interface{}{"name": "x", "signals": []string{"logs"}, "setup": "ftp"}, auth...); resp.StatusCode != 400 {
		t.Fatalf("unknown setup: %d", resp.StatusCode)
	}
}
