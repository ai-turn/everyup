package handlers_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	collectorlogspb "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	logspb "go.opentelemetry.io/proto/otlp/logs/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
)

// TestLogSummaryAndPatterns walks the logs page's reads end to end: OTLP logs
// from a Docker service are counted per service with the newest error quoted,
// messages that differ only in an id fold into one pattern, and the pattern's
// fingerprint narrows that service's own log list and histogram.
func TestLogSummaryAndPatterns(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]string{"name": "shop"}, auth...)
	if !created.Success {
		t.Fatalf("create agent: %v", created.Error)
	}
	var agent struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(created.Data, &agent); err != nil {
		t.Fatal(err)
	}
	apiKey := revealAgentAPIKey(t, ts, agent.ID, auth...)
	const svcKey, svcName = "container-abc", "checkout-api"
	if err := database.NewAgentRepository().UpsertServices(agent.ID, time.Now(), []models.AgentService{{
		AgentID: agent.ID, Key: svcKey, Name: svcName, CheckType: "http", Endpoint: "http://x/health",
	}}); err != nil {
		t.Fatalf("seed agent service: %v", err)
	}

	now := time.Now()
	record := func(ago time.Duration, severity logspb.SeverityNumber, body string) *logspb.LogRecord {
		return &logspb.LogRecord{TimeUnixNano: uint64(now.Add(-ago).UnixNano()), SeverityNumber: severity, Body: stringValue(body)}
	}
	const errorLevel, warnLevel, infoLevel = logspb.SeverityNumber_SEVERITY_NUMBER_ERROR, logspb.SeverityNumber_SEVERITY_NUMBER_WARN, logspb.SeverityNumber_SEVERITY_NUMBER_INFO
	postOTLP(t, ts, "/api/v1/otlp/v1/logs", apiKey, &collectorlogspb.ExportLogsServiceRequest{
		ResourceLogs: []*logspb.ResourceLogs{{
			Resource: &resourcepb.Resource{Attributes: []*commonpb.KeyValue{{Key: "service.name", Value: stringValue(svcName)}}},
			ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{
				// Outside the window: not counted, but it dates the pattern.
				record(30*time.Hour, errorLevel, "user 1 not found"),
				// Errors in the last hour count on their own, whatever hour they fall in.
				record(70*time.Minute, errorLevel, "user 123 not found"),
				record(40*time.Minute, errorLevel, "user 456 not found"),
				record(30*time.Minute, errorLevel, "payment gateway timeout after 5000ms"),
				// Newer than every error, yet the card should still quote the error.
				record(10*time.Minute, warnLevel, "retry 2 of 5"),
				record(5*time.Minute, infoLevel, "served request"),
			}}},
		}},
	})

	// A direct connection is keyed by its service id, not by name.
	if err := database.NewLogRepository().Create(&models.Log{
		ServiceID: "direct-1", ServiceName: "billing", Level: models.LogLevelWarn,
		Message: "slow query", Fingerprint: "fp-direct", CreatedAt: now.UTC().Add(-time.Hour),
	}); err != nil {
		t.Fatal(err)
	}
	// A service that has not logged within the window still reports when it last did.
	if err := (&database.ConnectionSetupRepository{}).Record("agent", agent.ID, "quiet-worker", "logs"); err != nil {
		t.Fatal(err)
	}

	var summaries []models.LogServiceSummary
	getJSON(t, ts, "/api/v1/logs/summary", &summaries, auth...)
	find := func(match func(models.LogServiceSummary) bool) models.LogServiceSummary {
		t.Helper()
		for _, s := range summaries {
			if match(s) {
				return s
			}
		}
		t.Fatalf("summary not found in %+v", summaries)
		return models.LogServiceSummary{}
	}

	checkout := find(func(s models.LogServiceSummary) bool { return s.AgentID == agent.ID && s.ServiceName == svcName })
	if checkout.Error != 3 || checkout.Warn != 1 {
		t.Errorf("checkout counts = %d error / %d warn, want 3 / 1", checkout.Error, checkout.Warn)
	}
	if checkout.ErrorLastHour != 2 {
		t.Errorf("checkout errors in the last hour = %d, want 2", checkout.ErrorLastHour)
	}
	if checkout.Latest == nil || checkout.Latest.Level != models.LogLevelError || checkout.Latest.Message != "payment gateway timeout after 5000ms" {
		t.Errorf("checkout latest = %+v, want the newest error", checkout.Latest)
	}
	if checkout.LastReceivedAt == nil {
		t.Error("checkout lastReceivedAt missing — ingest records a receipt")
	}
	bucketErrors, bucketWarns := 0, 0
	for _, b := range checkout.Buckets {
		bucketErrors += b.Error
		bucketWarns += b.Warn
	}
	if bucketErrors != 3 || bucketWarns != 1 {
		t.Errorf("checkout buckets sum to %d/%d, want 3/1", bucketErrors, bucketWarns)
	}

	billing := find(func(s models.LogServiceSummary) bool { return s.ServiceID == "direct-1" })
	if billing.AgentID != "" || billing.Warn != 1 || billing.Latest == nil || billing.Latest.Message != "slow query" {
		t.Errorf("direct summary = %+v", billing)
	}

	// A window of its own counts only what is in it, up to its end.
	window := "from=" + url.QueryEscape(now.Add(-2*time.Hour).UTC().Format(time.RFC3339)) + "&to=" + url.QueryEscape(now.Add(-35*time.Minute).UTC().Format(time.RFC3339))
	all := summaries
	getJSON(t, ts, "/api/v1/logs/summary?"+window, &summaries, auth...)
	if got := find(func(s models.LogServiceSummary) bool { return s.ServiceName == svcName }); got.Error != 2 || got.Warn != 0 || got.Latest == nil || got.Latest.Message != "user 456 not found" {
		t.Errorf("checkout in the window = %+v, want the two user errors", got)
	}
	summaries = all
	var inWindow []models.LogPattern
	getJSON(t, ts, "/api/v1/logs/patterns?agentId="+agent.ID+"&"+window, &inWindow, auth...)
	if len(inWindow) != 1 || inWindow[0].Count != 2 {
		t.Errorf("patterns in the window = %+v, want the user errors alone", inWindow)
	}

	quiet := find(func(s models.LogServiceSummary) bool { return s.AgentID == agent.ID && s.ServiceName == "quiet-worker" })
	if quiet.Error != 0 || quiet.Warn != 0 || quiet.LastReceivedAt == nil || quiet.Buckets == nil {
		t.Errorf("quiet summary = %+v, want zero counts, a receipt and an empty bucket list", quiet)
	}

	// Patterns are scoped before the limit: the logs menu asks for direct
	// connections only, so a busy Docker environment cannot crowd them out.
	var direct []models.LogPattern
	getJSON(t, ts, "/api/v1/logs/patterns?limit=1", &direct, auth...)
	if len(direct) != 1 || direct[0].ServiceID != "direct-1" {
		t.Errorf("direct patterns = %+v, want only slow query", direct)
	}

	// Errors come before warnings; within a level the busiest pattern leads.
	var patterns []models.LogPattern
	getJSON(t, ts, "/api/v1/logs/patterns?agentId="+agent.ID, &patterns, auth...)
	if len(patterns) != 3 {
		t.Fatalf("patterns = %+v, want 3 (users, payment, retry)", patterns)
	}
	users := patterns[0]
	if users.Count != 2 || users.Message != "user 456 not found" || users.AgentID != agent.ID || users.ServiceName != svcName {
		t.Errorf("top pattern = %+v, want the two user-not-found errors quoting the newest", users)
	}
	if !users.FirstSeen.Before(now.Add(-24 * time.Hour)) {
		t.Errorf("firstSeen = %s, want the 30h-old occurrence outside the window", users.FirstSeen)
	}
	if !users.LastSeen.After(users.FirstSeen) {
		t.Errorf("lastSeen %s should follow firstSeen %s", users.LastSeen, users.FirstSeen)
	}
	if patterns[1].Message != "payment gateway timeout after 5000ms" || patterns[2].Level != models.LogLevelWarn {
		t.Errorf("pattern order = %+v", patterns)
	}

	// The pattern link opens the service's logs narrowed to that fingerprint.
	from := url.QueryEscape(now.Add(-24 * time.Hour).UTC().Format(time.RFC3339))
	base := "/api/v1/agents/" + agent.ID + "/services/" + svcKey
	var list struct {
		Data  []models.Log `json:"data"`
		Total int          `json:"total"`
	}
	getJSON(t, ts, base+"/logs?fingerprint="+users.Fingerprint+"&from="+from, &list, auth...)
	if list.Total != 2 {
		t.Errorf("fingerprint-filtered logs = %d, want 2: %+v", list.Total, list.Data)
	}
	var buckets []models.LogHistogramBucket
	getJSON(t, ts, base+"/log-histogram?bucketMins=60&fingerprint="+users.Fingerprint+"&from="+from, &buckets, auth...)
	histogramTotal := 0
	for _, b := range buckets {
		histogramTotal += b.Error + b.Warn + b.Info
	}
	if histogramTotal != 2 {
		t.Errorf("fingerprint-filtered histogram counts %d logs, want 2", histogramTotal)
	}
}

