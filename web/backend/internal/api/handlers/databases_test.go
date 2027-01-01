package handlers_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"math"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/alerter"
	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/dbstatus"
	"github.com/aiturn/everyup/internal/inventory"
	"github.com/aiturn/everyup/internal/models"
	collectorlogs "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	collectormetrics "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
	"google.golang.org/protobuf/encoding/protojson"
)

// recordedDatabase is one real export of the kind, moved to at.
func recordedDatabase(t *testing.T, kind string, at time.Time) (*collectormetrics.ExportMetricsServiceRequest, *collectorlogs.ExportLogsServiceRequest) {
	t.Helper()
	raw, err := os.ReadFile("../../dbstatus/testdata/" + kind + ".json")
	if err != nil {
		t.Fatal(err)
	}
	var file struct{ Metrics, Logs json.RawMessage }
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	metrics, logs := &collectormetrics.ExportMetricsServiceRequest{}, &collectorlogs.ExportLogsServiceRequest{}
	if err := protojson.Unmarshal(file.Metrics, metrics); err != nil {
		t.Fatal(err)
	}
	if string(file.Logs) != "null" {
		if err := protojson.Unmarshal(file.Logs, logs); err != nil {
			t.Fatal(err)
		}
	}
	for _, r := range metrics.ResourceMetrics {
		for _, s := range r.ScopeMetrics {
			for _, m := range s.Metrics {
				for _, p := range append(m.GetGauge().GetDataPoints(), m.GetSum().GetDataPoints()...) {
					p.TimeUnixNano = uint64(at.UnixNano())
				}
			}
		}
	}
	for _, r := range logs.ResourceLogs {
		for _, s := range r.ScopeLogs {
			for _, l := range s.LogRecords {
				l.TimeUnixNano = uint64(at.UnixNano())
			}
		}
	}
	return metrics, logs
}

// grow adds n to a counter of the export.
func grow(metrics *collectormetrics.ExportMetricsServiceRequest, name string, n float64) {
	for _, r := range metrics.ResourceMetrics {
		for _, s := range r.ScopeMetrics {
			for _, m := range s.Metrics {
				if m.Name != name {
					continue
				}
				p := m.GetSum().DataPoints[0]
				if whole, ok := p.Value.(*metricspb.NumberDataPoint_AsInt); ok {
					whole.AsInt += int64(n)
				} else {
					p.Value = &metricspb.NumberDataPoint_AsDouble{AsDouble: p.GetAsDouble() + n}
				}
			}
		}
	}
}

