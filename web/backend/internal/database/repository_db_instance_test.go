package database

import (
	"context"
	"database/sql"
	"fmt"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/dbstatus"
	"github.com/aiturn/everyup/internal/models"
)

// What is beyond the limits is added up, a window of more than a day is made of slots with the same
// totals, and the nightly cleanup leaves no more than it should.
func TestDBQueriesOverTimeAndBeyondTheLimits(t *testing.T) {
	if err := Connect(t.TempDir() + "/test.db"); err != nil {
		t.Fatal(err)
	}
	defer Close()
	now := time.Now().Truncate(time.Second)
	if _, err := DB.Exec(`INSERT INTO servers (id, name, created_at, updated_at) VALUES ('s', 's', ?, ?)`, now, now); err != nil {
		t.Fatal(err)
	}
	r := NewDBInstanceRepository()
	if err := r.Create(&models.DBInstance{ID: "d", ServerID: "s", Kind: dbstatus.PostgreSQL, Name: "d", CreatedAt: now, UpdatedAt: now}); err != nil {
		t.Fatal(err)
	}
	var num int64
	if err := DB.QueryRow(`SELECT num FROM db_instances`).Scan(&num); err != nil {
		t.Fatal(err)
	}
	store := func(at time.Time, first, count int) {
		t.Helper()
		bytes := int64(8192)
		var stats []dbstatus.QueryStat
		for i := first; i < first+count; i++ {
			stats = append(stats, dbstatus.QueryStat{At: at, Key: fmt.Sprint(i), Text: fmt.Sprint("SELECT ", i), Calls: 1, Ms: 10, Bytes: &bytes})
		}
		if err := Transaction(func(tx *sql.Tx) error { return storeDBQueries(tx, num, stats, at) }); err != nil {
			t.Fatal(err)
		}
	}
	hour := now.Add(-3 * time.Hour).Truncate(time.Hour)
	store(now.AddDate(0, 0, -15), 0, 5)
	store(now.AddDate(0, 0, -3), 0, 5)
	store(hour, 0, 5)
	store(hour, 0, 5) // sent twice
	store(hour.Add(time.Minute), 0, 5)
	store(hour.Add(time.Hour), 0, dbQueryKinds+20)

	day, err := r.Queries("d", now.Add(-24*time.Hour), now, 30*time.Minute, "calls", 5, 0)
	if err != nil {
		t.Fatal(err)
	}
	first := day.Queries[0]
	if day.Total != dbQueryKinds || day.Other == nil || day.Other.Calls != 20 || first.Calls != 3 || *first.BytesRead != 8192 || len(first.Trend) != 2 || first.FirstSeenAt != nil {
		t.Fatalf("a day: %d queries, other %+v, first %+v", day.Total, day.Other, first)
	}
	last, err := r.Queries("d", now.Add(-24*time.Hour), now, 30*time.Minute, "time", 1, int64(dbQueryKinds))
	if err != nil || len(last.Queries) != 1 || last.Queries[0].FirstSeenAt == nil || !last.Queries[0].FirstSeenAt.Equal(hour.Add(time.Hour)) {
		t.Fatalf("a query that is new: %+v %v", last, err)
	}
	week, err := r.Queries("d", now.AddDate(0, 0, -7), now, 3*time.Hour, "calls", 5, 0)
	if err != nil {
		t.Fatal(err)
	}
	// 5 queries ran before the slot with all of them, which keeps 150 and the rest in one.
	if week.Total != dbSlotQueryKinds || week.Other == nil || week.Other.Calls != dbQueryKinds+20-dbSlotQueryKinds || week.Queries[0].Calls != 4 {
		t.Fatalf("a week: %d queries, other %+v, first %+v", week.Total, week.Other, week.Queries[0])
	}

	if _, err := r.DeleteBefore(context.Background(), now.AddDate(0, 0, -14)); err != nil {
		t.Fatal(err)
	}
	for table, want := range map[string]time.Time{"db_query_stats": hour, "db_query_slots": now.AddDate(0, 0, -3).Truncate(dbSlot)} {
		var oldest int64
		if err := DB.QueryRow(`SELECT MIN(at) FROM ` + table).Scan(&oldest); err != nil || oldest != want.Unix() {
			t.Errorf("%s begins at %v after the cleanup, want %v (%v)", table, time.Unix(oldest, 0), want, err)
		}
	}
}

