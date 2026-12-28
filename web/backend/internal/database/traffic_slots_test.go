package database

import (
	"context"
	"fmt"
	"math"
	"path/filepath"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

const manyRequests = 180000

// seedTraffic stores a busy app's requests and logs in a file, spread over the 6 hours before end: a
// request every 120 ms, one in 20 failing, durations from 1 ms to over a minute.
func seedTraffic(t *testing.T) (end time.Time) {
	t.Helper()
	if err := Connect(filepath.Join(t.TempDir(), "v.db")); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { Close() })
	end = time.Now().UTC().Truncate(slotLength).Add(-20 * time.Minute)
	seed := func(n int, statement string) {
		t.Helper()
		if _, err := DB.Exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ? - 1)`+statement,
			n, end.Add(-6*time.Hour).UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	at := `strftime('%Y-%m-%d %H:%M:%f', (? + i * 120) / 1000.0, 'unixepoch') || ' +0000 UTC' FROM n`
	seed(manyRequests, `INSERT INTO api_requests (service_id, agent_id, service_name, request_id, method, path, path_template, status_code, is_error, duration_ms, error, created_at)
		SELECT 'busy', '', '', '', CASE i % 3 WHEN 0 THEN 'POST' ELSE 'GET' END, '/orders/' || i, '/orders/' || (i % 40),
			CASE WHEN i % 20 = 0 THEN 500 WHEN i % 33 = 0 THEN 404 ELSE 200 END, i % 20 = 0,
			CASE WHEN i % 50 = 7 THEN 0 ELSE CAST(1 + (i * 7919 % 1000) * (i * 7919 % 1000) / 15.0 AS INTEGER) END,
			CASE WHEN i % 20 = 0 THEN 'timeout ' || (i % 3) ELSE '' END, `+at)
	seed(manyRequests, `INSERT INTO logs (service_id, agent_id, service_name, level, message, created_at)
		SELECT 'busy', '', 'busy', CASE WHEN i % 20 = 0 THEN 'error' WHEN i % 10 = 0 THEN 'warn' ELSE 'info' END, 'line ' || i, `+at)
	return end
}

// Above the 100,000 rows that were once the limit, every count is that of the rows and the percentiles
// are close, whether a slot is counted now or was kept.
func TestTrafficCountsOfManyRows(t *testing.T) {
	end := seedTraffic(t)
	requests, logs := NewApiRequestRepository(), NewLogRepository()
	from, to := end.Add(-6*time.Hour+7*time.Minute), end.Add(-time.Second) // starts inside a slot
	filter := &models.ApiRequestFilter{ServiceID: "busy", From: from, To: to}

	for _, pass := range []string{"counted", "kept"} {
		t.Run(pass, func(t *testing.T) {
			exact, err := requests.WindowStats(filter)
			if err != nil || exact.Count <= 100000 {
				t.Fatalf("rows = %+v, %v", exact, err)
			}
			var failures int
			if err := DB.QueryRow(`SELECT COUNT(*) FROM api_requests WHERE status_code >= 400 AND created_at >= ? AND created_at <= ?`, from, to).Scan(&failures); err != nil {
				t.Fatal(err)
			}

			stats, err := requests.RequestStats(filter, 10)
			if err != nil || len(stats.Buckets) != 36 {
				t.Fatalf("%d buckets, %v", len(stats.Buckets), err)
			}
			var sum models.ApiRequestStatBucket
			for _, b := range stats.Buckets {
				sum.Count += b.Count
				sum.ErrorCount += b.ErrorCount
				sum.Count2xx += b.Count2xx
				sum.Count4xx += b.Count4xx
				sum.Count5xx += b.Count5xx
				sum.Timed += b.Timed
				real, err := requests.WindowStats(&models.ApiRequestFilter{ServiceID: "busy", From: later(b.Time, from), To: b.Time.Add(10*time.Minute - time.Millisecond)})
				if err != nil {
					t.Fatal(err)
				}
				closeTo(t, fmt.Sprint(b.Time, " p50"), b.P50, real.P50)
				closeTo(t, fmt.Sprint(b.Time, " p95"), b.P95, real.P95)
				closeTo(t, fmt.Sprint(b.Time, " p99"), b.P99, real.P99)
			}
			sum.Time, sum.P50, sum.P95, sum.P99 = exact.Time, exact.P50, exact.P95, exact.P99
			if sum != exact {
				t.Errorf("trends add up to %+v, want %+v", sum, exact)
			}

			endpoints, err := requests.EndpointStats(filter, 10)
			if err != nil {
				t.Fatal(err)
			}
			count, errors := 0, 0
			for _, e := range endpoints.Endpoints {
				count += e.Count
				errors += e.ErrorCount
				for _, p := range e.Series {
					count -= p.Count
				}
				count += e.Count
			}
			if len(endpoints.Endpoints) != 80 || count != exact.Count || errors != exact.ErrorCount {
				t.Errorf("%d endpoints with %d requests and %d errors, want 80, %d and %d", len(endpoints.Endpoints), count, errors, exact.Count, exact.ErrorCount)
			}

			groups, err := requests.ErrorGroups(filter, 10)
			if err != nil {
				t.Fatal(err)
			}
			for _, g := range groups.Groups {
				failures -= g.Count
			}
			if failures != 0 {
				t.Errorf("error groups miss %d failures", failures)
			}

			summary, err := requests.StatusSummary(filter)
			if err != nil {
				t.Fatal(err)
			}
			if summary.Count2xx != exact.Count2xx || summary.Count4xx != exact.Count4xx || summary.Count5xx != exact.Count5xx || summary.CountOther != 0 || summary.ErrorCount != exact.ErrorCount || summary.Timed != exact.Timed {
				t.Errorf("summary = %+v, want %+v", summary, exact)
			}
			closeTo(t, "summary p95", summary.P95, exact.P95)

			buckets, err := logs.Histogram(models.LogFilter{ServiceID: "busy", From: from, To: to}, 10)
			if err != nil {
				t.Fatal(err)
			}
			lines := 0
			for _, b := range buckets {
				lines += b.Error + b.Warn + b.Info
			}
			if lines != exact.Count { // the logs were seeded one for one
				t.Errorf("histogram has %d logs, want %d", lines, exact.Count)
			}
		})
	}
}

// A kept slot must not outlive its rows: more may arrive for it, and rows may go.
func TestKeptSlotFollowsItsRows(t *testing.T) {
	end := seedTraffic(t)
	requests, logs := NewApiRequestRepository(), NewLogRepository()
	from := end.Add(-6 * time.Hour)
	if err := keepSlots(context.Background(), time.Now().UTC(), 8*time.Hour, 8*time.Hour); err != nil {
		t.Fatal(err)
	}
	counts := func() (n, lines int) {
		t.Helper()
		summary, err := requests.StatusSummary(&models.ApiRequestFilter{ServiceID: "busy", From: from, To: end})
		if err != nil {
			t.Fatal(err)
		}
		buckets, err := logs.Histogram(models.LogFilter{ServiceID: "busy", Level: "error", From: from, To: end}, 30)
		if err != nil {
			t.Fatal(err)
		}
		for _, b := range buckets {
			lines += b.Error
		}
		return summary.Count2xx + summary.Count4xx + summary.Count5xx, lines
	}
	if n, lines := counts(); n != manyRequests || lines != manyRequests/20 {
		t.Fatalf("%d requests and %d errors", n, lines)
	}
	late := end.Add(-3 * time.Hour)
	if _, err := requests.CreateBatch([]models.ApiRequest{{ServiceID: "busy", Method: "GET", Path: "/late", StatusCode: 200, CreatedAt: late}}); err != nil {
		t.Fatal(err)
	}
	if err := logs.Create(&models.Log{ServiceID: "busy", Level: "error", Message: "late", CreatedAt: late}); err != nil {
		t.Fatal(err)
	}
	if n, lines := counts(); n != manyRequests+1 || lines != manyRequests/20+1 {
		t.Errorf("after a late arrival: %d requests and %d errors", n, lines)
	}
	for _, table := range []string{"api_requests", "logs"} {
		if _, err := DB.Exec(`DELETE FROM `+table+` WHERE created_at < ?`, late); err != nil {
			t.Fatal(err)
		}
	}
	if n, lines := counts(); n != manyRequests/2+1 || lines != manyRequests/40+1 {
		t.Errorf("after half was deleted: %d requests and %d errors", n, lines)
	}
}

func later(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

func closeTo(t *testing.T, what string, got, want int) {
	t.Helper()
	if math.Abs(float64(got-want)) > 0.05*float64(want) {
		t.Errorf("%s = %d, more than 5%% from %d", what, got, want)
	}
}
