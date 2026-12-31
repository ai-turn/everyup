package handlers_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sort"
	"sync"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	"github.com/aiturn/everyup/internal/netguard"
	collectorlogspb "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	collectormetricspb "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	collectortracepb "go.opentelemetry.io/proto/otlp/collector/trace/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	logspb "go.opentelemetry.io/proto/otlp/logs/v1"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
	tracepb "go.opentelemetry.io/proto/otlp/trace/v1"
)

// dockerServer is a server with two containers, "web" and "worker", and a webhook channel that
// records what each rule sent as "rule → container".
type dockerServer struct {
	t      *testing.T
	ts     *testServer
	auth   []string
	id     string
	apiKey string
	mu     sync.Mutex
	sent   []string
}

func newDockerServer(t *testing.T) *dockerServer {
	d := &dockerServer{t: t, ts: setupTestServer(t)}
	d.auth = authHeader(d.ts.setupAdmin(t, "admin", "testpass123"))
	_, created := d.ts.doRequest(t, "POST", "/api/v1/agents", map[string]string{"name": "docker"}, d.auth...)
	var agent struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(created.Data, &agent); err != nil {
		t.Fatal(err)
	}
	d.id, d.apiKey = agent.ID, revealAgentAPIKey(t, d.ts, agent.ID, d.auth...)
	if err := database.NewAgentRepository().UpsertServices(d.id, time.Now(), []models.AgentService{
		{AgentID: d.id, Key: "k-web", Name: "web"}, {AgentID: d.id, Key: "k-worker", Name: "worker"},
	}); err != nil {
		t.Fatal(err)
	}

	netguard.AllowPrivate = true
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			RuleID string `json:"ruleId"`
			Target struct {
				Name string `json:"name"`
			} `json:"target"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		d.mu.Lock()
		d.sent = append(d.sent, body.RuleID+" → "+body.Target.Name)
		d.mu.Unlock()
	}))
	t.Cleanup(func() { receiver.Close(); netguard.AllowPrivate = false })
	if _, err := database.DB.Exec(`INSERT INTO notification_channels (id, name, type, config, is_enabled) VALUES ('hook', 'hook', 'webhook', ?, 1)`,
		`{"url":"`+receiver.URL+`"}`); err != nil {
		t.Fatal(err)
	}
	return d
}

// rules adds the same rule for web only, for worker only and for the whole server.
func (d *dockerServer) rules(rule models.AlertRule) {
	d.t.Helper()
	web, worker := "k-web", "k-worker"
	for id, key := range map[string]*string{"r-web": &web, "r-worker": &worker, "r-server": nil} {
		rule.ID, rule.Name, rule.AgentID, rule.ServiceKey = id, id, &d.id, key
		rule.Severity, rule.IsEnabled = models.AlertSeverityCritical, true
		if err := database.NewAlertRuleRepository().Create(&rule); err != nil {
			d.t.Fatal(err)
		}
	}
}

func (d *dockerServer) want(what string, want ...string) {
	d.t.Helper()
	count := func() int { d.mu.Lock(); defer d.mu.Unlock(); return len(d.sent) }
	for deadline := time.Now().Add(3 * time.Second); count() < len(want) && time.Now().Before(deadline); {
		time.Sleep(5 * time.Millisecond)
	}
	time.Sleep(100 * time.Millisecond) // one too many would follow at once
	d.mu.Lock()
	defer d.mu.Unlock()
	sort.Strings(d.sent)
	sort.Strings(want)
	if !reflect.DeepEqual(d.sent, want) {
		d.t.Fatalf("%s: sent %q, want %q", what, d.sent, want)
	}
	d.sent = nil
}

func resourceOf(name string) *resourcepb.Resource {
	return &resourcepb.Resource{Attributes: []*commonpb.KeyValue{{Key: "service.name", Value: stringValue(name)}}}
}

// eBPF instrumentation sends the requests of every container in one batch. Each rule must judge its
// own container's requests, and two containers failing the same way must both alert.
func TestApiStatusRules_BatchWithTwoContainers(t *testing.T) {
	d := newDockerServer(t)
	d.rules(models.AlertRule{Type: models.AlertRuleTypeLog, Metric: models.AlertMetricApiStatus, Operator: models.AlertOperatorGTE, Threshold: 500})
	id := byte(0)
	send := func(webStatus, workerStatus int64, path string) {
		t.Helper()
		var batch []*tracepb.ResourceSpans
		for _, c := range []struct {
			name   string
			status int64
		}{{"web", webStatus}, {"worker", workerStatus}} {
			id++
			traceID, spanID := make([]byte, 16), make([]byte, 8)
			traceID[15], spanID[7] = id, id
			batch = append(batch, &tracepb.ResourceSpans{Resource: resourceOf(c.name), ScopeSpans: []*tracepb.ScopeSpans{{
				Spans: []*tracepb.Span{directServerSpan(traceID, spanID, path, c.status, uint64(time.Now().UnixNano()))}}}})
		}
		if status := postOTLPStatus(t, d.ts, "/api/v1/otlp/v1/traces", d.apiKey, &collectortracepb.ExportTraceServiceRequest{ResourceSpans: batch}); status != 200 {
			t.Fatalf("ingest status = %d", status)
		}
	}
	send(200, 500, "/jobs")
	d.want("only the second container fails", "r-worker → worker", "r-server → worker")
	send(500, 500, "/health")
	d.want("both fail on the same path", "r-web → web", "r-server → web", "r-worker → worker", "r-server → worker")
	send(500, 500, "/health")
	d.want("the same failures again inside the cooldown")
}

func TestMetricRules_BatchWithTwoContainers(t *testing.T) {
	d := newDockerServer(t)
	d.rules(models.AlertRule{Type: models.AlertRuleTypeService, Metric: models.AlertMetricOtelMetric, MetricName: "queue.size",
		Operator: models.AlertOperatorGT, Threshold: 10})
	var batch []*metricspb.ResourceMetrics
	for _, c := range []struct {
		name  string
		value int64
	}{{"web", 1}, {"worker", 99}} {
		batch = append(batch, &metricspb.ResourceMetrics{Resource: resourceOf(c.name), ScopeMetrics: []*metricspb.ScopeMetrics{{
			Metrics: []*metricspb.Metric{{Name: "queue.size", Data: &metricspb.Metric_Gauge{Gauge: &metricspb.Gauge{DataPoints: []*metricspb.NumberDataPoint{{
				TimeUnixNano: uint64(time.Now().UnixNano()), Value: &metricspb.NumberDataPoint_AsInt{AsInt: c.value}}}}}}}}}})
	}
	if status := postOTLPStatus(t, d.ts, "/api/v1/otlp/v1/metrics", d.apiKey, &collectormetricspb.ExportMetricsServiceRequest{ResourceMetrics: batch}); status != 200 {
		t.Fatalf("ingest status = %d", status)
	}
	d.want("only the second container is over", "r-worker → worker", "r-server → worker")
}

// A log alerts only through an enabled rule for its container. Without one, error and warn logs once
// went to every channel, so turning a log rule off sent more alerts, not fewer.
func TestLogRules_BatchWithTwoContainers(t *testing.T) {
	d := newDockerServer(t)
	send := func(message string) {
		t.Helper()
		record := func(severity logspb.SeverityNumber) *logspb.LogRecord {
			return &logspb.LogRecord{TimeUnixNano: uint64(time.Now().UnixNano()), SeverityNumber: severity, Body: stringValue(message)}
		}
		if status := postOTLPStatus(t, d.ts, "/api/v1/otlp/v1/logs", d.apiKey, &collectorlogspb.ExportLogsServiceRequest{ResourceLogs: []*logspb.ResourceLogs{
			{Resource: resourceOf("web"), ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{record(logspb.SeverityNumber_SEVERITY_NUMBER_WARN)}}}},
			{Resource: resourceOf("worker"), ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{record(logspb.SeverityNumber_SEVERITY_NUMBER_ERROR)}}}},
		}}); status != 200 {
			t.Fatalf("ingest status = %d", status)
		}
	}
	send("no rule")
	d.want("no log rule")

	d.rules(models.AlertRule{Type: models.AlertRuleTypeLog, Metric: models.AlertMetricLogLevel, Operator: models.AlertOperatorGTE, Threshold: 4})
	send("error rules")
	d.want("rules for error logs", "r-worker → worker", "r-server → worker")

	if _, err := database.DB.Exec(`UPDATE alert_rules SET is_enabled = 0 WHERE type = 'log'`); err != nil {
		t.Fatal(err)
	}
	send("rules off")
	d.want("log rules turned off")
}

// An operator the evaluators do not know must not be stored: they would judge it as "over".
func TestAlertRule_RejectsUnknownOperator(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	body := map[string]interface{}{"name": "cpu", "type": "resource", "metric": "cpu", "threshold": 80, "operator": ">="}
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/alert-rules", body, auth...); resp.StatusCode != 400 {
		t.Errorf("create: status %d, want 400", resp.StatusCode)
	}
	if resp, _ := ts.doRequest(t, "PUT", "/api/v1/alert-rules/preset-cpu-critical", map[string]interface{}{"operator": ""}, auth...); resp.StatusCode != 400 {
		t.Errorf("update: status %d, want 400", resp.StatusCode)
	}
	delete(body, "operator")
	if resp, _ := ts.doRequest(t, "POST", "/api/v1/alert-rules", body, auth...); resp.StatusCode != 201 {
		t.Errorf("create without an operator: status %d, want 201", resp.StatusCode)
	}
}

// Filtering a container's logs by attribute must narrow the list and the histogram alike.
func TestContainerLogs_HistogramFollowsAttributeFilter(t *testing.T) {
	d := newDockerServer(t)
	record := func(region string) *logspb.LogRecord {
		return &logspb.LogRecord{TimeUnixNano: uint64(time.Now().UnixNano()), SeverityNumber: logspb.SeverityNumber_SEVERITY_NUMBER_ERROR,
			Body: stringValue("failed in " + region), Attributes: []*commonpb.KeyValue{{Key: "region", Value: stringValue(region)}}}
	}
	if status := postOTLPStatus(t, d.ts, "/api/v1/otlp/v1/logs", d.apiKey, &collectorlogspb.ExportLogsServiceRequest{ResourceLogs: []*logspb.ResourceLogs{{
		Resource: resourceOf("web"), ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{record("seoul"), record("busan"), record("busan")}}}}}}); status != 200 {
		t.Fatalf("ingest status = %d", status)
	}
	base := "/api/v1/agents/" + d.id + "/services/k-web"
	for query, want := range map[string]int{"": 3, "attrKey=region&attrValue=seoul": 1} {
		var list struct {
			Total int `json:"total"`
		}
		getJSON(t, d.ts, base+"/logs?"+query, &list, d.auth...)
		var histogram struct{ Buckets []models.LogHistogramBucket }
		getJSON(t, d.ts, base+"/log-histogram?"+query, &histogram, d.auth...)
		counted := 0
		for _, b := range histogram.Buckets {
			counted += b.Error
		}
		if list.Total != want || counted != want {
			t.Errorf("%q: list %d, histogram %d, want %d", query, list.Total, counted, want)
		}
	}
}

// Both log lists carry the request behind each log: an app's own, and in a trace that crosses
// containers the request the log's container served, not the one that started the trace.
func TestLogListsCarryTheLinkedRequest(t *testing.T) {
	d := newDockerServer(t)
	server := mustCreateServer(t, d.ts, d.auth, "direct")
	app := mustCreateApp(t, d.ts, d.auth, map[string]interface{}{"name": "orders", "signals": []string{"logs", "traces"}, "serverId": server.ID})
	now := time.Now()
	trace := []byte("linked-request-1")

	send := func(key, name string, after time.Duration, path, route string, status int64) {
		t.Helper()
		start := now.Add(after - time.Minute)
		attrs := []*commonpb.KeyValue{
			{Key: "http.request.method", Value: stringValue("get")}, {Key: "url.path", Value: stringValue(path)},
			{Key: "http.response.status_code", Value: &commonpb.AnyValue{Value: &commonpb.AnyValue_IntValue{IntValue: status}}},
		}
		if route != "" {
			attrs = append(attrs, &commonpb.KeyValue{Key: "http.route", Value: stringValue(route)})
		}
		postOTLP(t, d.ts, "/api/v1/otlp/v1/traces", key, &collectortracepb.ExportTraceServiceRequest{ResourceSpans: []*tracepb.ResourceSpans{{
			Resource: resourceOf(name),
			ScopeSpans: []*tracepb.ScopeSpans{{Spans: []*tracepb.Span{{
				TraceId: trace, SpanId: []byte((name + "-span-id")[:8]), Name: "GET", Kind: tracepb.Span_SPAN_KIND_SERVER,
				StartTimeUnixNano: uint64(start.UnixNano()), EndTimeUnixNano: uint64(start.Add(20 * time.Millisecond).UnixNano()), Attributes: attrs,
			}}}},
		}}})
		postOTLP(t, d.ts, "/api/v1/otlp/v1/logs", key, &collectorlogspb.ExportLogsServiceRequest{ResourceLogs: []*logspb.ResourceLogs{{
			Resource: resourceOf(name),
			ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{
				{TimeUnixNano: uint64(start.UnixNano()), Body: stringValue("traced"), TraceId: trace},
				{TimeUnixNano: uint64(start.Add(-time.Second).UnixNano()), Body: stringValue("untraced")},
			}}},
		}}})
	}
	send(app.ApiKey, "orders", 0, "/orders/42", "/orders/:id", 503)
	send(d.apiKey, "web", 0, "/checkout", "", 200)
	send(d.apiKey, "worker", time.Second, "/stock/7", "/stock/:id", 404)

	for path, want := range map[string]models.LinkedRequest{
		"/api/v1/observed-services/" + app.ID + "/logs":      {Method: "GET", Path: "/orders/42", PathTemplate: "/orders/:id", StatusCode: 503, IsError: true},
		"/api/v1/agents/" + d.id + "/services/k-web/logs":    {Method: "GET", Path: "/checkout", PathTemplate: "/checkout", StatusCode: 200},
		"/api/v1/agents/" + d.id + "/services/k-worker/logs": {Method: "GET", Path: "/stock/7", PathTemplate: "/stock/:id", StatusCode: 404},
	} {
		var page struct {
			Data []models.Log `json:"data"`
		}
		getJSON(t, d.ts, path, &page, d.auth...)
		logs := page.Data
		if len(logs) != 2 || logs[0].LinkedRequest == nil || logs[1].LinkedRequest != nil {
			t.Fatalf("%s = %+v, want the traced log alone to carry its request", path, logs)
		}
		got := *logs[0].LinkedRequest
		if want.ID = got.ID; got.ID == 0 || got != want {
			t.Errorf("%s: linkedRequest = %+v, want %+v", path, got, want)
		}
	}
}
