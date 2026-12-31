package database

import (
	"context"
	"errors"
	"fmt"
	"math"
	"math/rand"
	"reflect"
	"sort"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/models"
)

func openMetricDB(t *testing.T) func(query string, args ...any) {
	t.Helper()
	if err := Connect(":memory:"); err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() { Close() })
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := DB.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"a", "b"} {
		exec(`INSERT INTO services(id, name, type) VALUES (?, ?, 'http')`, id, id)
	}
	return exec
}

func countRows(t *testing.T, table string) (n int) {
	t.Helper()
	if err := DB.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// uptimeFigures is everything the 30- and 90-day screens read for monitor a.
type uptimeFigures struct {
	Month    models.MetricSummary
	Days     []models.UptimeData
	Overview []models.ServiceUptimeSummary
}

func readFigures(t *testing.T) uptimeFigures {
	t.Helper()
	repo := NewMetricRepository()
	month, err := repo.GetSummary("a", time.Now().AddDate(0, 0, -30), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	days, err := repo.GetUptimeData("a", 90, models.KST)
	if err != nil {
		t.Fatal(err)
	}
	overview, err := repo.GetUptimeSummaryAll(90)
	if err != nil {
		t.Fatal(err)
	}
	return uptimeFigures{Month: *month, Days: days, Overview: overview}
}

// figuresFromChecks computes the same figures from the checks themselves, one by one.
func figuresFromChecks(checks []models.Metric, now time.Time) uptimeFigures {
	var f uptimeFigures
	f.Month.ServiceID = "a"
	var sum, timed int
	byDay := map[string]*models.UptimeData{}
	y, m, d := now.In(models.KST).Date()
	overview := map[string]*models.ServiceUptimeSummary{}
	for _, c := range checks {
		ok, maintenance := c.Status == models.CheckStatusSuccess, c.MaintenanceID != ""
		if !maintenance && !hourStart(c.CheckedAt).Before(time.Date(y, m, d-90, 0, 0, 0, 0, models.KST)) {
			o := overview[c.ServiceID]
			if o == nil {
				o = &models.ServiceUptimeSummary{ServiceID: c.ServiceID, ServiceName: c.ServiceID}
				overview[c.ServiceID] = o
			}
			o.TotalChecks++
			if !ok {
				o.Failures++
			}
		}
		if c.ServiceID != "a" {
			continue
		}
		if !maintenance && !c.CheckedAt.Before(now.Add(-30*24*time.Hour)) {
			f.Month.TotalChecks++
			if ok {
				f.Month.SuccessfulChecks++
				if c.ResponseTime > 0 {
					sum, timed = sum+c.ResponseTime, timed+1
					if f.Month.MinResponseTime == 0 || c.ResponseTime < int(f.Month.MinResponseTime) {
						f.Month.MinResponseTime = c.ResponseTime
					}
					f.Month.MaxResponseTime = max(f.Month.MaxResponseTime, c.ResponseTime)
				}
			}
		}
		if c.CheckedAt.Before(now.AddDate(0, 0, -90)) {
			continue
		}
		date := hourStart(c.CheckedAt).In(models.KST).Format("2006-01-02")
		day := byDay[date]
		if day == nil {
			day = &models.UptimeData{Date: date}
			byDay[date] = day
		}
		switch {
		case maintenance && ok:
			day.Maintenance++
		case maintenance:
			day.Maintenance++
			day.MaintenanceFailures++
		case ok:
			day.Checks++
			day.Success++
		default:
			day.Checks++
			day.Failure++
		}
	}
	f.Month.FailedChecks = f.Month.TotalChecks - f.Month.SuccessfulChecks
	f.Month.Uptime = float64(f.Month.SuccessfulChecks) / float64(f.Month.TotalChecks) * 100
	f.Month.AvgResponseTime = float64(sum) / float64(timed)
	for _, day := range byDay {
		if day.Checks > 0 {
			day.Uptime = float64(day.Success) / float64(day.Checks) * 100
		}
		f.Days = append(f.Days, *day)
	}
	sort.Slice(f.Days, func(i, j int) bool { return f.Days[i].Date > f.Days[j].Date })
	for _, id := range []string{"a", "b"} {
		o := overview[id]
		o.Uptime = float64(o.TotalChecks-o.Failures) / float64(o.TotalChecks) * 100
		f.Overview = append(f.Overview, *o)
	}
	return f
}

func sameFigures(t *testing.T, step string, got, want uptimeFigures) {
	t.Helper()
	if math.Abs(got.Month.AvgResponseTime-want.Month.AvgResponseTime) > 1e-9 {
		t.Errorf("%s: average %v, want %v", step, got.Month.AvgResponseTime, want.Month.AvgResponseTime)
	}
	got.Month.AvgResponseTime = want.Month.AvgResponseTime
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("%s:\n got %+v\nwant %+v", step, got, want)
	}
}

// The hourly counts give the figures the checks give, on the same days, and keep giving them once the
// checks older than a week are deleted.
func TestMetricHoursMatchChecks(t *testing.T) {
	for _, zone := range []*time.Location{time.UTC, time.FixedZone("KST", 9*3600), time.FixedZone("IST", 5*3600+1800)} {
		t.Run(zone.String(), func(t *testing.T) {
			local := time.Local
			time.Local = zone
			t.Cleanup(func() { time.Local = local })
			openMetricDB(t)
			repo := NewMetricRepository()
			now := time.Now()
			// The window starts inside an hour. Its checks count while they exist and are the only ones
			// lost with them, so the last comparison needs that hour to be empty.
			edge30, edge90 := hourStart(now.Add(-30*24*time.Hour)), hourStart(now.AddDate(0, 0, -90))
			var checks, kept []models.Metric
			random := rand.New(rand.NewSource(1))
			for at := now.AddDate(0, 0, -95); at.Before(now); at = at.Add(time.Duration(5+random.Intn(20)) * time.Minute) {
				c := models.Metric{ServiceID: []string{"a", "a", "b"}[random.Intn(3)], Status: models.CheckStatusSuccess, ResponseTime: random.Intn(900), CheckedAt: at}
				if random.Intn(12) == 0 {
					c.Status, c.ResponseTime = models.CheckStatusFailure, 5000
				}
				if random.Intn(15) == 0 {
					c.MaintenanceID = "w"
				}
				if err := repo.Create(&c); err != nil {
					t.Fatal(err)
				}
				checks = append(checks, c)
				if h := hourStart(at); c.ServiceID != "a" || (!h.Equal(edge30) && !h.Equal(edge90)) {
					kept = append(kept, c)
				}
			}
			sameFigures(t, "with the checks", readFigures(t), figuresFromChecks(checks, now))

			if _, err := repo.DeleteOld(context.Background(), 7*24*time.Hour); err != nil {
				t.Fatal(err)
			}
			want := figuresFromChecks(kept, now)
			got := readFigures(t)
			full := figuresFromChecks(checks, now)
			if got.Month.TotalChecks != want.Month.TotalChecks || got.Month.SuccessfulChecks != want.Month.SuccessfulChecks {
				t.Fatalf("month after deleting the checks: %+v, want %+v", got.Month, want.Month)
			}
			if !reflect.DeepEqual(got.Overview, full.Overview) {
				t.Fatalf("overview after deleting the checks: %+v, want %+v", got.Overview, full.Overview)
			}
			// The oldest day loses the edge hour.
			if n := len(full.Days) - 1; len(got.Days) < n || !reflect.DeepEqual(got.Days[:n], full.Days[:n]) {
				t.Fatalf("days after deleting the checks: %+v, want %+v", got.Days, full.Days)
			}
		})
	}
}

// An upgrade counts the checks that are still there, a restart counts none twice, and checks written
// by an older version during a rollback are added by the next start.
func TestMigrateV85CountsEachCheckOnce(t *testing.T) {
	exec := openMetricDB(t)
	now := time.Now()
	add := func(service string, n int) {
		for i := 0; i < n; i++ {
			exec(`INSERT INTO metrics(service_id, status, response_time, checked_at) VALUES (?, 'success', 10, ?)`, service, now.Add(-time.Duration(i)*25*time.Minute))
		}
	}
	counted := func() (n int) {
		t.Helper()
		if err := migrateV85(); err != nil {
			t.Fatal(err)
		}
		if err := DB.QueryRow(`SELECT SUM(checks) FROM metric_hours`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	add("a", 30)
	add("b", 5)
	exec(`DROP TABLE metric_hours`)
	if n := counted(); n != 35 {
		t.Fatalf("first start counted %d checks, want 35", n)
	}
	if n := counted(); n != 35 {
		t.Fatalf("restart left %d checks, want 35", n)
	}
	add("a", 7)
	if n := counted(); n != 42 {
		t.Fatalf("start after a rollback left %d checks, want 42", n)
	}
	exec(`DELETE FROM services WHERE id = 'a'`)
	if n := counted(); n != 5 {
		t.Fatalf("deleting a monitor left %d checks, want b's 5", n)
	}
}

func TestDeleteHoursBefore(t *testing.T) {
	openMetricDB(t)
	repo := NewMetricRepository()
	for _, days := range []int{1, 99, 101, 200} {
		if err := repo.Create(&models.Metric{ServiceID: "a", Status: models.CheckStatusSuccess, CheckedAt: time.Now().AddDate(0, 0, -days)}); err != nil {
			t.Fatal(err)
		}
	}
	if n, err := repo.DeleteHoursBefore(time.Now().Add(-MetricHoursRetention)); err != nil || n != 2 {
		t.Fatalf("deleted %d hours (%v), want 2", n, err)
	}
}

// stopAfter is a context that is canceled once it was checked steps times.
type stopAfter struct {
	context.Context
	steps int
}

func (c *stopAfter) Err() error {
	if c.steps--; c.steps < 0 {
		return context.Canceled
	}
	return nil
}

// deleteBefore finds rows that arrived late, commits at most a batch at a time, stops between two
// batches when canceled, and the next run deletes the rest.
func TestDeleteBeforeStopsAndResumes(t *testing.T) {
	exec := openMetricDB(t)
	now := time.Now()
	const old, fresh = 3*retentionBatch + 7, 2 * retentionScan
	exec(fmt.Sprintf(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < %d)
		INSERT INTO logs(service_id, level, message, created_at) SELECT 'x', 'info', 'm', CASE WHEN i <= %d OR i = %d THEN ? ELSE ? END FROM n`,
		old+fresh, old-1, old+fresh), now.AddDate(0, 0, -9), now)

	n, err := deleteBefore(&stopAfter{Context: context.Background(), steps: 2}, "logs", "created_at", now.AddDate(0, 0, -3))
	if !errors.Is(err, context.Canceled) || n != 2*retentionBatch {
		t.Fatalf("canceled run deleted %d (%v), want two batches", n, err)
	}
	if left := countRows(t, "logs"); left != old+fresh-int(n) {
		t.Fatalf("%d rows left after the canceled run, want %d", left, old+fresh-int(n))
	}

	rest, err := deleteBefore(context.Background(), "logs", "created_at", now.AddDate(0, 0, -3))
	if err != nil || rest+n != old {
		t.Fatalf("next run deleted %d (%v), want the remaining %d", rest, err, old-int(n))
	}
	if left := countRows(t, "logs"); left != fresh {
		t.Fatalf("%d rows left, want the %d fresh ones", left, fresh)
	}
}
