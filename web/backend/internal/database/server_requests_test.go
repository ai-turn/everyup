package database

import (
	"cmp"
	"fmt"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// What a server's request screens show is what its apps and containers show, added up. The p95 of them
// together is of all their requests, not an average of theirs.
func TestServerRequestsAreItsTargetsTogether(t *testing.T) {
	end, targets := seedServers(t)
	for i, rows := range []struct {
		service, agent, name string
		step, hours          int
	}{
		{"app-1", "", "orders", 40, 30}, {"app-2", "", "orders", 300, 30}, {"", "agent-here", "busy", 1, 2}, {"", "agent-here", "web", 30, 30},
		{"app-silent", "", "x", 60, 30}, {"app-moved", "", "x", 60, 30}, {"", "agent-there", "busy", 60, 30}, {"", "agent-here", "gone", 60, 30},
	} {
		if _, err := DB.Exec(fmt.Sprintf(`WITH RECURSIVE n(i) AS (SELECT %d UNION ALL SELECT i + 1 FROM n WHERE i < %d)
			INSERT INTO api_requests (service_id, agent_id, service_name, request_id, trace_id, method, path, path_template, status_code, duration_ms, error, is_error, created_at)
			SELECT ?, ?, ?, 'r' || i, 'trace-' || (i %% 1000), CASE WHEN i %% 3 = 0 THEN 'POST' ELSE 'GET' END, '/p/' || (i %% 12), '/p/' || (i %% 12),
				CASE WHEN i %% 20 = 0 THEN 500 WHEN i %% 10 = 0 THEN 404 ELSE 200 END, (i * 7919) %% ? , CASE WHEN i %% 20 = 0 THEN 'boom ' || (i %% 3) END, i %% 20 = 0,
				strftime('%%Y-%%m-%%d %%H:%%M:%%f', %f - i * %d, 'unixepoch') || ' +0000 UTC' FROM n`, i, rows.hours*3600/rows.step, float64(end.UnixMilli())/1000, rows.step),
			rows.service, rows.agent, rows.name, 200*(i+1)); err != nil {
			t.Fatal(err)
		}
	}
	repo := NewApiRequestRepository()
	for _, window := range []struct {
		name     string
		from, to time.Time
		step     time.Duration
	}{
		{"rows", end.Add(-50 * time.Minute), end.Add(-time.Minute), 2 * time.Minute},
		{"slots", end.Add(-6*time.Hour + 7*time.Minute), end.Add(-3 * time.Second), 10 * time.Minute},
		{"hours", end.Add(-29 * time.Hour), time.Time{}, time.Hour},
		{"kept hours", end.Add(-29 * time.Hour), time.Time{}, time.Hour},
	} {
		for name, filter := range map[string]models.ApiRequestFilter{
			"all":      {},
			"errors":   {ErrorsOnly: true},
			"status":   {MinStatus: 400, MaxStatus: 499},
			"endpoint": {Methods: []string{"GET"}, PathTemplate: "/p/4"},
			"search":   {Search: "/p/1"},
			"trace":    {TraceID: "trace-20"},
		} {
			t.Run(window.name+" "+name, func(t *testing.T) {
				filter.From, filter.To = window.from, window.to
				server := filter
				server.ServerID = "here"

				var requests []models.ApiRequest
				for _, target := range targets {
					one := filter
					one.ServiceID, one.AgentID, one.ServiceName = target.ServiceID, target.AgentID, target.ServiceName
					one.Limit = 1000000
					own, total, err := repo.List(&one)
					if err != nil || total != len(own) {
						t.Fatalf("%d of %d requests, %v", len(own), total, err)
					}
					requests = append(requests, own...)
				}
				slices.SortStableFunc(requests, func(a, b models.ApiRequest) int { return b.CreatedAt.Compare(a.CreatedAt) })
				for _, offset := range []int{0, 25, len(requests) / 2, max(0, len(requests)-10)} {
					page := server
					page.Offset, page.Limit = offset, 25
					some, total, err := repo.List(&page)
					if err != nil || total != len(requests) || len(some) != max(0, min(25, len(requests)-offset)) {
						t.Fatalf("page at %d: %d of %d requests, want %d, %v", offset, len(some), total, len(requests), err)
					}
					for i, request := range some {
						if !request.CreatedAt.Equal(requests[offset+i].CreatedAt) {
							t.Fatalf("page at %d differs at %d", offset, i)
						}
					}
				}
			})
		}

		t.Run(window.name+" numbers", func(t *testing.T) {
			filter := models.ApiRequestFilter{From: window.from, To: window.to, SeriesFrom: window.from, SeriesTo: window.to}
			server := filter
			server.ServerID = "here"
			buckets := map[time.Time]models.ApiRequestStatBucket{}
			ofTarget := map[models.TrafficTarget]map[time.Time]models.ApiRequestStatBucket{}
			var counts []models.ApiRequestTargetCount
			var endpoints []models.ApiEndpointStat
			var failures []models.ApiRequestErrorGroup
			var errors, clientErrors, all int
			var durations []int
			for _, target := range targets {
				one := filter
				one.ServiceID, one.AgentID, one.ServiceName = target.ServiceID, target.AgentID, target.ServiceName
				stats, err := repo.RequestStats(&one, window.step)
				if err != nil || stats.Targets != nil {
					t.Fatal(stats.Targets, err)
				}
				summary, err := repo.StatusSummary(&one)
				if err != nil {
					t.Fatal(err)
				}
				count := models.ApiRequestTargetCount{TrafficTarget: target, ErrorCount: summary.ErrorCount, P95: summary.P95, Timed: summary.Timed}
				ofTarget[target] = map[time.Time]models.ApiRequestStatBucket{}
				for _, b := range stats.Buckets {
					ofTarget[target][b.Time] = b
					sum := buckets[b.Time]
					sum.Count += b.Count
					sum.ErrorCount += b.ErrorCount
					sum.Count4xx += b.Count4xx
					sum.Timed += b.Timed
					buckets[b.Time] = sum
					count.Count += b.Count
				}
				if count.Count > 0 {
					counts = append(counts, count)
				}
				of, err := repo.EndpointStats(&one, window.step)
				if err != nil {
					t.Fatal(err)
				}
				for _, e := range of.Endpoints {
					e.TrafficTarget = target
					endpoints = append(endpoints, e)
				}
				groups, err := repo.ErrorGroups(&one, window.step)
				if err != nil {
					t.Fatal(err)
				}
				for _, g := range groups.Groups {
					g.TrafficTarget = target
					failures = append(failures, g)
				}
				errors, clientErrors, all = errors+groups.Count5xx, clientErrors+groups.Count4xx, all+of.Count
				one.Limit = 1000000
				own, _, err := repo.List(&one)
				if err != nil {
					t.Fatal(err)
				}
				for _, request := range own {
					if request.DurationMs > 0 {
						durations = append(durations, request.DurationMs)
					}
				}
			}

			stats, err := repo.RequestStats(&server, window.step)
			if err != nil || len(stats.Buckets) != len(buckets) {
				t.Fatalf("%d buckets, want %d, %v", len(stats.Buckets), len(buckets), err)
			}
			for _, b := range stats.Buckets {
				if want := buckets[b.Time]; b.Count != want.Count || b.ErrorCount != want.ErrorCount || b.Count4xx != want.Count4xx || b.Timed != want.Timed {
					t.Errorf("bucket %+v, want %+v", b, want)
				}
			}
			slices.SortStableFunc(counts, func(a, b models.ApiRequestTargetCount) int {
				return cmp.Or(cmp.Compare(b.ErrorCount, a.ErrorCount), cmp.Compare(b.Count, a.Count))
			})
			for i, target := range stats.Targets {
				var want models.ApiRequestTargetSeries
				for _, b := range stats.Buckets {
					own := ofTarget[target.TrafficTarget][b.Time]
					want.Count, want.ErrorCount, want.P95 = append(want.Count, own.Count), append(want.ErrorCount, own.ErrorCount), append(want.P95, own.P95)
				}
				if !reflect.DeepEqual(target.Series, want) {
					t.Errorf("series of %+v: %+v, want %+v", target.TrafficTarget, target.Series, want)
				}
				stats.Targets[i].Series = models.ApiRequestTargetSeries{}
			}
			if !reflect.DeepEqual(stats.Targets, counts) {
				t.Errorf("targets %+v, want %+v", stats.Targets, counts)
			}

			summary, err := repo.StatusSummary(&server)
			if err != nil || summary.ErrorCount != errors || summary.Count4xx != clientErrors || summary.Timed != len(durations) {
				t.Fatalf("summary %+v, want %d and %d errors, %v", summary, errors, clientErrors, err)
			}
			if p95 := percentile(durations, 95); summary.P95 < p95*98/100 || summary.P95 > p95*102/100+1 {
				t.Errorf("p95 %d, want %d", summary.P95, p95)
			}

			found, err := repo.EndpointStats(&server, window.step)
			if err != nil || found.Total != len(endpoints) || found.Count != all {
				t.Fatalf("%d endpoints of %d requests, want %d of %d, %v", found.Total, found.Count, len(endpoints), all, err)
			}
			for _, e := range found.Endpoints {
				if !slices.ContainsFunc(endpoints, func(want models.ApiEndpointStat) bool { return reflect.DeepEqual(e, want) }) {
					t.Errorf("endpoint %+v is of no target", e)
				}
			}
			overview, err := repo.RequestOverview(&server, window.step)
			if trend, _ := repo.RequestStats(&server, window.step); err != nil || !reflect.DeepEqual(overview.Stats, trend) || !reflect.DeepEqual(overview.Endpoints, found) {
				t.Errorf("the overview is not its parts, %v", err)
			}
			groups, err := repo.ErrorGroups(&server, window.step)
			if !reflect.DeepEqual(overview.Errors, groups) {
				t.Errorf("failures of the overview %+v, want %+v", overview.Errors, groups)
			}
			if err != nil || groups.Total != len(failures) || groups.Count5xx != errors || groups.Count4xx != clientErrors {
				t.Fatalf("%d failures, want %d, %v", groups.Total, len(failures), err)
			}
			for _, g := range groups.Groups {
				if !slices.ContainsFunc(failures, func(want models.ApiRequestErrorGroup) bool { return reflect.DeepEqual(g, want) }) {
					t.Errorf("failure %+v is of no target", g)
				}
			}
		})
	}
}
