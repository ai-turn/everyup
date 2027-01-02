package database

import (
	"cmp"
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

// seedServers stores two servers and 30 hours of logs before end. The first has two apps and three
// containers, one of them busy enough for kept slots. What does not belong to it: the other server's app
// and container, an app that moved there, an app that no longer sends logs, a container that is gone.
func seedServers(t *testing.T) (end time.Time, targets []models.TrafficTarget) {
	t.Helper()
	if err := Connect(filepath.Join(t.TempDir(), "v.db")); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { Close() })
	checkedTraffic.reset()
	exec := func(statement string, args ...any) {
		t.Helper()
		if _, err := DB.Exec(statement, args...); err != nil {
			t.Fatal(statement, err)
		}
	}
	now := time.Now().UTC()
	for _, id := range []string{"here", "there"} {
		exec(`INSERT INTO servers (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`, id, id, now, now)
		exec(`INSERT INTO agents (id, name, last_seen_at, server_id) VALUES (?, ?, ?, ?)`, "agent-"+id, "agent-"+id, now, id)
	}
	app := func(id, server, signals string) {
		exec(`INSERT INTO observed_services (id, name, server_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, id, id, server, now, now)
		exec(`INSERT INTO direct_telemetry_connections (observed_service_id, api_key_hash, api_key_masked, signals, created_at, updated_at) VALUES (?, ?, '', ?, ?, ?)`, id, id, signals, now, now)
	}
	app("app-1", "here", `["logs","traces"]`)
	app("app-2", "here", `["logs","traces"]`)
	app("app-silent", "here", `["metrics"]`)
	app("app-moved", "there", `["logs","traces"]`)
	container := func(agent, key, name string) {
		exec(`INSERT INTO agent_services (agent_id, key, name, check_type, endpoint, observed_at) VALUES (?, ?, ?, 'docker', '', ?)`, agent, key, name, now)
	}
	container("agent-here", "1", "busy")
	container("agent-here", "2", "web")
	container("agent-here", "3", "db")
	container("agent-here", "4", "db") // the same name again is the same rows
	container("agent-there", "1", "busy")

	end = now.Truncate(slotLength).Add(-20 * time.Minute)
	at := func(step int) string {
		return fmt.Sprintf(`strftime('%%Y-%%m-%%d %%H:%%M:%%f', %f - i * %d, 'unixepoch') || ' +0000 UTC' FROM n`, float64(end.UnixMilli())/1000, step)
	}
	for i, rows := range []struct {
		service, agent, name string
		step, hours          int // seconds between two logs, and for how long
	}{
		{"app-1", "", "orders", 40, 30}, {"app-2", "", "orders", 300, 30}, {"", "agent-here", "busy", 1, 2}, {"", "agent-here", "web", 30, 30}, {"", "agent-here", "db", 900, 30},
		{"app-silent", "", "x", 60, 30}, {"app-moved", "", "x", 60, 30}, {"", "agent-there", "busy", 60, 30}, {"", "agent-here", "gone", 60, 30},
	} {
		numbers := fmt.Sprintf(`WITH RECURSIVE n(i) AS (SELECT %d UNION ALL SELECT i + 1 FROM n WHERE i < %d)`, i, rows.hours*3600/rows.step)
		exec(numbers+`INSERT INTO logs (service_id, agent_id, service_name, level, message, fingerprint, trace_id, attributes, created_at)
			SELECT ?, ?, ?, CASE WHEN i % 20 = 0 THEN 'error' WHEN i % 10 = 0 THEN 'warn' ELSE 'info' END, 'line ' || (i % 50), ? || (i % 100), 'trace-' || (i % 1000), '{"n":' || (i % 7) || '}', `+at(rows.step),
			rows.service, rows.agent, rows.name, fmt.Sprintf("%d-", i))
		if i < 5 {
			target := models.TrafficTarget{ServiceID: rows.service, AgentID: rows.agent}
			if rows.agent != "" {
				target.ServiceName = rows.name
			}
			targets = append(targets, target)
		}
	}
	return end, targets
}

// What a server's log screens show is what its apps and containers show, added up: in a short window that
// is read row by row, in one of kept slots and in one of kept hours, the first time and again.
func TestServerLogsAreItsTargetsTogether(t *testing.T) {
	end, targets := seedServers(t)
	repo := NewLogRepository()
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
		for name, filter := range map[string]models.LogFilter{
			"all":       {},
			"level":     {Level: models.LogLevelWarn},
			"search":    {Search: "line 2"},
			"attribute": {AttrKey: "n", AttrValue: "3", Level: models.LogLevelError},
			"trace":     {TraceID: "trace-20"},
			"pattern":   {Fingerprint: "2-20"},
		} {
			t.Run(window.name+" "+name, func(t *testing.T) {
				filter.From, filter.To = window.from, window.to
				server := filter
				server.ServerID = "here"
				server.Deadline = time.Now().Add(time.Hour) // what is not stopped is the same with one

				var logs []models.Log
				buckets := map[time.Time]models.LogHistogramBucket{}
				var counts []models.LogTargetCount
				ofTarget := map[models.TrafficTarget]map[time.Time]models.LogHistogramBucket{}
				patterns := map[string]models.LogPattern{}
				for _, target := range targets {
					one := filter
					one.ServiceID, one.AgentID, one.ServiceName = target.ServiceID, target.AgentID, target.ServiceName
					own, total, err := repo.GetAll(one)
					if err != nil || total != len(own) {
						t.Fatalf("%d of %d logs, %v", len(own), total, err)
					}
					logs = append(logs, own...)
					volume, err := repo.Histogram(one, window.step)
					if err != nil {
						t.Fatal(err)
					}
					count := models.LogTargetCount{TrafficTarget: target}
					ofTarget[target] = map[time.Time]models.LogHistogramBucket{}
					for _, b := range volume {
						ofTarget[target][b.Time] = b
						sum := buckets[b.Time]
						sum.Time = b.Time
						sum.Error += b.Error
						sum.Warn += b.Warn
						sum.Info += b.Info
						buckets[b.Time] = sum
						count.Count += b.Error + b.Warn + b.Info
						count.Error += b.Error
						count.Warn += b.Warn
					}
					if count.Count != total {
						t.Fatalf("volume of %+v is %d, list %d", target, count.Count, total)
					}
					if count.Count > 0 {
						counts = append(counts, count)
					}
					found, err := repo.FilteredPatterns(one, 1000)
					if err != nil {
						t.Fatal(err)
					}
					for _, p := range found.Patterns {
						patterns[p.Fingerprint] = p
					}
				}
				slices.SortStableFunc(logs, func(a, b models.Log) int { return b.CreatedAt.Compare(a.CreatedAt) })

				got, total, err := repo.GetAll(server)
				if err != nil || total != len(logs) || len(got) != len(logs) {
					t.Fatalf("%d of %d logs, want %d, %v", len(got), total, len(logs), err)
				}
				ids := map[int64]bool{}
				for i, log := range got {
					ids[log.ID] = true
					if !log.CreatedAt.Equal(logs[i].CreatedAt) {
						t.Fatalf("log %d is of %v, want %v", i, log.CreatedAt, logs[i].CreatedAt)
					}
				}
				for _, log := range logs {
					if !ids[log.ID] {
						t.Fatalf("log %d is missing", log.ID)
					}
				}
				for _, offset := range []int{0, 25, len(got) / 2, len(got) - 10} {
					if offset < 0 {
						continue
					}
					page := server
					page.Offset, page.Limit = offset, 25
					some, total, err := repo.GetAll(page)
					if err != nil || total != len(got) || len(some) != max(0, min(25, len(got)-offset)) {
						t.Fatalf("page at %d: %d of %d logs, %v", offset, len(some), total, err)
					}
					for i, log := range some {
						if !log.CreatedAt.Equal(got[offset+i].CreatedAt) {
							t.Fatalf("page at %d differs at %d", offset, i)
						}
					}
				}

				volume, ofTargets, err := repo.TargetHistogram(server, window.step)
				if err != nil || len(volume) != len(buckets) {
					t.Fatalf("%d buckets, want %d, %v", len(volume), len(buckets), err)
				}
				for i, b := range volume {
					if b != buckets[b.Time] || i > 0 && !b.Time.After(volume[i-1].Time) {
						t.Errorf("bucket %+v, want %+v", b, buckets[b.Time])
					}
				}
				for i, target := range ofTargets {
					var errs, warns []int
					for _, b := range volume {
						own := ofTarget[target.TrafficTarget][b.Time]
						errs, warns = append(errs, own.Error), append(warns, own.Warn)
					}
					if !slices.Equal(target.Errors, errs) || !slices.Equal(target.Warns, warns) {
						t.Errorf("series of %+v: %v and %v, want %v and %v", target.TrafficTarget, target.Errors, target.Warns, errs, warns)
					}
					ofTargets[i].Errors, ofTargets[i].Warns = nil, nil
				}
				byProblems := func(a, b models.LogTargetCount) int {
					return cmp.Or(cmp.Compare(b.Error, a.Error), cmp.Compare(b.Warn, a.Warn), cmp.Compare(b.Count, a.Count))
				}
				if !slices.IsSortedFunc(ofTargets, byProblems) {
					t.Errorf("targets %+v are not in order", ofTargets)
				}
				byTarget := func(a, b models.LogTargetCount) int {
					return cmp.Or(byProblems(a, b), cmp.Compare(a.ServiceID, b.ServiceID), cmp.Compare(a.ServiceName, b.ServiceName))
				}
				slices.SortFunc(ofTargets, byTarget)
				slices.SortFunc(counts, byTarget)
				if len(ofTargets)+len(counts) > 0 && !reflect.DeepEqual(ofTargets, counts) {
					t.Errorf("targets %+v, want %+v", ofTargets, counts)
				}

				found, err := repo.FilteredPatterns(server, 1000)
				if err != nil || found.Total != len(patterns) || len(found.Patterns) != len(patterns) {
					t.Fatalf("%d of %d patterns, want %d, %v", len(found.Patterns), found.Total, len(patterns), err)
				}
				for _, p := range found.Patterns {
					if !reflect.DeepEqual(p, patterns[p.Fingerprint]) {
						t.Errorf("pattern %+v, want %+v", p, patterns[p.Fingerprint])
					}
				}
			})
		}
	}
}

// A server may have more containers than SQLite takes in one UNION.
func TestServerLogsOfManyContainers(t *testing.T) {
	_, _ = seedServers(t)
	if _, err := DB.Exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1100)
		INSERT INTO agent_services (agent_id, key, name, check_type, endpoint, observed_at) SELECT 'agent-there', 'k' || i, 'c' || i, 'docker', '', ? FROM n`, time.Now()); err != nil {
		t.Fatal(err)
	}
	filter := models.LogFilter{ServerID: "there", From: time.Now().Add(-2 * time.Hour), Limit: 10}
	logs, total, err := NewLogRepository().GetAll(filter)
	if err != nil || len(logs) != 10 || total == 0 {
		t.Fatalf("%d of %d logs, %v", len(logs), total, err)
	}
	if found, err := NewLogRepository().FilteredPatterns(filter, 50); err != nil || found.Total == 0 {
		t.Fatalf("%d patterns, %v", found.Total, err)
	}
	if _, total, err = NewLogRepository().GetAll(models.LogFilter{ServerID: "nowhere"}); err != nil || total != 0 {
		t.Fatalf("%d logs of no server, %v", total, err)
	}
}

// At its deadline a query says so. It never passes off what it has found by then as all there is, and what
// it was keeping for the next one is whole.
func TestLogQueriesStopAtTheirDeadline(t *testing.T) {
	end, _ := seedServers(t)
	repo := NewLogRepository()
	search := models.LogFilter{ServerID: "here", Search: "line 2", From: end.Add(-29 * time.Hour), Limit: 25}
	one := models.LogFilter{ServiceID: "app-1", Search: "line 7", From: end.Add(-29 * time.Hour), Limit: 1000}
	all := models.LogFilter{ServerID: "here", From: end.Add(-29 * time.Hour)}
	ask := func(filter models.LogFilter) (found [3]int, errs [3]error) {
		_, found[0], errs[0] = repo.GetAll(filter)
		_, targets, err := repo.TargetHistogram(filter, time.Hour)
		for _, target := range targets {
			found[1] += target.Count
		}
		errs[1] = err
		patterns, err := repo.FilteredPatterns(filter, 50)
		found[2], errs[2] = patterns.Total, err
		return found, errs
	}
	for _, filter := range []models.LogFilter{all, search, one} {
		stopped := 0
		results := [][3]int{}
		for after := time.Duration(-1); after < 40*time.Millisecond; after += time.Millisecond {
			filter.Deadline = time.Now().Add(after)
			found, errs := ask(filter)
			for i, err := range errs {
				if errors.Is(err, ErrQueryTooLong) {
					stopped++
					found[i] = -1
				} else if err != nil {
					t.Fatal(err)
				}
			}
			results = append(results, found)
		}
		if stopped < 3 {
			t.Errorf("%d queries stopped", stopped)
		}
		checkedTraffic.reset()
		filter.Deadline = time.Time{}
		want, errs := ask(filter)
		if errs != [3]error{} || want[0] == 0 {
			t.Fatal(want, errs)
		}
		for _, found := range results {
			for i, n := range found {
				if n != -1 && n != want[i] {
					t.Errorf("query %d found %d, want %d or none", i, n, want[i])
				}
			}
		}
	}
}
