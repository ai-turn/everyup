package database

import (
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// Whole hours add up to the rows and their percentiles, whether counted now, kept, or kept and compared
// before. A row that arrives late or goes counts at once.
func TestKeptHoursFollowTheirRows(t *testing.T) {
	end := seedTraffic(t).Truncate(time.Hour)
	repo := NewApiRequestRepository()
	from := end.Add(-5*time.Hour + 7*time.Minute) // starts inside an hour
	filter := &models.ApiRequestFilter{ServiceID: "busy", From: from, To: end.Add(-time.Millisecond)}
	check := func(pass string) {
		t.Helper()
		stats, err := repo.RequestStats(filter, time.Hour)
		if err != nil || len(stats.Buckets) != 5 || stats.StepSeconds != 3600 {
			t.Fatalf("%s: %d buckets of %d s, %v", pass, len(stats.Buckets), stats.StepSeconds, err)
		}
		for _, b := range stats.Buckets {
			real, err := repo.WindowStats(&models.ApiRequestFilter{ServiceID: "busy", From: later(b.Time, from), To: b.Time.Add(time.Hour - time.Millisecond)})
			if err != nil {
				t.Fatal(err)
			}
			closeTo(t, pass+" p95", b.P95, real.P95)
			if b.Count != real.Count || b.ErrorCount != real.ErrorCount || b.Timed != real.Timed {
				t.Errorf("%s: %+v, want %+v", pass, b, real)
			}
		}
	}
	kept := func() (n int) {
		t.Helper()
		if err := DB.QueryRow(`SELECT COUNT(*) FROM traffic_hours WHERE source = 'api_requests'`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	check("counted")
	if n := kept(); n != 3 { // the first and the last are not whole
		t.Fatalf("%d hours kept, want 3", n)
	}
	check("kept and compared")
	checkedTraffic.reset() // as after a restart
	check("kept")

	late := end.Add(-150 * time.Minute)
	if _, err := repo.CreateBatch([]models.ApiRequest{{ServiceID: "busy", Method: "GET", Path: "/late", StatusCode: 500, IsError: true, DurationMs: 5, CreatedAt: late}}); err != nil {
		t.Fatal(err)
	}
	check("a late one")
	if _, err := DB.Exec(`DELETE FROM api_requests WHERE path = '/late'`); err != nil {
		t.Fatal(err)
	}
	checkedTraffic.changed("api_requests", "busy", "", "", late)
	check("one deleted")
}

// A row written while a slot or an hour is being compared makes the comparison void, for its own container
// and for all containers of its Docker Collector.
func TestTrafficChecksOfAChangedStretch(t *testing.T) {
	var h trafficChecks
	h.reset()
	hour := time.Now().UTC().Truncate(time.Hour).Add(-5 * time.Hour)
	scopes := []trafficScope{{source: "logs", agentID: "a", serviceName: "web"}, {source: "logs", agentID: "a"}, {source: "logs", agentID: "a", serviceName: "db"}, {source: "spans", agentID: "a"}}
	lengths := []time.Duration{slotLength, time.Hour}
	var checks []trafficCheck
	for _, s := range scopes {
		for _, length := range lengths {
			checks = append(checks, h.begin(s.key(length), hour))
		}
	}
	h.changed("logs", "", "a", "db", hour.Add(-time.Minute)) // another hour
	h.changed("logs", "", "a", "web", hour.Add(9*time.Minute))
	for i, check := range checks {
		h.done(check, 100, 1234)
		h.end(check)
		if _, ok := h.get(check.key, hour); ok != (i/len(lengths) >= 2) {
			t.Errorf("%+v: checked = %v", check.key, ok)
		}
	}
	h.changed("logs", "", "a", "db", hour)
	h.forget("spans", func(_ trafficKey, start time.Time) bool { return start.Equal(hour) })
	if len(h.pending) != 0 || len(h.sums) != 0 {
		t.Errorf("left: %+v, %+v", h.sums, h.pending)
	}
}

func TestThinRowsKeepsPeaks(t *testing.T) {
	type row struct {
		at   time.Time
		a, b *float64
	}
	start := time.Now().UTC().Truncate(24 * time.Hour)
	var rows []row
	for i := range 24 * 60 {
		a, b := 10+float64(i%7), 50.0
		if i == 777 {
			a = 99
		}
		r := row{at: start.Add(time.Duration(i) * time.Minute), a: &a, b: &b}
		if i%2 == 0 {
			r.b = nil
		}
		rows = append(rows, r)
	}
	out := thinRows(rows, 20*time.Minute, func(r *row) time.Time { return r.at }, func(r *row) *float64 { return r.a }, func(r *row) *float64 { return r.b })
	if len(out) < 2*72 || len(out) > 4*72 || !out[len(out)-1].at.Equal(rows[len(rows)-1].at) {
		t.Fatalf("%d rows, the last at %v", len(out), out[len(out)-1].at)
	}
	peak := false
	for i, r := range out {
		peak = peak || *r.a == 99
		if i > 0 && r.at.Sub(out[i-1].at) >= 40*time.Minute {
			t.Errorf("%v without a row", r.at.Sub(out[i-1].at))
		}
	}
	if !peak {
		t.Error("the peak is lost")
	}
}
