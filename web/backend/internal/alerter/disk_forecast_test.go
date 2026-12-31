package alerter

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

const testGB = float64(1 << 30)

// diskRig lets time pass on the disks of agent-a, a report every five minutes, with "full within 24 hours" on.
type diskRig struct {
	t     *testing.T
	e     *RuleEvaluator
	sent  chan Notification
	start time.Time
}

// usage is the used and total size in GB of each mount at an offset from the start; nil is no report.
type usage func(at time.Duration) map[string][2]float64

func newDiskRig(t *testing.T) *diskRig {
	t.Helper()
	maintenanceFixture(t)
	exec(t, `UPDATE alert_rules SET is_enabled = 1 WHERE id = 'preset-disk-forecast'`)
	r := &diskRig{t: t, e: NewRuleEvaluator(NewManager(), 5), sent: make(chan Notification, 100), start: time.Now().Truncate(10 * time.Minute).Add(-72 * time.Hour)}
	r.e.dispatch = func(n Notification, _ []string) { r.sent <- n }
	return r
}

func (r *diskRig) run(from, to time.Duration, disks usage) {
	r.t.Helper()
	for at := from; at < to; at += 5 * time.Minute {
		now := disks(at)
		if now == nil {
			continue
		}
		m := &models.SystemMetric{HostID: "agent-a", CreatedAt: r.start.Add(at)}
		for mount, d := range now {
			m.Disks = append(m.Disks, models.DiskUsage{Mount: mount, Used: d[0] * testGB, Size: d[1] * testGB})
		}
		if err := database.NewSystemMetricRepository().Create(m); err != nil {
			r.t.Fatal(err)
		}
		r.e.EvaluateAgent("agent-a", "agent-a", m)
	}
}

// said is what was sent since the last call.
func (r *diskRig) said() (alerts, recoveries []Notification) {
	for {
		select {
		case n := <-r.sent:
			if n.Recovered {
				recoveries = append(recoveries, n)
			} else {
				alerts = append(alerts, n)
			}
		case <-time.After(30 * time.Millisecond):
			return alerts, recoveries
		}
	}
}

func one(mount string, used func(h float64) float64) usage {
	return func(at time.Duration) map[string][2]float64 {
		return map[string][2]float64{mount: {used(at.Hours()), 100}}
	}
}

func TestDiskForecast_AsTimePasses(t *testing.T) {
	growing := func(h float64) float64 { return math.Min(100, 70+2*h) }
	for _, tc := range []struct {
		name               string
		hours              float64
		disks              usage
		alerts, recoveries int
		title              string
	}{
		{"grows until it is full and stays full", 40, one("/data", growing), 1, 0, "[경고] srv-a: /data 디스크가 약 14시간 뒤 가득 찹니다"},
		{"grows 10% in an hour and stops", 24, one("/", func(h float64) float64 { return 65 + 10*math.Min(1, math.Max(0, h-8)) }), 0, 0, ""},
		{"the same at the start", 24, one("/", func(h float64) float64 { return 65 + 10*math.Min(1, h) }), 0, 0, ""},
		{"grows 1% a day", 60, one("/", func(h float64) float64 { return 80 + h/24 }), 0, 0, ""},
		{"files are deleted", 30, one("/data", func(h float64) float64 {
			if h >= 8 {
				return 40
			}
			return growing(h)
		}), 1, 1, ""},
		{"grows, then stops at 80%", 30, one("/data", func(h float64) float64 { return math.Min(80, growing(h)) }), 1, 1, ""},
		{"only the emptier disk grows", 10, func(at time.Duration) map[string][2]float64 {
			return map[string][2]float64{"/": {85, 100}, "/data": {62 + 3*at.Hours(), 100}}
		}, 1, 0, "[경고] srv-a: /data 디스크가 약 11시간 뒤 가득 찹니다"},
		{"below 60%", 5, one("/", func(h float64) float64 { return 40 + 3*h }), 0, 0, ""},
		{"nothing for two hours, steady before and after", 12, func(at time.Duration) map[string][2]float64 {
			if at >= 4*time.Hour && at < 6*time.Hour {
				return nil
			}
			return map[string][2]float64{"/": {75, 100}}
		}, 0, 0, ""},
		{"nothing for two hours while it was filled in one go", 16, func(at time.Duration) map[string][2]float64 {
			switch {
			case at < 4*time.Hour:
				return map[string][2]float64{"/": {70, 100}}
			case at < 6*time.Hour:
				return nil
			}
			return map[string][2]float64{"/": {85, 100}}
		}, 0, 0, ""},
		{"nothing for two hours during an alert", 12, func(at time.Duration) map[string][2]float64 {
			if at >= 4*time.Hour && at < 6*time.Hour {
				return nil
			}
			return map[string][2]float64{"/": {growing(at.Hours()), 100}}
		}, 1, 0, ""},
		{"the disk is made twice as large", 40, func(at time.Duration) map[string][2]float64 {
			used, size := 70+math.Min(at.Hours(), 10)*2, 100.0
			if at >= 10*time.Hour {
				size = 200
			}
			return map[string][2]float64{"/data": {used, size}}
		}, 1, 1, ""},
		{"a server that reports one disk without a name", 3, one("", growing), 1, 0, "[경고] srv-a: 디스크가 약 14시간 뒤 가득 찹니다"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := newDiskRig(t)
			r.run(0, time.Duration(tc.hours*float64(time.Hour)), tc.disks)
			alerts, recoveries := r.said()
			if len(alerts) != tc.alerts || len(recoveries) != tc.recoveries {
				t.Fatalf("alerts %+v, recoveries %+v, want %d and %d", alerts, recoveries, tc.alerts, tc.recoveries)
			}
			for _, n := range append(alerts, recoveries...) {
				if _, err := json.Marshal(buildWebhookPayload(n)); err != nil {
					t.Errorf("webhook: %v", err)
				}
			}
			if tc.title != "" && plainTitle(alerts[0]) != tc.title {
				t.Errorf("title %q, want %q", plainTitle(alerts[0]), tc.title)
			}
			if want := tc.alerts - tc.recoveries; openBreaches(t) != want {
				t.Errorf("%d open breaches, want %d", openBreaches(t), want)
			}
		})
	}
}

