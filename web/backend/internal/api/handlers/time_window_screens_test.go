package handlers_test

import (
	"context"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

func TestWindowOfAScreen(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "password123"))
	now := time.Now()
	repo := database.NewSystemMetricRepository()
	for i := range 3 * 24 * 60 / 5 { // every 5 minutes for 3 days
		at := now.Add(-time.Duration(i) * 5 * time.Minute)
		m := &models.SystemMetric{HostID: "h", CPUUsage: 20, MemUsage: 40, DiskUsage: 60, CreatedAt: at}
		if i == 400 {
			m.CPUUsage = 97
		}
		if err := repo.Create(m); err != nil {
			t.Fatal(err)
		}
	}
	type history struct {
		StepSeconds int
		Points      []models.SystemMetricPoint
		Summary     struct{ CPU database.UsageSummary }
	}
	get := func(query url.Values) (h history) {
		t.Helper()
		getJSON(t, ts, "/api/v1/hosts/h/system/metrics?"+query.Encode(), &h, auth...)
		return h
	}
	rfc := func(t time.Time) string { return t.UTC().Format(time.RFC3339) }

	week := get(url.Values{"range": {"7d"}})
	peak := 0.0
	for _, p := range week.Points {
		peak = max(peak, p.CPU)
	}
	if peak != 97 || week.Summary.CPU.Max != 97 || week.StepSeconds != 7200 || len(week.Points) > 4*84 {
		t.Errorf("a week: peak %v, %d points of %d s, %+v", peak, len(week.Points), week.StepSeconds, week.Summary)
	}
	// from and to win over range.
	from, to := now.Add(-50*time.Hour), now.Add(-49*time.Hour)
	hour := get(url.Values{"range": {"7d"}, "from": {rfc(from)}, "to": {rfc(to)}})
	if n := len(hour.Points); n < 11 || n > 13 || hour.StepSeconds != 60 {
		t.Errorf("an hour: %d points of %d s", n, hour.StepSeconds)
	}
	for _, p := range hour.Points {
		if at, err := time.Parse(time.RFC3339, p.Timestamp); err != nil || at.Before(from.Add(-time.Second)) || at.After(to) {
			t.Errorf("point at %s, %v", p.Timestamp, err)
		}
	}

	// Over a week, what was deleted by the minute is still there by the hour, with the average and the highest.
	if _, err := repo.DeleteOld(context.Background(), 24*time.Hour); err != nil {
		t.Fatal(err)
	}
	// A start before the first record is no error.
	if old := get(url.Values{"from": {"2020-01-01T00:00:00Z"}}); len(old.Points) == 0 {
		t.Error("no points for a window from before the first record")
	}
	month := get(url.Values{"range": {"30d"}})
	peak = 0
	for _, p := range month.Points {
		if p.Max == nil || p.CPU > 30 {
			t.Fatalf("point = %+v, want an average and the highest", p)
		}
		peak = max(peak, p.Max.CPU)
	}
	if peak != 97 || month.Summary.CPU.Max != 97 || month.StepSeconds != 7200 {
		t.Errorf("month: highest %v of %d points of %d s, %+v", peak, len(month.Points), month.StepSeconds, month.Summary)
	}

	for _, query := range []string{
		"from=" + rfc(to) + "&to=" + rfc(from), "from=" + rfc(from) + "&to=" + rfc(from), "from=" + rfc(now.Add(time.Hour)), "from=yesterday", "range=soon", "range=0h",
		"from=" + rfc(from) + "&seriesFrom=" + rfc(to) + "&seriesTo=" + rfc(from),
	} {
		for _, path := range []string{"/hosts/h/system/metrics", "/logs", "/incidents/timeline", "/agents/a/services/s/request-stats", "/services/m/metrics/response-history"} {
			response, _ := ts.doRequest(t, "GET", "/api/v1"+path+"?"+strings.ReplaceAll(query, "+", "%2B"), nil, auth...)
			if response.StatusCode != 400 {
				t.Errorf("%s?%s: %d, want 400", path, query, response.StatusCode)
			}
		}
	}
}
