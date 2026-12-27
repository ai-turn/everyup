package handlers_test

import (
	"encoding/json"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	collectortracepb "go.opentelemetry.io/proto/otlp/collector/trace/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
	tracepb "go.opentelemetry.io/proto/otlp/trace/v1"
)

// One request can reach Web as an access log line, an eBPF span and an SDK span. It is one row,
// from the most detailed source, whatever order they arrive in.
func TestOneRequestFromSeveralSourcesIsCountedOnce(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]string{"name": "docker-host"}, auth...)
	var agent struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(created.Data, &agent); err != nil {
		t.Fatal(err)
	}
	key := revealAgentAPIKey(t, ts, agent.ID, auth...)
	base := time.Now().Add(-time.Minute).UTC()
	id := byte(0)
	// send posts one request as source: began is seconds after base, took is its duration.
	send := func(source, service, path string, status int, began, took time.Duration) {
		id++
		start, end := base.Add(began), base.Add(began+took)
		resource := []*commonpb.KeyValue{{Key: "service.name", Value: stringValue(service)}}
		attributes := []*commonpb.KeyValue{
			{Key: "http.request.method", Value: stringValue("GET")}, {Key: "url.path", Value: stringValue(path)},
			{Key: "http.response.status_code", Value: &commonpb.AnyValue{Value: &commonpb.AnyValue_IntValue{IntValue: int64(status)}}},
		}
		switch source {
		case "log":
			start = end // an access log line has no duration
			attributes = append(attributes, &commonpb.KeyValue{Key: "everyup.source", Value: stringValue("access_log")})
		case "ebpf":
			resource = append(resource, &commonpb.KeyValue{Key: "everyup.source", Value: stringValue("ebpf")})
		}
		trace := make([]byte, 16)
		trace[0], trace[15] = id, 1
		span := func(n byte, kind tracepb.Span_SpanKind, parent []byte, attrs []*commonpb.KeyValue) *tracepb.Span {
			return &tracepb.Span{TraceId: trace, SpanId: []byte{id, n, 0, 0, 0, 0, 0, 1}, ParentSpanId: parent, Name: "GET", Kind: kind,
				StartTimeUnixNano: uint64(start.UnixNano()), EndTimeUnixNano: uint64(end.UnixNano()), Attributes: attrs}
		}
		spans := []*tracepb.Span{span(1, tracepb.Span_SPAN_KIND_SERVER, nil, attributes)}
		if source != "log" {
			spans = append(spans, span(2, tracepb.Span_SPAN_KIND_CLIENT, spans[0].SpanId, nil))
		}
		postOTLP(t, ts, "/api/v1/otlp/v1/traces", key, &collectortracepb.ExportTraceServiceRequest{ResourceSpans: []*tracepb.ResourceSpans{{
			Resource: &resourcepb.Resource{Attributes: resource}, ScopeSpans: []*tracepb.ScopeSpans{{Spans: spans}},
		}}})
	}
	// want checks the stored requests of a path as "source:rows" and that no span of a dropped source is left.
	want := func(name, path string, requests, spans int, resourceLike string) {
		t.Helper()
		var rows, kept, stored int
		if err := database.DB.QueryRow(`SELECT COUNT(*), COALESCE(SUM(CAST(s.resource AS TEXT) LIKE ? AND CAST(s.attributes AS TEXT) NOT LIKE '%access_log%'),0) FROM api_requests r
			JOIN spans s ON s.trace_id=r.trace_id AND s.span_id=r.span_id WHERE r.path LIKE ?||'%'`, resourceLike, path).Scan(&rows, &kept); err != nil {
			t.Fatal(err)
		}
		if err := database.DB.QueryRow(`SELECT COUNT(*) FROM spans WHERE trace_id IN (SELECT trace_id FROM spans WHERE CAST(attributes AS TEXT) LIKE '%'||?||'%')`, path).Scan(&stored); err != nil {
			t.Fatal(err)
		}
		if got := fmt.Sprint(rows, kept, stored); got != fmt.Sprint(requests, requests, spans) {
			t.Errorf("%s: requests, from the best source, spans = %s; want %d %d %d", name, got, requests, requests, spans)
		}
	}
	ebpf, app := `%"everyup.source":"ebpf"%`, `{"service.name":"%"}`

	send("log", "shop/api", "/log-first?page=1", 200, 0, 3*time.Second)
	send("ebpf", "shop/api", "/log-first", 200, 0, 3*time.Second)
	want("access log, then eBPF", "/log-first", 1, 2, ebpf)

	send("ebpf", "shop/api", "/ebpf-first", 500, 0, 5*time.Second)
	send("log", "shop/api", "/ebpf-first", 500, 0, 5*time.Second)
	want("eBPF, then access log", "/ebpf-first", 1, 2, ebpf)

	send("app", "shop/api", "/app-first", 200, 0, time.Millisecond)
	send("ebpf", "shop/api", "/app-first", 200, 0, time.Millisecond)
	want("app, then eBPF", "/app-first", 1, 2, app)

	send("log", "shop/api", "/all", 200, 0, time.Millisecond)
	send("ebpf", "shop/api", "/all", 200, 0, time.Millisecond)
	send("app", "shop/api", "/all", 200, 0, time.Millisecond)
	want("all three", "/all", 1, 2, app)

	for i := range 3 {
		send("log", "shop/api", "/burst", 200, time.Duration(i)*time.Millisecond, time.Millisecond)
	}
	for i := range 4 {
		send("ebpf", "shop/api", "/burst", 200, time.Duration(i)*time.Millisecond, time.Millisecond)
	}
	want("four requests, three of them logged", "/burst", 4, 8, ebpf)

	send("ebpf", "shop/api", "/same-source", 200, 0, time.Millisecond)
	send("ebpf", "shop/api", "/same-source", 200, 0, time.Millisecond)
	want("two requests at the same moment", "/same-source", 2, 4, ebpf)

	send("log", "shop/api", "/differs", 200, 0, time.Millisecond)
	send("ebpf", "shop/api", "/differs", 404, 0, time.Millisecond)
	send("ebpf", "blog/api", "/differs", 200, 0, time.Millisecond)
	send("ebpf", "shop/api", "/differs", 200, 10*time.Second, time.Millisecond)
	var differs int
	if err := database.DB.QueryRow(`SELECT COUNT(*) FROM api_requests WHERE path='/differs'`).Scan(&differs); err != nil || differs != 4 {
		t.Errorf("another status, service or time is another request: %d rows, %v", differs, err)
	}

	// Two requests, of which one is known from eBPF as well. Sending that one again must not replace the other.
	send("log", "shop/api", "/again", 200, 0, time.Millisecond)
	send("log", "shop/api", "/again", 200, 0, time.Millisecond)
	send("ebpf", "shop/api", "/again", 200, 0, time.Millisecond)
	id--
	send("ebpf", "shop/api", "/again", 200, 0, time.Millisecond)
	var again int
	if err := database.DB.QueryRow(`SELECT COUNT(*) FROM api_requests WHERE path='/again'`).Scan(&again); err != nil || again != 2 {
		t.Errorf("one of two requests sent again: %d rows, want 2, %v", again, err)
	}

	// A Docker Collector before v1.11.0 calls shop:api and blog:api both "api": those are two requests.
	for _, key := range []string{"shop:api", "blog:api"} {
		if _, err := database.DB.Exec(`INSERT INTO agent_services (agent_id, key, name, check_type, endpoint, observed_at) VALUES (?, ?, 'api', 'docker', '', CURRENT_TIMESTAMP)`, agent.ID, key); err != nil {
			t.Fatal(err)
		}
	}
	send("ebpf", "api", "/shared-name", 200, 0, time.Millisecond)
	send("app", "api", "/shared-name", 200, 0, time.Millisecond)
	var shared int
	if err := database.DB.QueryRow(`SELECT COUNT(*) FROM api_requests WHERE path='/shared-name'`).Scan(&shared); err != nil || shared != 2 {
		t.Errorf("two containers of the same name: %d rows, want 2, %v", shared, err)
	}
}