// Logs that are written and deleted in turn: whatever the period up to the six hours looked at, once one turn was seen.
func TestDiskForecast_SawtoothIsNotGrowth(t *testing.T) {
	for _, period := range []float64{0.5, 1, 1.5, 2, 3, 3.5, 4, 5, 5.5} {
		for _, phase := range []float64{0, 0.3, 0.7} {
			r := newDiskRig(t)
			saw := one("/", func(h float64) float64 { return 62 + 30*math.Mod(h/period+phase, 1) })
			exec(t, `UPDATE alert_rules SET is_enabled = 0`)
			r.run(0, 7*time.Hour, saw)
			exec(t, `UPDATE alert_rules SET is_enabled = 1 WHERE id = 'preset-disk-forecast'`)
			r.run(7*time.Hour, 40*time.Hour, saw)
			if alerts, recoveries := r.said(); len(alerts)+len(recoveries) != 0 {
				t.Errorf("every %gh from %g: %d alerts, %d recoveries, first %q", period, phase, len(alerts), len(recoveries), alerts[0].Headline)
			}
		}
	}
}

// A rate that wavers around the limit alerts once.
func TestDiskForecast_NoFlappingAtTheLimit(t *testing.T) {
	r := newDiskRig(t)
	r.run(0, 20*time.Hour, one("/", func(h float64) float64 { return 65 + 1.2*h + 0.4*math.Sin(h*2) }))
	if alerts, recoveries := r.said(); len(alerts) != 1 || len(recoveries) != 0 {
		t.Fatalf("%d alerts, %d recoveries, want 1 and 0", len(alerts), len(recoveries))
	}
}