// TestLogSummaryAndPatternsScopeToServer checks that serverId narrows both
// reads to one server (its apps, and for the summary its Docker containers), and
// that patterns apply it before the limit.
func TestLogSummaryAndPatternsScopeToServer(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))

	serverA := mustCreateServer(t, ts, auth, "a")
	serverB := mustCreateServer(t, ts, auth, "b")
	appA := mustCreateApp(t, ts, auth, map[string]interface{}{"name": "app-a", "signals": []string{"logs"}, "serverId": serverA.ID})
	appB := mustCreateApp(t, ts, auth, map[string]interface{}{"name": "app-b", "signals": []string{"logs"}, "serverId": serverB.ID})

	sendErrors := func(apiKey string, messages ...string) {
		t.Helper()
		records := make([]*logspb.LogRecord, 0, len(messages))
		for _, m := range messages {
			records = append(records, &logspb.LogRecord{
				TimeUnixNano:   uint64(time.Now().Add(-time.Minute).UnixNano()),
				SeverityNumber: logspb.SeverityNumber_SEVERITY_NUMBER_ERROR,
				Body:           stringValue(m),
			})
		}
		postOTLP(t, ts, "/api/v1/otlp/v1/logs", apiKey, &collectorlogspb.ExportLogsServiceRequest{
			ResourceLogs: []*logspb.ResourceLogs{{ScopeLogs: []*logspb.ScopeLogs{{LogRecords: records}}}},
		})
	}
	sendErrors(appA.ApiKey, "db timeout 1", "db timeout 2")
	sendErrors(appB.ApiKey, "queue full")

	var summaries []models.LogServiceSummary
	getJSON(t, ts, "/api/v1/logs/summary?serverId="+serverA.ID, &summaries, auth...)
	if len(summaries) != 1 || summaries[0].ServiceID != appA.ID || summaries[0].Error != 2 {
		t.Errorf("server a summary = %+v, want app a with 2 errors", summaries)
	}

	// The server's logs tab: every app of the server together, and nothing of another server.
	var logs struct {
		Data  []models.Log `json:"data"`
		Total int          `json:"total"`
	}
	getJSON(t, ts, "/api/v1/servers/"+serverA.ID+"/logs", &logs, auth...)
	if logs.Total != 2 || len(logs.Data) != 2 || logs.Data[0].ServiceID != appA.ID {
		t.Errorf("server a logs = %+v, want the two of app a", logs)
	}
	var volume struct {
		StepSeconds int                     `json:"stepSeconds"`
		Targets     []models.LogTargetCount `json:"targets"`
	}
	getJSON(t, ts, "/api/v1/servers/"+serverA.ID+"/log-histogram?range=1h", &volume, auth...)
	if volume.StepSeconds == 0 || len(volume.Targets) != 1 || volume.Targets[0].ServiceID != appA.ID || volume.Targets[0].Error != 2 {
		t.Errorf("server a log volume = %+v, want app a with 2 errors", volume)
	}
	var frequent models.LogPatterns
	getJSON(t, ts, "/api/v1/servers/"+serverA.ID+"/log-patterns", &frequent, auth...)
	if frequent.Total != 1 || frequent.Patterns[0].Count != 2 {
		t.Errorf("server a patterns = %+v, want one of 2 errors", frequent)
	}
	if resp, _ := ts.doRequest(t, "GET", "/api/v1/servers/none/logs", nil, auth...); resp.StatusCode != http.StatusNotFound {
		t.Errorf("logs of an unknown server: status %d, want 404", resp.StatusCode)
	}

	// A Docker server's summary carries its containers' logs (the agent's server shares its id).
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]string{"name": "docker-host"}, auth...)
	var agent struct {
		ID string `json:"id"`
	}
	if !created.Success || json.Unmarshal(created.Data, &agent) != nil {
		t.Fatalf("create agent: %v", created.Error)
	}
	if err := database.NewLogRepository().Create(&models.Log{
		AgentID: agent.ID, ServiceName: "web", Level: models.LogLevelError,
		Message: "boom", Fingerprint: "fp-docker", CreatedAt: time.Now().UTC().Add(-time.Minute),
	}); err != nil {
		t.Fatal(err)
	}
	getJSON(t, ts, "/api/v1/logs/summary?serverId="+agent.ID, &summaries, auth...)
	if len(summaries) != 1 || summaries[0].AgentID != agent.ID || summaries[0].ServiceName != "web" || summaries[0].Error != 1 {
		t.Errorf("docker server summary = %+v, want the web container with 1 error", summaries)
	}
	getJSON(t, ts, "/api/v1/logs/summary?serverId="+serverA.ID, &summaries, auth...)
	if len(summaries) != 1 || summaries[0].ServiceID != appA.ID {
		t.Errorf("server a summary after docker logs = %+v, want only app a", summaries)
	}

	getJSON(t, ts, "/api/v1/logs/summary", &summaries, auth...)
	seen := map[string]bool{}
	for _, s := range summaries {
		seen[s.ServiceID] = true
	}
	if !seen[appA.ID] || !seen[appB.ID] {
		t.Errorf("unscoped summary = %+v, want both apps", summaries)
	}

	var patterns []models.LogPattern
	getJSON(t, ts, "/api/v1/logs/patterns?serverId="+serverA.ID, &patterns, auth...)
	if len(patterns) != 1 || patterns[0].Count != 2 || patterns[0].ServiceID != appA.ID {
		t.Errorf("server a patterns = %+v, want one pattern of 2 from app a", patterns)
	}

	getJSON(t, ts, "/api/v1/logs/patterns?serverId="+serverB.ID+"&limit=1", &patterns, auth...)
	if len(patterns) != 1 || patterns[0].Message != "queue full" {
		t.Errorf("server b patterns = %+v, want only queue full", patterns)
	}

	getJSON(t, ts, "/api/v1/logs/patterns?serverId=missing", &patterns, auth...)
	if len(patterns) != 0 {
		t.Errorf("unknown server patterns = %+v, want none", patterns)
	}

	getJSON(t, ts, "/api/v1/logs/summary?serverId=missing", &summaries, auth...)
	if len(summaries) != 0 {
		t.Errorf("unknown server summary = %+v, want none", summaries)
	}
}

// getJSON fetches a JSON endpoint and decodes its data envelope into out.
func getJSON(t *testing.T, ts *testServer, path string, out interface{}, auth ...string) {
	t.Helper()
	resp, result := ts.doRequest(t, "GET", path, nil, auth...)
	if resp.StatusCode != 200 || !result.Success {
		t.Fatalf("GET %s: status=%d err=%v", path, resp.StatusCode, result.Error)
	}
	if err := json.Unmarshal(result.Data, out); err != nil {
		t.Fatalf("decode %s: %v", path, err)
	}
}
