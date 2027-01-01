package dbstatus

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	collectorlogs "go.opentelemetry.io/proto/otlp/collector/logs/v1"
	collectormetrics "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	"google.golang.org/protobuf/encoding/protojson"
)

func attributes(list []*commonpb.KeyValue) map[string]any {
	out := map[string]any{}
	for _, a := range list {
		switch v := a.GetValue().GetValue().(type) {
		case *commonpb.AnyValue_StringValue:
			out[a.Key] = v.StringValue
		case *commonpb.AnyValue_IntValue:
			out[a.Key] = v.IntValue
		case *commonpb.AnyValue_DoubleValue:
			out[a.Key] = v.DoubleValue
		}
	}
	return out
}

// recorded is one export of metrics and one of events of a real database (otelcol-contrib 0.167.0).
func recorded(t *testing.T, kind string) (points []Point, events []Event) {
	t.Helper()
	raw, err := os.ReadFile("testdata/" + kind + ".json")
	if err != nil {
		t.Fatal(err)
	}
	var file struct{ Metrics, Logs json.RawMessage }
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	var metrics collectormetrics.ExportMetricsServiceRequest
	if err := protojson.Unmarshal(file.Metrics, &metrics); err != nil {
		t.Fatal(err)
	}
	for _, r := range metrics.ResourceMetrics {
		for _, s := range r.ScopeMetrics {
			for _, m := range s.Metrics {
				list := m.GetGauge().GetDataPoints()
				if m.GetSum() != nil {
					list = m.GetSum().DataPoints
				}
				for _, p := range list {
					points = append(points, Point{m.Name, attributes(p.Attributes), p.GetAsDouble() + float64(p.GetAsInt()), time.Unix(0, int64(p.TimeUnixNano)).UTC()})
				}
			}
		}
	}
	var logs collectorlogs.ExportLogsServiceRequest
	if string(file.Logs) != "null" {
		if err := protojson.Unmarshal(file.Logs, &logs); err != nil {
			t.Fatal(err)
		}
	}
	for _, r := range logs.ResourceLogs {
		for _, s := range r.ScopeLogs {
			for _, l := range s.LogRecords {
				events = append(events, Event{l.EventName, attributes(l.Attributes), time.Unix(0, int64(l.TimeUnixNano)).UTC()})
			}
		}
	}
	return points, events
}