func TestDiskForecast_RestartMaintenanceAndUnmount(t *testing.T) {
	grow := one("/data", func(h float64) float64 { return 70 + 2*h })

	t.Run("restart", func(t *testing.T) {
		r := newDiskRig(t)
		r.run(0, 3*time.Hour, grow)
		again := NewRuleEvaluator(NewManager(), 5)
		again.dispatch = r.e.dispatch
		r.e = again
		r.run(3*time.Hour, 5*time.Hour, grow)
		if alerts, recoveries := r.said(); len(alerts) != 1 || len(recoveries) != 0 {
			t.Fatalf("%d alerts, %d recoveries, want 1 and 0", len(alerts), len(recoveries))
		}
	})

	t.Run("maintenance", func(t *testing.T) {
		maintenance, end := maintenanceFixture(t)
		exec(t, `UPDATE alert_rules SET is_enabled = 1 WHERE id = 'preset-disk-forecast'`)
		r := &diskRig{t: t, e: NewRuleEvaluator(NewManager(), 5), sent: make(chan Notification, 100), start: time.Now().Truncate(10 * time.Minute).Add(-72 * time.Hour)}
		r.e.dispatch = func(n Notification, _ []string) { r.sent <- n }
		maintenance()
		r.run(0, 3*time.Hour, grow)
		if alerts, _ := r.said(); len(alerts) != 0 || openBreaches(t) != 1 {
			t.Fatalf("during maintenance: %d alerts, %d open, want 0 and 1", len(alerts), openBreaches(t))
		}
		end()
		r.run(3*time.Hour, 5*time.Hour, grow)
		if alerts, _ := r.said(); len(alerts) != 1 || openBreaches(t) != 1 {
			t.Fatalf("after maintenance: %d alerts, %d open, want 1 and 1", len(alerts), openBreaches(t))
		}
	})

	t.Run("unmounted", func(t *testing.T) {
		r := newDiskRig(t)
		r.run(0, 3*time.Hour, grow)
		r.e.closeOrphans(time.Now())
		if openBreaches(t) != 1 {
			t.Fatal("closed the breach of a disk that is still there")
		}
		r.run(3*time.Hour, 5*time.Hour, one("/", func(float64) float64 { return 30 }))
		r.e.closeOrphans(time.Now())
		if alerts, recoveries := r.said(); len(alerts) != 1 || len(recoveries) != 0 || openBreaches(t) != 0 {
			t.Fatalf("%d alerts, %d recoveries, %d open, want 1, 0 and 0", len(alerts), len(recoveries), openBreaches(t))
		}
	})
}

func TestDiskForecast_SaysWhatHappens(t *testing.T) {
	r := newDiskRig(t)
	r.start = time.Now().Truncate(10 * time.Minute).Add(-3 * time.Hour)
	r.run(0, 3*time.Hour, one("/data", func(h float64) float64 { return 80 + 2.4*h }))
	alerts, _ := r.said()
	if len(alerts) != 1 {
		t.Fatalf("%d alerts, want 1", len(alerts))
	}
	n := alerts[0]
	if n.Headline != "/data 디스크가 약 7시간 뒤 가득 찹니다" || n.Message != "현재 사용률은 83.6%이고, 시간당 2.4GB씩 늘고 있습니다" ||
		n.Criterion != "가득 찰 때까지 24시간 이하" || n.HostID != "agent-a" || !strings.HasPrefix(n.AckID, "b-") {
		t.Errorf("alert %+v", n)
	}
	soon, err := SoonFullDisks("agent-a", time.Now())
	if err != nil || len(soon) != 1 || soon[0].Mount != "/data" || math.Abs(soon[0].HoursLeft-5.4) > 0.3 {
		t.Errorf("soon full %+v, %v", soon, err)
	}
}

// Ten servers with three disks each.
func BenchmarkDiskForecast(b *testing.B) {
	if err := database.Connect(b.TempDir() + "/everyup.db"); err != nil {
		b.Fatal(err)
	}
	defer database.Close()
	if _, err := database.DB.Exec(`UPDATE alert_rules SET is_enabled = 1 WHERE id = 'preset-disk-forecast'`); err != nil {
		b.Fatal(err)
	}
	size := func() (n int) {
		database.DB.QueryRow(`SELECT SUM(pgsize) FROM dbstat WHERE name = 'disk_usage'`).Scan(&n)
		return n
	}
	now := time.Now().Truncate(database.DiskSampleInterval)
	metric := func(host int, at time.Time) *models.SystemMetric {
		used := 70*testGB + at.Sub(now).Hours()*testGB/10
		m := &models.SystemMetric{HostID: "6f1c1f0e-5a0b-4b53-9d0e-00000000000" + string(rune('0'+host)), CreatedAt: at}
		for _, mount := range []string{"/", "/data", "/var/lib/docker"} {
			m.Disks = append(m.Disks, models.DiskUsage{Mount: mount, Used: used, Size: 100 * testGB})
		}
		return m
	}
	for at := now.Add(-24 * time.Hour); at.Before(now); at = at.Add(database.DiskSampleInterval) {
		for host := 0; host < 10; host++ {
			if err := database.NewSystemMetricRepository().Create(metric(host, at)); err != nil {
				b.Fatal(err)
			}
		}
	}
	e := NewRuleEvaluator(NewManager(), 5)
	e.dispatch = func(Notification, []string) {}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		clear(e.forecastSlot)
		for host := 0; host < 10; host++ {
			m := metric(host, now)
			e.EvaluateAgent(m.HostID, "host", m)
		}
	}
	b.ReportMetric(float64(size())/1024, "KB/day")
}
