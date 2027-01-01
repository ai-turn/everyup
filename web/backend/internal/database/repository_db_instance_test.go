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