// A collector on Windows has no run id. Right after its start it sends the totals of years, which are no spike.
func TestDBTotalsOfANewCollectorAreNotStored(t *testing.T) {
	if err := Connect(t.TempDir() + "/test.db"); err != nil {
		t.Fatal(err)
	}
	defer Close()
	now := time.Now().Truncate(time.Second)
	if _, err := DB.Exec(`INSERT INTO servers (id, name, created_at, updated_at) VALUES ('s', 's', ?, ?)`, now, now); err != nil {
		t.Fatal(err)
	}
	r := NewDBInstanceRepository()
	if err := r.Create(&models.DBInstance{ID: "d", ServerID: "s", Kind: dbstatus.PostgreSQL, Name: "d", CreatedAt: now, UpdatedAt: now}); err != nil {
		t.Fatal(err)
	}
	export := func(ago time.Duration, counter float64, calls int64) {
		t.Helper()
		at := now.Add(-ago)
		if err := r.Store("d", &DBReport{Kind: dbstatus.PostgreSQL, Points: []dbstatus.Point{{Name: "db.queries", Value: counter, At: at}}}); err != nil {
			t.Fatal(err)
		}
		if err := r.Store("d", &DBReport{Kind: dbstatus.PostgreSQL, Events: []dbstatus.Event{{Name: "db.server.top_query", At: at, Attrs: map[string]any{
			"db.query.text": "SELECT 1", "postgresql.queryid": "1", "postgresql.calls": calls, "postgresql.total_exec_time": 1.0}}}}); err != nil {
			t.Fatal(err)
		}
		// As if it had arrived then.
		if _, err := DB.Exec(`UPDATE db_instances SET queries_at = ?`, at.Unix()); err != nil {
			t.Fatal(err)
		}
	}
	export(4*time.Minute, 9_000_000, 9_000_000) // the first ever
	export(3*time.Minute, 9_005_000, 5_000)
	export(2*time.Minute, 9_010_000, 9_010_000) // started again
	export(time.Minute, 9_015_000, 5_000)
	var calls int64
	if err := DB.QueryRow(`SELECT SUM(calls) FROM db_query_stats`).Scan(&calls); err != nil || calls != 10_000 {
		t.Fatalf("%d calls stored, want 10000 (%v)", calls, err)
	}
}

// The four values that stay for 13 months are counted before the samples go, and go with the database.
func TestDBHoursOutliveTheSamples(t *testing.T) {
	if err := Connect(t.TempDir() + "/test.db"); err != nil {
		t.Fatal(err)
	}
	defer Close()
	ctx, day := context.Background(), time.Now().AddDate(0, 0, -20).Truncate(24*time.Hour)
	if _, err := DB.Exec(`INSERT INTO servers (id, name, created_at, updated_at) VALUES ('s', 's', ?, ?)`, day, day); err != nil {
		t.Fatal(err)
	}
	r := NewDBInstanceRepository()
	if err := r.Create(&models.DBInstance{ID: "d", ServerID: "s", Kind: dbstatus.PostgreSQL, Name: "d", CreatedAt: day, UpdatedAt: day}); err != nil {
		t.Fatal(err)
	}
	// An hour with 1 query a second of 10 ms, then one with 3 a second of 2 ms, and twice the connections.
	var samples []dbstatus.Sample
	queries, ms := 1000.0, 5000.0
	for minute := 0; minute < 120; minute++ {
		s := dbstatus.Sample{At: day.Add(time.Duration(minute) * time.Minute)}
		q, m, connections, size := queries, ms, 10.0, 1e6
		rate, each := 60.0, 10.0
		if minute >= 60 {
			rate, each, connections = 180, 2, 20
		}
		queries, ms = queries+rate, ms+rate*each
		s.V[dbstatus.Queries], s.V[dbstatus.ExecMs], s.V[dbstatus.Connections], s.V[dbstatus.SizeBytes] = &q, &m, &connections, &size
		samples = append(samples, s)
	}
	if err := Transaction(func(tx *sql.Tx) error { return storeDBSamples(tx, 1, samples) }); err != nil {
		t.Fatal(err)
	}
	if _, err := r.DeleteBefore(ctx, time.Now().AddDate(0, 0, -14)); err != nil {
		t.Fatal(err)
	}
	if points, err := r.Trends("d", day, day.Add(3*time.Hour), time.Minute); err != nil || len(points) != 0 {
		t.Fatalf("samples left: %d, %v", len(points), err)
	}
	points, err := r.LongTrends("d", day, day.Add(3*time.Hour), 3*time.Hour)
	if err != nil || len(points) != 1 {
		t.Fatalf("points %+v, %v", points, err)
	}
	// The average of all queries is (1 x 10 + 3 x 2) / 4 ms, not that of the two hours.
	p := points[0]
	if q := *p.QueriesPerSecond; q < 1.9 || q > 2.1 || *p.Max.QueriesPerSecond != 3 || *p.ResponseMs < 3.9 || *p.ResponseMs > 4.1 || *p.Max.ResponseMs != 10 ||
		*p.Connections != 15 || *p.Max.Connections != 20 || *p.SizeBytes != 1e6 || p.CacheHitPercent != nil {
		t.Errorf("queries %v, response %v, connections %v, size %v", *p.QueriesPerSecond, *p.ResponseMs, *p.Connections, *p.SizeBytes)
	}
	if _, err := DB.Exec(`DELETE FROM servers`); err != nil {
		t.Fatal(err)
	}
	if _, err := DeleteUsageHours(ctx, day); err != nil {
		t.Fatal(err)
	}
	var left int
	if err := DB.QueryRow(`SELECT (SELECT COUNT(*) FROM hour_series) + (SELECT COUNT(*) FROM hour_values)`).Scan(&left); err != nil || left != 0 {
		t.Errorf("%d rows left of a database that is gone, %v", left, err)
	}
}
