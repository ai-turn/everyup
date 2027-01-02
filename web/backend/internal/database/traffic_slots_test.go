package database

import (
	"context"
	"fmt"
	"math"
	"path/filepath"
	"reflect"
	"slices"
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

			stats, err := requests.RequestStats(filter, 10*time.Minute)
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

			endpoints, err := requests.EndpointStats(filter, 10*time.Minute)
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

			groups, err := requests.ErrorGroups(filter, 10*time.Minute)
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

			buckets, err := logs.Histogram(models.LogFilter{ServiceID: "busy", From: from, To: to}, 10*time.Minute)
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

// An app with more groups than one answer has: half of its requests are 404s on paths seen once, and its
// failures have 250 messages. The first 200 are the right ones with the right counts, the totals count
// every group, and a picked bucket has its own first groups.
func TestRequestGroupsBeyondTheLimit(t *testing.T) {
	if err := Connect(filepath.Join(t.TempDir(), "v.db")); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { Close() })
	const n = 20000
	to := time.Now().UTC().Truncate(slotLength).Add(-20 * time.Minute)
	from, burst := to.Add(-3*time.Hour), to.Add(-time.Hour)
	if _, err := DB.Exec(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < ? - 1)
		INSERT INTO api_requests (service_id, agent_id, service_name, request_id, method, path, path_template, status_code, is_error, duration_ms, error, created_at)
		SELECT 'wide', '', '', '', 'GET', '', CASE WHEN i % 2 = 0 THEN '/bot/' || i ELSE '/orders/' || (i % 20) END,
			CASE WHEN i % 2 = 0 THEN 404 WHEN i % 10 = 1 THEN 500 ELSE 200 END, i % 10 = 1, 1 + i % 900,
			CASE WHEN i % 10 = 1 THEN 'order ' || (i / 10 % 250) ELSE '' END,
			strftime('%Y-%m-%d %H:%M:%f', (? + i * 540) / 1000.0, 'unixepoch') || ' +0000 UTC' FROM n`, n, from.UnixMilli()); err != nil {
		t.Fatal(err)
	}
	repo := NewApiRequestRepository()
	var late []models.ApiRequest
	for i := range 4 {
		late = append(late, models.ApiRequest{ServiceID: "wide", Method: "POST", PathTemplate: "/pay", StatusCode: 502, IsError: true, DurationMs: 7, Error: "only here", CreatedAt: burst.Add(time.Duration(i+1) * time.Second)})
	}
	if _, err := repo.CreateBatch(late); err != nil {
		t.Fatal(err)
	}

	filter := &models.ApiRequestFilter{ServiceID: "wide", From: from, To: to}
	var want []string
	rows, err := DB.Query(`SELECT status_code || ' ' || path_template || ' ' || error || ' ' || COUNT(*) FROM api_requests WHERE status_code >= 400
		GROUP BY status_code, path_template, error ORDER BY status_code >= 500 DESC, COUNT(*) DESC, MAX(created_at) DESC LIMIT 200`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			t.Fatal(err)
		}
		want = append(want, s)
	}
	rows.Close()

	defer func(n int) { maxParts = n }(maxParts)
	var firstErrors models.ApiRequestErrorGroups
	var firstEndpoints models.ApiEndpointStats
	for _, pass := range []struct {
		name  string
		parts int
	}{{"counted", maxParts}, {"kept", maxParts}, {"in rounds", 5000}} {
		maxParts = pass.parts
		groups, err := repo.ErrorGroups(filter, 10*time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		endpoints, err := repo.EndpointStats(filter, 10*time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		if overview, err := repo.RequestOverview(filter, 10*time.Minute); err != nil || !reflect.DeepEqual(overview.Errors, groups) || !reflect.DeepEqual(overview.Endpoints, endpoints) || len(overview.Stats.Buckets) == 0 {
			t.Errorf("%s: the overview has other groups, %v", pass.name, err)
		}
		if pass.name == "counted" {
			firstErrors, firstEndpoints = groups, endpoints
		} else if !reflect.DeepEqual(groups, firstErrors) || !reflect.DeepEqual(endpoints, firstEndpoints) {
			t.Errorf("%s: other groups than when counted", pass.name)
		}
	}
	var got []string
	for _, g := range firstErrors.Groups {
		got = append(got, fmt.Sprint(g.StatusCode, " ", g.Path, " ", g.Message, " ", g.Count))
		for _, p := range g.Series {
			g.Count -= p.Count
		}
		if g.Count != 0 {
			t.Errorf("trend of %s misses %d", g.Message, g.Count)
		}
	}
	if !slices.Equal(got, want) {
		t.Errorf("error groups = %v, want %v", got, want)
	}
	if e := firstErrors; e.Total != n/2+250+1 || e.Count5xx != n/10+4 || e.Count4xx != n/2 || e.CountOtel != 0 {
		t.Errorf("error totals = %d groups, %d 5xx, %d 4xx, %d OTel", e.Total, e.Count5xx, e.Count4xx, e.CountOtel)
	}
	if e := firstEndpoints; len(e.Endpoints) != 200 || e.Total != n/2+10+1 || e.Count != n+4 || e.ErrorCount != n/10+4 {
		t.Errorf("endpoint totals = %d of %d endpoints, %d requests, %d errors", len(e.Endpoints), e.Total, e.Count, e.ErrorCount)
	}

	// Four failures are too few for the first 200 of three hours, but the most of their ten minutes.
	picked, err := repo.ErrorGroups(&models.ApiRequestFilter{ServiceID: "wide", From: burst, To: burst.Add(10*time.Minute - time.Millisecond), SeriesFrom: from, SeriesTo: to}, 10*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if slices.ContainsFunc(firstErrors.Groups, func(g models.ApiRequestErrorGroup) bool { return g.Message == "only here" }) || picked.Groups[0].Message != "only here" || picked.Groups[0].Count != 4 {
		t.Errorf("picked bucket starts with %+v", picked.Groups[0])
	}
	if other := picked.Groups[1]; len(other.Series) < 2 || other.Count >= 8 {
		t.Errorf("want the bucket's count and the whole window's trend, got %+v", other)
	}
}

// A kept slot must not outlive its rows: more may arrive for it, and rows may go.
func TestKeptSlotFollowsItsRows(t *testing.T) {
	end := seedTraffic(t)
	requests, logs := NewApiRequestRepository(), NewLogRepository()
	from := end.Add(-6 * time.Hour)
	if err := keepSlots(context.Background(), time.Now().UTC(), 8*time.Hour, 8*time.Hour, 8*time.Hour); err != nil {
		t.Fatal(err)
	}
	counts := func() (n, lines int) {
		t.Helper()
		summary, err := requests.StatusSummary(&models.ApiRequestFilter{ServiceID: "busy", From: from, To: end})
		if err != nil {
			t.Fatal(err)
		}
		buckets, err := logs.Histogram(models.LogFilter{ServiceID: "busy", Level: "error", From: from, To: end}, 30*time.Minute)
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
	if _, err := requests.DeleteOlderThan(context.Background(), late); err != nil {
		t.Fatal(err)
	}
	if _, err := deleteTrafficBefore(context.Background(), "logs", late); err != nil {
		t.Fatal(err)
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