// The values of a new receiver version must still be found under their names.
func TestReadsEveryKind(t *testing.T) {
	for kind, want := range map[string]struct{ values, operation, query, block string }{
		MySQL: {"queries=1.932e+05 exec_ms=9.505e+05 connections=15 cache_hits=2.658e+06 cache_misses=1021 memory_bytes=2.753e+07 memory_limit=1.342e+08 uptime=506 blocked=0 longest_transaction=8 active_connections=4",
			"", "shop UPDATE t_user SET phone = phone + ? WHERE id = ? 4638 48984 4634 0", "212 idle=true <- 216 6s t_user"},
		MariaDB: {"max_connections=151 size_bytes=1.173e+07 deadlocks=14",
			"", "shop UPDATE t_user SET note = ? WHERE ID = ? 3 44001 3 0", ""},
		PostgreSQL: {"exec_ms=5.547e+05 connections=15 max_connections=100 cache_hits=2.305e+06 cache_misses=542 deadlocks=14 disk_read=4.44e+06",
			"", "shop UPDATE t_user SET note = ? WHERE id = ? 4 44000 - 4", "308 idle=true <- 309 6s t_user"},
		SQLServer: {"query_rate=137.3 connections=18 cache_hit_percent=100 deadlock_rate=0 memory_bytes=8.832e+08 blocked=7 longest_transaction=21",
			"", "shop UPDATE t_user set note = @1 WHERE id = @2 4 44001 - 4", "57 idle=true <- 59 6s, 56 6s behind 59, 51 6s behind 56, 52 4s behind 56 KEY: 5:72057594045726720 (8194443284a0)"},
		Redis: {"queries=3.748e+05 exec_ms=1.229e+04 connections=5 cache_hits=1.754e+05 cache_misses=60 keys=2e+04 memory_bytes=2.972e+06 memory_limit=0 uptime=483 waiting_clients=0 replicas=0 expired=0 evicted=0",
			"auth 655 6", "", ""},
		Oracle: {"queries=1.194e+05 response_ms=0.5704 connections=102 max_connections=322 cache_hit_percent=99.7 size_bytes=5.987e+08 deadlocks=1 memory_bytes=1.732e+09 active_connections=3 disk_read=3.383e+07",
			"", "FREEPDB1 UPDATE t_user SET note = ? WHERE id = ? 1 12999 - 1", "50 idle=false <- 216 12s T_USER"},
		MongoDB: {"queries=3.402e+05 exec_ms=7.381e+05 connections=189 max_connections=2.621e+04 cache_hits=8.988e+05 cache_misses=30 size_bytes=1.171e+06 memory_bytes=2.632e+08 uptime=493 blocked=0 active_connections=67 disk_read=6.881e+04",
			"", `shop {"find":"t_user","filter":{"$where":"?","_id":{"$lt":"?"}},"$db":"shop"} 1 12043 100 0`, ""},
		Elasticsearch: {"queries=1.873e+05 exec_ms=7059 connections=2 size_bytes=8.239e+05 memory_bytes=3.317e+08 memory_limit=1.074e+09",
			"index 20035 1021", "", ""},
	} {
		points, events := recorded(t, kind)
		samples, operations := Read(kind, points)
		if len(samples) != 1 {
			t.Errorf("%s: %d samples of one round", kind, len(samples))
			continue
		}
		var values []string
		for i, v := range samples[0].V {
			if v != nil {
				values = append(values, fmt.Sprintf("%s=%.4g", Columns[i], *v))
			}
		}
		if got := strings.Join(values, " "); got != want.values {
			t.Errorf("%s values\n got %s\nwant %s", kind, got, want.values)
		}
		operation, query, block := "", "", ""
		if len(operations) > 0 {
			operation = fmt.Sprintf("%s %.0f %.0f", operations[0].Name, operations[0].Calls, operations[0].Ms)
		}
		rows := func(n *int64) string {
			if n == nil {
				return "-"
			}
			return fmt.Sprint(*n)
		}
		if list := ReadQueries(kind, events); len(list) > 0 {
			q := list[0]
			query = fmt.Sprintf("%s %s %d %.0f %s %s", q.Database, q.Text, q.Calls, q.Ms, rows(q.Examined), rows(q.Returned))
		}
		if list := ReadBlocks(kind, events); len(list) > 0 {
			b := list[0]
			var waiters []string
			for _, w := range b.Waiters {
				text := fmt.Sprintf("%s %.0fs", w.ID, w.Seconds)
				if w.WaitsFor != "" {
					text += " behind " + w.WaitsFor
				}
				waiters = append(waiters, text)
			}
			block = fmt.Sprintf("%s idle=%t <- %s %s", b.Blocker.ID, b.Blocker.Idle, strings.Join(waiters, ", "), b.Table)
		}
		for _, c := range [][3]string{{"operation", operation, want.operation}, {"query", query, want.query}, {"block", block, want.block}} {
			if c[1] != c[2] {
				t.Errorf("%s %s\n got %s\nwant %s", kind, c[0], c[1], c[2])
			}
		}
	}
}

func TestReadQueriesLeavesOutWhatIsNotTheApps(t *testing.T) {
	top := func(database, user, text string, calls int64) Event {
		return Event{Name: "db.server.top_query", At: time.Unix(1000, 0), Attrs: map[string]any{"db.namespace": database, "postgresql.rolname": user, "db.query.text": text,
			"postgresql.queryid": text, "postgresql.calls": calls, "postgresql.total_exec_time": 1.0, "postgresql.query_plan": "SECRET"}}
	}
	got := ReadQueries(PostgreSQL, []Event{
		top("shop", "app", "SELECT 1", 2),
		top("shop", "admin", "SELECT 1", 3), // the same query of another user
		top("shop", "app", "SELECT 2", 0),
		top("shop", "everyup", "SELECT 3", 1), top("shop", "everyup_0b1c2d3e", "SELECT 3", 1),
		top("postgres", "otelcol-contrib", "SELECT 4", 1),
		top("rdsadmin", "rdsadmin", "SELECT 5", 1),
		top("shop", "app", "SELECT * FROM pg_stat_activity", 1),
		top("shop", "app", "select TYPE_NAME = v.TYPE_NAME from sys.spt_datatype_info_view v", 1), // the driver of SQL Server asks it
		top("shop", "app", strings.Repeat("가", 5000), 1),
	})
	if len(got) != 2 || got[0].Calls != 5 || got[0].Ms != 2000 || len([]rune(got[1].Text)) != maxQueryText {
		t.Fatalf("got %d queries: %.300v", len(got), got)
	}
	if strings.Contains(fmt.Sprint(got), "SECRET") {
		t.Fatal("the plan was kept")
	}
}