// The eBPF Observer waits five seconds for an answer and then sends the same requests again, while Web may
// still be storing the first copy. They are stored once and judged by the alert rules once.
func TestRequestsSentAgainAreStoredOnce(t *testing.T) {
	d := newDockerServer(t)
	batch := func(first, count int) *collectortracepb.ExportTraceServiceRequest {
		var spans []*tracepb.Span
		for i := first; i < first+count; i++ {
			traceID, spanID := make([]byte, 16), make([]byte, 8)
			traceID[14], traceID[15], spanID[6], spanID[7] = byte(i>>8), byte(i), byte(i>>8), byte(i)
			spans = append(spans, directServerSpan(traceID, spanID, "/orders", 500, uint64(time.Now().UnixNano())))
		}
		return &collectortracepb.ExportTraceServiceRequest{ResourceSpans: []*tracepb.ResourceSpans{{
			Resource: resourceOf("web"), ScopeSpans: []*tracepb.ScopeSpans{{Spans: spans}}}}}
	}
	post := func(msg *collectortracepb.ExportTraceServiceRequest) {
		if status := postOTLPStatus(t, d.ts, "/api/v1/otlp/v1/traces", d.apiKey, msg); status != 200 {
			t.Errorf("ingest status = %d", status)
		}
	}
	sent := batch(1, 300)
	var copies sync.WaitGroup
	for range 4 {
		copies.Add(1)
		go func() { defer copies.Done(); post(sent) }()
	}
	copies.Wait()
	var rows int
	if err := database.DB.QueryRow(`SELECT COUNT(*) FROM api_requests WHERE path = '/orders'`).Scan(&rows); err != nil || rows != 300 {
		t.Fatalf("300 requests sent four times at once: %d stored, %v", rows, err)
	}

	d.rules(models.AlertRule{Type: models.AlertRuleTypeLog, Metric: models.AlertMetricApiStatus, Operator: models.AlertOperatorGTE, Threshold: 500})
	post(sent)
	d.want("requests that were stored before")
	post(batch(300, 2)) // the last one of before and a new one
	d.want("a new request next to an old one", "r-web → web", "r-server → web")
}
