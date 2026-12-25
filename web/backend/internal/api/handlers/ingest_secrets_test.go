package handlers_test

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aiturn/everyup/internal/database"
	collectorlogspb "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	collectortracepb "go.opentelemetry.io/proto/otlp/collector/trace/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	logspb "go.opentelemetry.io/proto/otlp/logs/v1"
	tracepb "go.opentelemetry.io/proto/otlp/trace/v1"
	"google.golang.org/protobuf/proto"
)

// No secret may reach the database, whichever field of a log or span carries it. Alerts are built from
// the same stored entry.
func TestOTLPIngestStoresNoSecrets(t *testing.T) {
	ts := setupTestServer(t)
	_, apiKey := seedLogService(t, "secrets", "Secrets")
	kv := func(key, value string) *commonpb.KeyValue {
		return &commonpb.KeyValue{Key: key, Value: stringValue(value)}
	}
	list := func(value string) *commonpb.AnyValue {
		return &commonpb.AnyValue{Value: &commonpb.AnyValue_ArrayValue{ArrayValue: &commonpb.ArrayValue{Values: []*commonpb.AnyValue{stringValue(value)}}}}
	}
	record := func(body *commonpb.AnyValue, attrs ...*commonpb.KeyValue) *logspb.LogRecord {
		return &logspb.LogRecord{SeverityNumber: logspb.SeverityNumber_SEVERITY_NUMBER_ERROR, Body: body, Attributes: attrs}
	}
	postOTLP(t, ts, "/api/v1/otlp/v1/logs", apiKey, &collectorlogspb.ExportLogsServiceRequest{ResourceLogs: []*logspb.ResourceLogs{{
		ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{
			record(stringValue("login failed password=LEAK order=17"), kv("db_password", "LEAK"), kv("cache.key", "user:42")),
			record(&commonpb.AnyValue{Value: &commonpb.AnyValue_KvlistValue{KvlistValue: &commonpb.KeyValueList{Values: []*commonpb.KeyValue{
				kv("token", "LEAK"), kv("step", "structured body")}}}}),
		}}},
	}}})

	id := []byte{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15}
	postOTLP(t, ts, "/api/v1/otlp/v1/traces", apiKey, &collectortracepb.ExportTraceServiceRequest{ResourceSpans: []*tracepb.ResourceSpans{{
		ScopeSpans: []*tracepb.ScopeSpans{{Spans: []*tracepb.Span{{
			TraceId: id, SpanId: id[:8], Name: "GET /cb?token=LEAK", Kind: tracepb.Span_SPAN_KIND_SERVER,
			Status: &tracepb.Status{Code: tracepb.Status_STATUS_CODE_ERROR, Message: "refused: api_key=LEAK"},
			Attributes: []*commonpb.KeyValue{
				kv("http.method", "GET"), {Key: "http.status_code", Value: intValue(500)},
				kv("http.target", "/cb?access_token=LEAK&page=2"), kv("url.full", "https://shop/cb?access_token=LEAK&page=2"),
				kv("url.query", "access_token=LEAK&page=2"), kv("http.url", "https://u:LEAK@shop/cb"),
				kv("db.statement", "UPDATE users SET password = 'LEAK' WHERE id = 3"),
				{Key: "http.request.header.x-custom-token", Value: list("LEAK")},
			},
			Events: []*tracepb.Span_Event{{Name: "exception", Attributes: []*commonpb.KeyValue{kv("exception.message", "bad Authorization: Bearer LEAK")}}},
		}}}},
	}}})

	stored := ""
	for _, query := range []string{
		`SELECT message || COALESCE(metadata, '') || attributes FROM logs`,
		`SELECT name || status_message || attributes || events FROM spans`,
		`SELECT path || path_template || error FROM api_requests`,
	} {
		rows, err := database.DB.Query(query)
		if err != nil {
			t.Fatal(err)
		}
		n := 0
		for rows.Next() {
			var text string
			if err := rows.Scan(&text); err != nil {
				t.Fatal(err)
			}
			stored += text + "\n"
			n++
		}
		rows.Close()
		if n == 0 {
			t.Fatalf("nothing stored for %s", query)
		}
	}
	if strings.Contains(stored, "LEAK") {
		t.Errorf("a secret was stored:\n%s", stored)
	}
	for _, keep := range []string{"order=17", "user:42", "structured body", "page=2", "WHERE id = 3"} {
		if !strings.Contains(stored, keep) {
			t.Errorf("%q is missing:\n%s", keep, stored)
		}
	}
}

func postRaw(t *testing.T, ts *testServer, path, apiKey, encoding string, body []byte) int {
	t.Helper()
	req := httptest.NewRequest("POST", path, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+apiKey)
	}
	if encoding != "" {
		req.Header.Set("Content-Encoding", encoding)
	}
	resp, err := ts.App.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	return resp.StatusCode
}

func TestCompressedBodiesAreLimited(t *testing.T) {
	ts := setupTestServer(t)
	_, apiKey := seedLogService(t, "gzip", "Gzip")
	pack := func(n int64) []byte {
		var buf bytes.Buffer
		gz := gzip.NewWriter(&buf)
		io.CopyN(gz, zeros{}, n)
		gz.Close()
		return buf.Bytes()
	}
	big, small := pack(17<<20), pack(10)
	const logs = "/api/v1/otlp/v1/logs"
	for _, tc := range []struct {
		name, path, key, encoding string
		body                      []byte
		want                      int
	}{
		{"sign-in does not decompress", "/api/v1/auth/login", "", "gzip", big, 415},
		{"nor any other encoding", "/api/v1/auth/login", "", "br", small, 415},
		{"nor an agent sync", "/api/v1/agents/enroll", "", "gzip", small, 415},
		{"no key, not read", logs, "", "gzip", big, 401},
		{"over the limit", logs, apiKey, "gzip", big, 413},
		{"gzip inside gzip", logs, apiKey, "gzip, gzip", small, 415},
		{"plain body still accepted", logs, apiKey, "", nil, 200},
	} {
		if got := postRaw(t, ts, tc.path, tc.key, tc.encoding, tc.body); got != tc.want {
			t.Errorf("%s: status %d, want %d", tc.name, got, tc.want)
		}
	}
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }

// OTLP senders resend after a 503 and drop the payload after a 500.
func TestOTLPStoreFailureAsksToResend(t *testing.T) {
	ts := setupTestServer(t)
	_, apiKey := seedLogService(t, "busy", "Busy")
	body, _ := proto.Marshal(&collectorlogspb.ExportLogsServiceRequest{ResourceLogs: []*logspb.ResourceLogs{{
		ScopeLogs: []*logspb.ScopeLogs{{LogRecords: []*logspb.LogRecord{{Body: stringValue("line")}}}},
	}}})
	if _, err := database.DB.Exec(`PRAGMA query_only = 1`); err != nil {
		t.Fatal(err)
	}
	defer database.DB.Exec(`PRAGMA query_only = 0`)
	if got := postRaw(t, ts, "/api/v1/otlp/v1/logs", apiKey, "", body); got != 503 {
		t.Errorf("status %d, want 503", got)
	}
}