// An Oracle plan and a MongoDB comment have the values of a query in them. The collector drops them, and so does Web.
func TestValuesInPlansAndCommentsAreNotKept(t *testing.T) {
	const planted = "planted@example.com"
	for kind, attrs := range map[string]map[string]any{
		Oracle: {"db.query.text": "SELECT * FROM t_user WHERE email = ?", "oracledb.sql_id": "a1", "oracledb.executions": int64(1), "oracledb.elapsed_time": 1.0,
			"oracledb.query_plan": planted, "oracledb.sid": "1", "oracledb.blocking.blocker.sid": "2"},
		MongoDB: {"db.query.text": `{"find":"t_user","filter":{"email":"?"}}`, "mongodb.operation.duration": 1.0, "mongodb.operation.comment": planted, "mongodb.explain_plan.text": planted},
	} {
		events := []Event{{Name: "db.server.top_query", At: time.Unix(1000, 0), Attrs: attrs}, {Name: "db.server.query_sample", At: time.Unix(1000, 0), Attrs: attrs}}
		queries, blocks := ReadQueries(kind, events), ReadBlocks(kind, events)
		if kept := fmt.Sprintf("%+v %+v", queries, blocks); len(queries) != 1 || strings.Contains(kept, planted) {
			t.Errorf("%s keeps %s", kind, kept)
		}
	}
	own := []Event{{Name: "db.server.top_query", Attrs: map[string]any{"db.query.text": `{"dbStats":"?","$db":"shop"}`, "mongodb.operation.duration": 1.0}}}
	if got := ReadQueries(MongoDB, own); len(got) != 0 {
		t.Errorf("the collector's own work is in the list: %+v", got)
	}
}

func TestNodesOfAClusterAreOneDatabase(t *testing.T) {
	var points []Point
	for round := range 2 {
		for node := range 3 {
			at, name := time.Unix(int64(1000+30*round), 0), map[string]any{"operation": "query"}
			points = append(points, Point{"elasticsearch.node.operations.completed", name, float64(100*(round+1) + node), at},
				Point{"elasticsearch.node.operations.time", name, 10, at})
		}
	}
	samples, ops := Read(Elasticsearch, points)
	if len(samples) != 2 || *samples[1].V[Queries] != 603 || len(ops) != 1 || ops[0].Calls != 603 || ops[0].Ms != 30 {
		t.Errorf("samples %+v, operations %+v", samples, ops)
	}
}

func TestSinceTheStart(t *testing.T) {
	value := func(v float64) *float64 { return &v }
	stats := []QueryStat{{Calls: 50_000}, {Calls: 10_000}}
	for name, c := range map[string]struct {
		ran  *float64
		want bool
	}{
		"far more than ran":            {value(900), true},
		"what ran, measured at once":   {value(60_500), false},
		"half a minute apart":          {value(31_000), false},
		"the counter began again":      {value(-5), false},
		"the counter was not measured": {nil, true},
	} {
		if got := SinceTheStart(stats, c.ran); got != c.want {
			t.Errorf("%s: %v", name, got)
		}
	}
}

func TestReadBlocksOfOurOwnSQL(t *testing.T) {
	row := func(waiting, blocking, seconds string) Event {
		return Event{At: time.Unix(1000, 0), Attrs: map[string]any{"waiting_session": waiting, "waiting_user": "app", "waited_seconds": seconds,
			"blocking_session": blocking, "blocking_user": "batch", "blocking_idle": "1", "blocking_seconds": "90", "object": "shop.t_user"}}
	}
	got := ReadBlocks(MariaDB, []Event{row("3", "2", "4"), row("2", "1", "40"), row("8", "9", "1"), row("9", "8", "1")})
	if len(got) != 1 || got[0].Blocker.ID != "1" || !got[0].Blocker.Idle || got[0].Blocker.TransactionSeconds != 90 || got[0].WaiterCount != 2 ||
		got[0].Seconds != 40 || got[0].Waiters[1].WaitsFor != "2" {
		t.Fatalf("got %+v", got)
	}
}