func get[T any](t *testing.T, ts *testServer, auth []string, path string) (out T) {
	t.Helper()
	response, body := ts.doRequest(t, "GET", "/api/v1"+path, nil, auth...)
	if response.StatusCode != 200 {
		t.Fatalf("GET %s: %d %+v", path, response.StatusCode, body.Error)
	}
	if err := json.Unmarshal(body.Data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func create[T any](t *testing.T, ts *testServer, auth []string, path string, request map[string]any) (out T) {
	t.Helper()
	response, body := ts.doRequest(t, "POST", "/api/v1"+path, request, auth...)
	if response.StatusCode != 201 {
		t.Fatalf("POST %s: %d %+v", path, response.StatusCode, body.Error)
	}
	if err := json.Unmarshal(body.Data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

type trends struct {
	StepSeconds int
	Points      []dbstatus.Trend
}

func reasons(status models.DBStatus) (attention, missing []string) {
	for _, a := range status.Attention {
		attention = append(attention, a.Reason)
	}
	for _, m := range status.Missing {
		missing = append(missing, m.Value+":"+m.Reason)
	}
	return attention, missing
}

func TestDatabaseFromTheCollectorToTheScreen(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	host := create[models.InfrastructureResourceSetup](t, ts, auth, "/infrastructure-resources", map[string]any{"name": "shop-1"})
	other := create[models.InfrastructureResourceSetup](t, ts, auth, "/infrastructure-resources", map[string]any{"name": "shop-2"})
	db := create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": host.ServerID, "kind": "mysql"})
	if db.Name != "MySQL" || db.ID == "" {
		t.Fatalf("created %+v", db)
	}
	if status := get[[]models.DBStatus](t, ts, auth, "/databases?serverId="+host.ServerID); len(status) != 1 || status[0].Status != models.DBWaiting {
		t.Fatalf("before the first value: %+v", status)
	}

	path := "/api/v1/otlp/databases/" + db.ID + "/v1/"
	now := time.Now()
	metrics, logs := recordedDatabase(t, "mysql", now.Add(-30*time.Second))
	for key, want := range map[string]int{other.ApiKey: 403, "everyup_unknown": 401, host.ApiKey: 200} {
		if status := postOTLPStatus(t, ts, path+"metrics", key, metrics); status != want {
			t.Fatalf("metrics with key %.12s: %d, want %d", key, status, want)
		}
		if status := postOTLPStatus(t, ts, path+"logs", key, logs); status != want {
			t.Fatalf("logs with key %.12s: %d, want %d", key, status, want)
		}
	}
	if status := postOTLPStatus(t, ts, "/api/v1/otlp/databases/none/v1/metrics", host.ApiKey, metrics); status != 403 {
		t.Fatalf("unknown database: %d", status)
	}
	metrics, _ = recordedDatabase(t, "mysql", now)
	grow(metrics, "mysql.query.count", 300)
	grow(metrics, "mysql.query.execution.time", 0.6)
	postOTLPStatus(t, ts, path+"metrics", host.ApiKey, metrics)
	postOTLPStatus(t, ts, path+"metrics", host.ApiKey, extraMetric(now, "db.connections.max", 16))
	version := extraMetric(now, "db.query_stats", 1)
	version.ResourceMetrics[0].ScopeMetrics[0].Metrics[0].GetGauge().DataPoints[0].Attributes = []*commonpb.KeyValue{{Key: dbstatus.PointVersion, Value: stringValue("8.4.14")}}
	postOTLPStatus(t, ts, path+"logs", host.ApiKey, logs)       // sent twice
	postOTLPStatus(t, ts, path+"metrics", host.ApiKey, version) // after an upgrade that the receiver did not notice

	status := get[models.DBStatus](t, ts, auth, "/databases/"+db.ID)
	attention, missing := reasons(status)
	if status.Status != models.DBCollecting || status.Version != "8.4.14" || *status.Now.QueriesPerSecond != 10 || math.Round(*status.Now.ResponseMs*1000) != 2000 || *status.Now.MaxConnections != 16 {
		t.Fatalf("status: %+v now %+v", status, status.Now)
	}
	if fmt.Sprint(attention) != "[connections]" || fmt.Sprint(missing) != "[diskReadBytesPerSecond:notReceived sizeBytes:notReceived deadlocks:notReceived replicationLagSeconds:noReplication]" {
		t.Fatalf("attention %v, missing %v", attention, missing)
	}

	if got := get[trends](t, ts, auth, "/databases/"+db.ID+"/trends?range=1h"); got.StepSeconds != 60 || len(got.Points) == 0 || *got.Points[len(got.Points)-1].QueriesPerSecond != 10 {
		t.Fatalf("trends: %+v", got)
	}
	// What is older than the samples comes from the hours, which are not counted yet.
	if got := get[trends](t, ts, auth, "/databases/"+db.ID+"/trends?range=90d"); got.StepSeconds < 3600 || len(got.Points) != 0 {
		t.Fatalf("long trends: %+v", got)
	}
	for sort, first := range map[string]string{"time": "UPDATE t_user SET phone = phone + ? WHERE id = ?", "avg": "UPDATE t_user SET note = ? WHERE id = ?", "calls": "SELECT id, NAME, email FROM t_user WHERE id = ?"} {
		list := get[models.DBQueryList](t, ts, auth, "/databases/"+db.ID+"/queries?range=1h&sort="+sort)
		if list.Total != 5 || list.Queries[0].Text != first {
			t.Fatalf("sorted by %s: %d queries, first %q", sort, list.Total, list.Queries[0].Text)
		}
		if q := list.Queries[0]; sort == "time" && (q.Calls != 4638 || q.Database != "shop" || q.SharePercent < 38 || q.SharePercent > 39 || len(q.Trend) != 1 || *q.RowsExamined < 0.99 || *q.RowsReturned != 0) {
			t.Fatalf("first query: %+v", q)
		}
		one := get[struct{ Query *models.DBQuery }](t, ts, auth, fmt.Sprintf("/databases/%s/queries/%d?range=7d", db.ID, list.Queries[0].ID))
		if one.Query == nil || one.Query.Text != first || one.Query.SharePercent != list.Queries[0].SharePercent {
			t.Fatalf("one query: %+v", one.Query)
		}
	}
	blocks := get[[]models.DBBlock](t, ts, auth, "/databases/"+db.ID+"/blocks")
	if len(blocks) != 2 || !blocks[0].Active || !blocks[1].Blocker.Idle || blocks[1].Waiters[0].ID != "216" || blocks[1].Table != "t_user" {
		t.Fatalf("blocks: %+v", blocks)
	}

	// None of it is an app, a metric or a log line.
	for table, want := range map[string]int{"observed_services": 0, "otel_metric_series": 0, "logs": 0, "signal_receipts": 0} {
		var n int
		if err := database.DB.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&n); err != nil || n != want {
			t.Errorf("%s has %d rows (%v)", table, n, err)
		}
	}

	// It stopped, while the server's other values keep arriving.
	exec := func(statement string, args ...any) {
		t.Helper()
		if _, err := database.DB.Exec(statement, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE db_instances SET last_at = ?`, now.Add(-10*time.Minute).Unix())
	for seen, want := range map[time.Time]string{now: models.DBUnreachable, now.Add(-10 * time.Minute): models.DBCollectorSilent} {
		exec(`UPDATE hosts SET last_seen_at = ?`, seen)
		if attention, _ := reasons(get[models.DBStatus](t, ts, auth, "/databases/"+db.ID)); fmt.Sprint(attention) != "["+want+"]" {
			t.Errorf("silent database: %v, want %s", attention, want)
		}
	}

	// It moves with its server, and goes with it.
	target := create[models.Server](t, ts, auth, "/servers", map[string]any{"name": "merged"})
	if response, body := ts.doRequest(t, "POST", "/api/v1/servers/"+host.ServerID+"/merge", map[string]any{"targetServerId": target.ID}, auth...); response.StatusCode != 200 {
		t.Fatalf("merge: %+v", body.Error)
	}
	if list := get[[]models.DBStatus](t, ts, auth, "/databases?serverId="+target.ID); len(list) != 1 {
		t.Fatalf("after the merge: %+v", list)
	}
	ts.doRequest(t, "DELETE", "/api/v1/servers/"+target.ID, nil, auth...)
	for _, table := range []string{"db_instances", "db_samples", "db_queries", "db_query_stats", "db_query_slots", "db_blocks"} {
		var n int
		if err := database.DB.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&n); err != nil || n != 0 {
			t.Errorf("%s has %d rows after the server was deleted (%v)", table, n, err)
		}
	}
}

func extraMetric(at time.Time, name string, value float64, resource ...string) *collectormetrics.ExportMetricsServiceRequest {
	r := &metricspb.ResourceMetrics{Resource: &resourcepb.Resource{}, ScopeMetrics: []*metricspb.ScopeMetrics{{Metrics: []*metricspb.Metric{
		{Name: name, Data: &metricspb.Metric_Gauge{Gauge: &metricspb.Gauge{DataPoints: []*metricspb.NumberDataPoint{
			{TimeUnixNano: uint64(at.UnixNano()), Value: &metricspb.NumberDataPoint_AsDouble{AsDouble: value}}}}}}}}}}
	for i := 0; i < len(resource); i += 2 {
		r.Resource.Attributes = append(r.Resource.Attributes, &commonpb.KeyValue{Key: resource[i], Value: stringValue(resource[i+1])})
	}
	return &collectormetrics.ExportMetricsServiceRequest{ResourceMetrics: []*metricspb.ResourceMetrics{r}}
}

// A rule about databases, from the form to the screen of the outage, until its database is gone.
func TestDatabaseAlertRule(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	host := create[models.InfrastructureResourceSetup](t, ts, auth, "/infrastructure-resources", map[string]any{"name": "shop-1"})
	db := create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": host.ServerID, "kind": "mysql"})
	rule := func(more map[string]any) map[string]any {
		body := map[string]any{"name": "r", "type": "resource", "metric": "db_attention", "duration": 1, "severity": "warning"}
		maps.Copy(body, more)
		return body
	}
	for name, body := range map[string]map[string]any{
		"another type":     rule(map[string]any{"type": "service"}),
		"unknown database": rule(map[string]any{"serviceId": "none"}),
		"repeats of cpu":   rule(map[string]any{"metric": "cpu", "repeatInterval": 600}),
	} {
		if resp, _ := ts.doRequest(t, "POST", "/api/v1/alert-rules", body, auth...); resp.StatusCode != 400 {
			t.Errorf("%s: %d", name, resp.StatusCode)
		}
	}
	one := create[models.AlertRule](t, ts, auth, "/alert-rules", rule(map[string]any{"serviceId": db.ID, "repeatInterval": 600}))
	server := create[models.AlertRule](t, ts, auth, "/alert-rules", rule(map[string]any{"agentId": host.ServerID}))

	metrics, logs := recordedDatabase(t, "mysql", time.Now().Add(-10*time.Second))
	path := "/api/v1/otlp/databases/" + db.ID + "/v1/"
	postOTLPStatus(t, ts, path+"metrics", host.ApiKey, metrics)
	postOTLPStatus(t, ts, path+"logs", host.ApiKey, logs)
	if _, err := database.DB.Exec(`UPDATE db_blocks SET seconds = 186, detail = json_set(detail, '$.blocker.user', 'batch')`); err != nil {
		t.Fatal(err)
	}
	status, err := database.NewDBInstanceRepository().Status(db.ID)
	if err != nil || len(status.Attention) == 0 || status.Attention[0].Reason != models.DBBlockedQueries || status.Attention[0].Blocker != "batch" {
		t.Fatalf("status %+v, %v", status, err)
	}
	evaluator := alerter.NewDBEvaluator(alerter.NewManager())
	evaluator.EvaluateAll(time.Now().Add(-time.Minute))
	evaluator.EvaluateAll(time.Now())
	var opened string
	if err := database.DB.QueryRow(`SELECT 'b-' || id FROM alert_breaches WHERE rule_id = ?`, one.ID).Scan(&opened); err != nil {
		t.Fatal(err)
	}
	in := get[struct{ TargetID, TargetName, TargetPath, ServerName, Message, Metric string }](t, ts, auth, "/incidents/"+opened)
	if in.TargetID != db.ID || in.TargetName != db.Name || in.ServerName != "shop-1" || in.TargetPath != "/servers/"+host.ServerID+"/databases?db="+db.ID ||
		in.Metric != "db_attention" || !strings.HasPrefix(in.Message, "막힌 쿼리 ") || !strings.Contains(in.Message, "batch") {
		t.Errorf("outage %+v", in)
	}
	if line := get[[]models.TimelineIncident](t, ts, auth, "/incidents/timeline"); len(line) != 2 || line[0].TargetName != "shop-1 / "+db.Name {
		t.Errorf("timeline %+v", line)
	}

	// Disconnecting the server's infrastructure is not about its databases. The rules follow the server.
	target := create[models.Server](t, ts, auth, "/servers", map[string]any{"name": "merged"})
	if resp, body := ts.doRequest(t, "POST", "/api/v1/servers/"+host.ServerID+"/merge", map[string]any{"targetServerId": target.ID}, auth...); resp.StatusCode != 200 {
		t.Fatalf("merge: %+v", body.Error)
	}
	if moved, err := database.NewAlertRuleRepository().GetByID(server.ID); err != nil || *moved.AgentID != target.ID {
		t.Errorf("rule after the merge %+v, %v", moved, err)
	}
	if err := database.NewInfrastructureResourceRepository().Delete(host.ID); err != nil {
		t.Fatal(err)
	}
	left := func() (n int) {
		database.DB.QueryRow(`SELECT COUNT(*) FROM alert_rules WHERE id IN (?, ?)`, one.ID, server.ID).Scan(&n)
		return n
	}
	if left() != 2 {
		t.Errorf("%d rules left without the infrastructure", left())
	}
	if resp, body := ts.doRequest(t, "DELETE", "/api/v1/servers/"+target.ID, nil, auth...); resp.StatusCode >= 300 || left() != 0 {
		t.Errorf("server deleted: %d %+v, %d rules left", resp.StatusCode, body, left())
	}
}

func TestDatabaseManagement(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	server := create[models.Server](t, ts, auth, "/servers", map[string]any{"name": "shop"})
	for _, request := range []map[string]any{
		{"kind": "mysql"}, {"serverId": "none", "kind": "mysql"}, {"serverId": server.ID, "kind": "dbase"},
		{"serverId": server.ID, "kind": "mysql", "address": "user:pw@db:3306"}, {"serverId": server.ID, "kind": "mysql", "name": strings.Repeat("a", 201)},
	} {
		if response, _ := ts.doRequest(t, "POST", "/api/v1/databases", request, auth...); response.StatusCode != 400 {
			t.Errorf("%v: %d, want 400", request, response.StatusCode)
		}
	}
	db := create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": server.ID, "kind": "postgresql", "name": "orders", "address": "10.0.0.5:5432"})
	if second := create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": server.ID, "kind": "postgresql"}); second.Name != "PostgreSQL" {
		t.Errorf("name %q", second.Name)
	}
	if third := create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": server.ID, "kind": "postgresql"}); third.Name != "PostgreSQL 2" {
		t.Errorf("name %q", third.Name)
	}
	if response, _ := ts.doRequest(t, "PUT", "/api/v1/databases/"+db.ID, map[string]any{"name": "postgresql"}, auth...); response.StatusCode != 400 {
		t.Errorf("a taken name: %d", response.StatusCode)
	}
	if response, _ := ts.doRequest(t, "PUT", "/api/v1/databases/"+db.ID, map[string]any{"name": "orders-main"}, auth...); response.StatusCode != 200 {
		t.Errorf("rename: %d", response.StatusCode)
	}
	if got := get[models.DBStatus](t, ts, auth, "/databases/"+db.ID); got.Name != "orders-main" || got.Address != "10.0.0.5:5432" {
		t.Errorf("after the rename: %+v", got)
	}
	if response, _ := ts.doRequest(t, "DELETE", "/api/v1/databases/"+db.ID, nil, auth...); response.StatusCode != 204 {
		t.Errorf("delete: %d", response.StatusCode)
	}
	for _, path := range []string{"", "/trends", "/queries", "/blocks"} {
		if response, _ := ts.doRequest(t, "GET", "/api/v1/databases/"+db.ID+path, nil, auth...); response.StatusCode != 404 {
			t.Errorf("deleted%s: %d", path, response.StatusCode)
		}
	}
	for i := 3; i <= 20; i++ {
		create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": server.ID, "kind": "redis"})
	}
	if response, _ := ts.doRequest(t, "POST", "/api/v1/databases", map[string]any{"serverId": server.ID, "kind": "redis"}, auth...); response.StatusCode != 400 {
		t.Errorf("one more than allowed: %d", response.StatusCode)
	}
	var actions int
	if err := database.DB.QueryRow(`SELECT COUNT(*) FROM audit_events WHERE action IN ('db.create', 'db.update', 'db.delete')`).Scan(&actions); err != nil || actions != 23 {
		t.Errorf("%d audit rows (%v)", actions, err)
	}
}

func TestDatabaseStatisticsOfTheReceivers(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	host := create[models.InfrastructureResourceSetup](t, ts, auth, "/infrastructure-resources", map[string]any{"name": "shop-1"})
	add := func(kind string) (id string, send func(kind string, at time.Time, change func(*collectormetrics.ExportMetricsServiceRequest, *collectorlogs.ExportLogsServiceRequest))) {
		id = create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": host.ServerID, "kind": kind}).ID
		return id, func(kind string, at time.Time, change func(*collectormetrics.ExportMetricsServiceRequest, *collectorlogs.ExportLogsServiceRequest)) {
			metrics, logs := recordedDatabase(t, kind, at)
			if change != nil {
				change(metrics, logs)
			}
			for path, status := range map[string]int{"metrics": postOTLPStatus(t, ts, "/api/v1/otlp/databases/"+id+"/v1/metrics", host.ApiKey, metrics),
				"logs": postOTLPStatus(t, ts, "/api/v1/otlp/databases/"+id+"/v1/logs", host.ApiKey, logs)} {
				if status != 200 {
					t.Fatalf("%s %s: %d", kind, path, status)
				}
			}
		}
	}
	queries := func(id string) models.DBQueryList {
		return get[models.DBQueryList](t, ts, auth, "/databases/"+id+"/queries?range=1h")
	}
	now := time.Now()

	// PostgreSQL's receiver first sends the totals since the statistics began: again after every start.
	id, send := add("postgresql")
	run := func(run string) func(*collectormetrics.ExportMetricsServiceRequest, *collectorlogs.ExportLogsServiceRequest) {
		return func(_ *collectormetrics.ExportMetricsServiceRequest, logs *collectorlogs.ExportLogsServiceRequest) {
			logs.ResourceLogs[0].Resource.Attributes = append(logs.ResourceLogs[0].Resource.Attributes, &commonpb.KeyValue{Key: dbstatus.RunAttribute, Value: stringValue(run)})
		}
	}
	for i, step := range []struct {
		run   string
		calls int64
	}{{"a", 0}, {"a", 4}, {"b", 4}, {"b", 8}} {
		send("postgresql", now.Add(time.Duration(i-4)*time.Minute), run(step.run))
		calls := int64(0)
		if list := queries(id); len(list.Queries) > 0 {
			calls = list.Queries[0].Calls
		}
		if calls != step.calls {
			t.Errorf("export %d of run %s: %d calls, want %d", i, step.run, calls, step.calls)
		}
	}
	if _, missing := reasons(get[models.DBStatus](t, ts, auth, "/databases/"+id)); !slices.Contains(missing, "queries:"+models.DBPgStatStatementsOff) || !slices.Contains(missing, "memoryBytes:"+models.DBNotProvided) {
		t.Errorf("missing: %v", missing)
	}

	// Redis sends counters of its commands.
	id, send = add("redis")
	send("redis", now.Add(-2*time.Minute), nil)
	send("redis", now.Add(-time.Minute), func(metrics *collectormetrics.ExportMetricsServiceRequest, _ *collectorlogs.ExportLogsServiceRequest) {
		grow(metrics, "redis.cmd.calls", 120)
		grow(metrics, "redis.cmd.usec", 6000)
	})
	if list := queries(id); len(list.Queries) != 1 || list.Queries[0].Text != "auth" || list.Queries[0].Calls != 120 || math.Round(list.Queries[0].AvgMs*1000) != 50 {
		t.Errorf("commands: %+v", list.Queries)
	}

	// MariaDB says what it is, and has its statistics off by default.
	id, send = add("mysql")
	send("mariadb", now, func(metrics *collectormetrics.ExportMetricsServiceRequest, _ *collectorlogs.ExportLogsServiceRequest) {
		metrics.ResourceMetrics = append(metrics.ResourceMetrics, extraMetric(now, "db.query_stats", 0, "db.system.name", "mariadb", "db.system.version", "11.8.10").ResourceMetrics...)
	})
	status := get[models.DBStatus](t, ts, auth, "/databases/"+id)
	if _, missing := reasons(status); status.Kind != "mariadb" || status.Version != "11.8.10" || !slices.Contains(missing, "responseMs:"+models.DBPerformanceSchemaOff) {
		t.Errorf("mariadb: %+v", status)
	}
}

func TestDatabasesFoundOnAServer(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	// The server's own list, as its script sends it.
	report := func(name, body string) string {
		t.Helper()
		host := create[models.InfrastructureResourceSetup](t, ts, auth, "/infrastructure-resources", map[string]any{"name": name})
		items, digest, err := inventory.Parse([]byte(body))
		if err != nil {
			t.Fatal(err)
		}
		if err := database.NewInventoryRepository().Replace("", host.ID, items, digest); err != nil {
			t.Fatal(err)
		}
		return host.ServerID
	}
	found := func(server string) string {
		t.Helper()
		return fmt.Sprint(get[[]models.FoundDB](t, ts, auth, "/databases/found?serverId="+server))
	}
	linux := report("shop-1", "os\tUbuntu\t24.04.3\npackage\tmysql-server-8.0\t8.0.44\npackage\tmysql-client-8.0\t8.0.44\npackage\tvalkey-server\t8.1\npackage\tnginx\t1.28\n")
	if got := found(linux); got != "[{mysql MySQL 8.0.44 } {redis Redis 8.1 }]" {
		t.Fatalf("found %v", got)
	}
	create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": linux, "kind": "mysql", "address": "127.0.0.1:3306"})
	create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": linux, "kind": "redis", "address": "cache.internal:6379"})
	if got := found(linux); got != "[{redis Redis 8.1 }]" {
		t.Fatalf("found after connecting %v", got)
	}

	windows := report("shop-2", "os\tWindows Server 2025 Datacenter\t10.0.26100.7462\nprogram\tsqlserver\t16.0.1000.6\npackage\tMySQL Server 8.4\t8.4.13\npackage\tMariaDB 13.1 (x64)\t13.1.2.0\n"+
		"package\tPostgreSQL 17\t17.12-4\npackage\tMicrosoft ODBC Driver 17 for SQL Server\t17.10.6.1\npackage\tMicrosoft SQL Server Management Studio - 20.2\t20.2.30.0\n")
	if got := found(windows); got != "[{mariadb MariaDB 13.1.2.0 } {mysql MySQL 8.4.13 } {postgresql PostgreSQL 17.12-4 } {sqlserver SQL Server 16.0.1000.6 }]" {
		t.Fatalf("found on Windows %v", got)
	}
	for server, system := range map[string]string{linux: "linux", windows: "windows"} {
		d := create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": server, "kind": "sqlserver"})
		if read := get[models.DBStatus](t, ts, auth, "/databases/"+d.ID).OS; d.OS != system || read != system {
			t.Errorf("the system of a %s server: %q, then %q", system, d.OS, read)
		}
	}
}

// The Docker Collector says with each sync why it cannot read a database, and hears which ones are left.
func TestDatabaseInContainer(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]any{"name": "shop"}, auth...)
	agentID := decodeData[struct{ ID string }](t, created.Data).ID
	_, rotated := ts.doRequest(t, "POST", "/api/v1/agents/"+agentID+"/rotate-key", nil, auth...)
	key := decodeData[struct{ ApiKey string }](t, rotated.Data).ApiKey
	var serverID string
	if err := database.DB.QueryRow(`SELECT server_id FROM agents WHERE id = ?`, agentID).Scan(&serverID); err != nil {
		t.Fatal(err)
	}
	db := create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": serverID, "kind": "mysql", "container": "shop:db"})
	other := create[models.Server](t, ts, auth, "/servers", map[string]any{"name": "other"})
	foreign := create[models.DBInstance](t, ts, auth, "/databases", map[string]any{"serverId": other.ID, "kind": "mysql"})

	sync := func(databases ...map[string]any) string {
		t.Helper()
		data, _ := json.Marshal(map[string]any{"observedAt": time.Now(), "databases": databases})
		request := httptest.NewRequest("POST", "/api/v1/agents/"+agentID+"/services", bytes.NewReader(data))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", "Bearer "+key)
		response, err := ts.App.Test(request, -1)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		body, _ := io.ReadAll(response.Body)
		return string(body)
	}
	problem := func(id string) string {
		t.Helper()
		status := get[models.DBStatus](t, ts, auth, "/databases/"+id)
		if len(status.Attention) == 0 {
			return ""
		}
		return status.Attention[0].Reason + " " + status.Attention[0].Problem
	}
	if got := sync(map[string]any{"id": db.ID, "problem": "password"}, map[string]any{"id": foreign.ID, "problem": "password"}); got != `{"databases":["`+db.ID+`"]}` {
		t.Fatalf("answer: %s", got)
	}
	if got := problem(db.ID) + problem(foreign.ID); got != "unreachable password" {
		t.Errorf("before the first values: %q", got)
	}
	sync(map[string]any{"id": db.ID, "problem": "Access denied for 'x'"})
	if got := problem(db.ID); got != "unreachable other" {
		t.Errorf("an unknown problem: %q", got)
	}
	sync(map[string]any{"id": db.ID, "problem": ""})
	if got := problem(db.ID); got != "" {
		t.Errorf("after it works again: %q", got)
	}

	sync(map[string]any{"id": db.ID, "problem": "stopped"})
	postOTLPStatus(t, ts, "/api/v1/otlp/databases/"+db.ID+"/v1/metrics", key, extraMetric(time.Now(), "db.connections.max", 16))
	if _, err := database.DB.Exec(`UPDATE db_instances SET last_at = ?`, time.Now().Add(-10*time.Minute).Unix()); err != nil {
		t.Fatal(err)
	}
	if got := problem(db.ID); got != "unreachable stopped" {
		t.Errorf("silent: %q", got)
	}

	ts.doRequest(t, "DELETE", "/api/v1/databases/"+db.ID, nil, auth...)
	if got := sync(); got != `{"databases":[]}` {
		t.Errorf("after it was deleted: %s", got)
	}
}
