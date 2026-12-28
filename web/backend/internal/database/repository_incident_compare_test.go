package database

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// Every scenario is a monitor checked every five minutes whose outage opens at the third failure, on a
// server with one app, two containers and its host. A minute of traffic is one request, one error log.
func TestIncidentCompare(t *testing.T) {
	now := time.Now().Truncate(time.Second)
	ago := func(minutes float64) time.Time { return now.Add(-time.Duration(minutes * float64(time.Minute))) }
	const day = 24 * time.Hour

	setup := func(t *testing.T) {
		t.Helper()
		if err := Connect(t.TempDir() + "/v.db"); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { Close() })
		for _, statement := range []string{
			`PRAGMA foreign_keys = OFF`,
			`INSERT INTO observed_services (id, name, server_id, created_at, updated_at) VALUES ('app', 'app', 's1', '2026', '2026'), ('elsewhere', 'elsewhere', 's2', '2026', '2026')`,
			`INSERT INTO agents (id, name, server_id, api_key_hash, last_seen_at, created_at, updated_at) VALUES ('ag', 'ag', 's1', 'h', '2026', '2026', '2026')`,
			`INSERT INTO agent_services (agent_id, key, name, check_type, endpoint, updated_at, observed_at) VALUES ('ag', 'k-web', 'web', 'http', 'x', '2026', '2026'), ('ag', 'k-worker', 'worker', 'http', 'x', '2026', '2026')`,
			`INSERT INTO hosts (id, name, server_id) VALUES ('h1', 'h1', 's1')`,
		} {
			if _, err := DB.Exec(statement); err != nil {
				t.Fatal(err)
			}
		}
	}
	check := func(t *testing.T, at time.Time, status string) {
		t.Helper()
		if _, err := DB.Exec(`INSERT INTO metrics (service_id, status, checked_at) VALUES ('mon', ?, ?)`, status, at); err != nil {
			t.Fatal(err)
		}
	}
	// outage records checks every five minutes up to the third failure, first failing `failed` minutes ago.
	outage := func(t *testing.T, failed float64) *Acked {
		t.Helper()
		for i := range 20 {
			check(t, ago(failed+5*float64(i+1)), "success")
		}
		for i := range 3 {
			check(t, ago(failed-5*float64(i)), "failure")
		}
		in := &models.Incident{ServiceID: "mon", Type: models.IncidentTypeDown, StartedAt: ago(failed - 10).Add(time.Millisecond)}
		if err := NewIncidentRepository().Create(in); err != nil {
			t.Fatal(err)
		}
		return &Acked{ID: in.ID, TargetID: "mon", StartedAt: in.StartedAt}
	}
	compare := func(t *testing.T, a *Acked, keep time.Duration) *models.IncidentCompare {
		t.Helper()
		got, err := NewIncidentRepository().Compare(a, "s1", now, keep, keep)
		if err != nil {
			t.Fatal(err)
		}
		return got
	}

	t.Run("both sides are as long, and leave out the time between the checks", func(t *testing.T) {
		setup(t)
		a := outage(t, 20.5) // open for 10.5 minutes, failing for 20.5
		requests, logs, usage := NewApiRequestRepository(), NewLogRepository(), NewSystemMetricRepository()
		for minute := range 90 {
			at := ago(float64(minute) + 0.25)
			failing := minute < 21
			for _, r := range []models.ApiRequest{{ServiceID: "app"}, {AgentID: "ag", ServiceName: "web"}, {ServiceID: "elsewhere"}} {
				r.Method, r.Path, r.PathTemplate, r.StatusCode, r.IsError, r.CreatedAt = "GET", "/", "/", 200, failing && r.ServiceID == "app", at
				if err := requests.Create(&r); err != nil {
					t.Fatal(err)
				}
			}
			// The worker takes no requests. Between the last good and the first failed check everything logs errors.
			between := minute >= 21 && minute < 25
			for _, l := range []models.Log{{AgentID: "ag", ServiceName: "worker"}, {ServiceID: "elsewhere"}} {
				l.Level, l.Message, l.CreatedAt = models.LogLevelInfo, "line", at
				if failing || between {
					l.Level = models.LogLevelError
				}
				if err := logs.Create(&l); err != nil {
					t.Fatal(err)
				}
			}
			cpu := 20.0
			if failing || between {
				cpu = 90
			}
			if err := usage.Create(&models.SystemMetric{HostID: "h1", CPUUsage: cpu, MemUsage: 50, CreatedAt: at}); err != nil {
				t.Fatal(err)
			}
		}
		got := compare(t, a, day)
		if !got.NormalUntil.Equal(ago(25.5)) || !got.FailedFrom.Equal(ago(20.5)) || got.Seconds != 20*60 || len(got.Failed) != 0 {
			t.Fatalf("span = %v, %v, %d s, failed %v", got.NormalUntil, got.FailedFrom, got.Seconds, got.Failed)
		}
		if len(got.Requests) != 2 || got.Requests[0].ServiceKey != "k-web" || got.Requests[1].ServiceID != "app" {
			t.Fatalf("requests = %+v", got.Requests)
		}
		if app := got.Requests[1]; app.Before != (models.IncidentCounts{Count: 20}) || app.After != (models.IncidentCounts{Count: 20, Errors: 20}) {
			t.Fatalf("app = %+v", app)
		}
		if len(got.Logs) != 1 || got.Logs[0].ServiceKey != "k-worker" || got.Logs[0].Before.Errors != 0 || got.Logs[0].After.Errors != 20 {
			t.Fatalf("logs = %+v", got.Logs)
		}
		if got.CPU == nil || got.CPU.Before != 20 || got.CPU.After != 90 || got.Memory.Before != 50 {
			t.Fatalf("usage = %+v %+v", got.CPU, got.Memory)
		}

		// One part that cannot be read leaves the others.
		if _, err := DB.Exec(`DROP TABLE logs`); err != nil {
			t.Fatal(err)
		}
		if got = compare(t, a, day); len(got.Failed) != 1 || got.Failed[0] != "logs" || len(got.Requests) != 2 || got.CPU == nil {
			t.Fatalf("without logs = %+v", got)
		}
		// What is no longer kept is not a count of zero.
		if got = compare(t, a, 30*time.Minute); got.Requests != nil || got.CPU == nil {
			t.Fatalf("past the retention = %+v", got)
		}
	})

	t.Run("too early", func(t *testing.T) {
		setup(t)
		check(t, ago(2), "success")
		check(t, ago(1), "failure")
		if got := compare(t, &Acked{ID: 1, TargetID: "mon", StartedAt: ago(1).Add(time.Millisecond)}, day); got.FailedFrom == nil || got.Seconds != 0 {
			t.Fatalf("got %+v", got)
		}
	})

	t.Run("a long outage compares the first hour", func(t *testing.T) {
		setup(t)
		if got := compare(t, outage(t, 12*60), day); got.Seconds != 3600 || !got.FailedFrom.Equal(ago(12*60)) {
			t.Fatalf("got %+v", got)
		}
	})

	t.Run("the length is final as soon as the outage ends", func(t *testing.T) {
		setup(t)
		a := outage(t, 12)
		a.ResolvedAt = &now
		if got := compare(t, a, day); got.Seconds != 12*60 {
			t.Fatalf("got %+v", got)
		}
	})

	t.Run("a daily heartbeat compares the time before its last signal", func(t *testing.T) {
		setup(t)
		check(t, ago(24*60+40), "success")
		check(t, ago(10), "failure")
		got := compare(t, &Acked{ID: 1, TargetID: "mon", StartedAt: ago(10).Add(time.Millisecond)}, 3*day)
		if !got.NormalUntil.Equal(ago(24*60+40)) || got.Seconds != 9*60 {
			t.Fatalf("got %+v", got)
		}
	})

	t.Run("never normal", func(t *testing.T) {
		setup(t)
		check(t, ago(10), "failure")
		if got := compare(t, &Acked{ID: 1, TargetID: "mon", StartedAt: ago(10).Add(time.Millisecond)}, day); got.NormalUntil != nil || got.Seconds != 0 {
			t.Fatalf("got %+v", got)
		}
	})

	t.Run("the outage before it is not normal time", func(t *testing.T) {
		setup(t)
		for resolved, want := range map[float64]int{37.5: 12 * 60, 26: 0} {
			if _, err := DB.Exec(`DELETE FROM incidents`); err != nil {
				t.Fatal(err)
			}
			if _, err := DB.Exec(`INSERT INTO incidents (service_id, type, started_at, resolved_at) VALUES ('mon', 'down', ?, ?)`, ago(120), ago(resolved)); err != nil {
				t.Fatal(err)
			}
			if got := compare(t, outage(t, 20), day); got.Seconds != want || (want == 0) != (got.NormalUntil == nil) {
				t.Fatalf("resolved %v minutes ago: %+v", resolved, got)
			}
			if _, err := DB.Exec(`DELETE FROM metrics`); err != nil {
				t.Fatal(err)
			}
		}
	})
}

// A busy server has more than a million requests in the two windows: they are counted from the indexes.
func TestIncidentCompareReadsIndexes(t *testing.T) {
	openCountsDB(t)
	rows, err := DB.Query("EXPLAIN QUERY PLAN "+errorLogCountsSQL, "a", "b", "s")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		if detail == "SEARCH logs USING COVERING INDEX idx_logs_problems (created_at>? AND created_at<?)" {
			return
		}
		t.Log(detail)
	}
	t.Fatal("the error logs are not read from idx_logs_problems")
}