func TestTrendsOverARestart(t *testing.T) {
	start := time.Unix(1000, 0)
	sample := func(i int, queries, ms, uptime, deadlocks float64) Sample {
		s := Sample{At: start.Add(time.Duration(i) * 30 * time.Second)}
		s.V[Queries], s.V[ExecMs], s.V[Uptime], s.V[Deadlocks] = &queries, &ms, &uptime, &deadlocks
		return s
	}
	points := Trends([]Sample{sample(0, 1e6, 5e6, 9e5, 7), sample(1, 1e6+300, 5e6+600, 9e5+30, 8),
		sample(2, 2e6, 1, 5, 9), // restarted, and already past the old count
		sample(3, 2e6+600, 601, 35, 9), sample(60, 3e6, 1e6, 1745, 9)})
	var got []string
	for _, p := range points {
		text := "-"
		if p.QueriesPerSecond != nil {
			text = fmt.Sprintf("%.0f/s %.0fms", *p.QueriesPerSecond, *p.ResponseMs)
		}
		got = append(got, text)
	}
	if want := "[- 10/s 2ms - 20/s 1ms -]"; fmt.Sprint(got) != want { // the last after a pause
		t.Fatalf("got %v, want %s", got, want)
	}
	if later := Since(slices.Clone(points), start.Add(time.Minute)); len(later) != 3 || *later[1].Deadlocks != 0 || *points[3].Deadlocks != 1 {
		t.Fatal("the deadlocks before the window count as the window's")
	}
	points = []Trend{{Deadlocks: points[1].Deadlocks}, {Deadlocks: points[3].Deadlocks}}
	CountEvents(points)
	if *points[0].Deadlocks != 1 || *points[1].Deadlocks != 0 {
		t.Fatal("deadlocks are not counted from point to point")
	}
}

func TestKindOfImage(t *testing.T) {
	for image, want := range map[string]string{"mysql:8.4": "mysql 8.4", "docker.io/library/postgres:17-alpine": "postgresql 17", "postgis/postgis:17-3.5": "postgresql ",
		"redis": "redis ", "valkey/valkey:8": "redis 8", "mcr.microsoft.com/mssql/server:2022-latest": "sqlserver ", "prometheuscommunity/postgres-exporter:v0.15": " ",
		"registry:5000/team/mariadb@sha256:aa": "mariadb ", "gvenzl/oracle-free:23": "oracle ", "phpmyadmin:5": " "} {
		kind, version := KindOfImage(image)
		if got := kind + " " + version; got != want {
			t.Errorf("%s: got %q, want %q", image, got, want)
		}
	}
}

// Our own SQL says below 0 for what it could not read, and names the table of a block only where the database does.
func TestReadsWhatOurOwnSQLSends(t *testing.T) {
	at := time.Now()
	samples, _ := Read(MySQL, []Point{{"db.size", nil, -1, at}, {"db.deadlocks", nil, 0, at}, {"db.replication.lag", nil, 7, at}, {"db.replication.running", nil, 0, at}})
	if len(samples) != 1 || samples[0].V[SizeBytes] != nil || *samples[0].V[Deadlocks] != 0 || *samples[0].V[ReplicationLag] != 7 || *samples[0].V[ReplicationRunning] != 0 {
		t.Errorf("samples %+v", samples)
	}
	blocks := ReadBlocks(MariaDB, []Event{{At: at, Attrs: map[string]any{"waiting_session": "9", "waiting_database": "shop", "blocking_session": "8", "object": "`shop`.`t_user`"}}})
	if len(blocks) != 1 || blocks[0].Table != "t_user" || blocks[0].Blocker.ID != "8" {
		t.Errorf("blocks %+v", blocks)
	}
	for query, want := range map[string]string{"UPDATE t_user SET a = ?": "t_user", "DELETE FROM shop.orders WHERE id = ?": "shop.orders", "insert into `orders` (a) values (?)": "orders", `UPDATE "public"."t_user" SET a = ?`: "public.t_user", "SELECT ?": ""} {
		if got := tableOf(query); got != want {
			t.Errorf("table of %q: %q, want %q", query, got, want)
		}
	}
}
