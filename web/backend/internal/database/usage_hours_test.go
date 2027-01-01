package database_test

import (
	"context"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// What is deleted by the minute must be there by the hour, whether or not anything counted it before.
func TestUsageHoursOutliveTheMeasurements(t *testing.T) {
	openTestDB(t)
	ctx := context.Background()
	day := time.Now().AddDate(0, 0, -20).Truncate(24 * time.Hour)
	agents, system, otel := database.NewAgentRepository(), database.NewSystemMetricRepository(), database.NewOtelMetricRepository()
	if err := agents.UpsertAgent(models.Agent{ID: "a", Name: "a", LastSeenAt: time.Now()}); err != nil {
		t.Fatal(err)
	}
	host := func(at time.Time, cpu float64) {
		t.Helper()
		net := cpu / 10
		if err := system.Create(&models.SystemMetric{HostID: "a", CPUUsage: cpu, MemUsage: 50, DiskUsage: 80, NetIn: &net, CreatedAt: at,
			Disks: []models.DiskUsage{{Mount: "/", Used: 80, Size: 100}, {Mount: "/data", Used: 20, Size: 100}}}); err != nil {
			t.Fatal(err)
		}
	}
	container := func(stream string, at time.Time, cpu float64) {
		t.Helper()
		if _, err := otel.CreateBatch([]models.OtelMetric{{AgentID: "a", ServiceName: "api", MetricName: "container.cpu.usage", MetricType: "gauge",
			StreamKey: stream, Value: cpu, TimeUnixNano: uint64(at.UnixNano()), CreatedAt: at}}); err != nil {
			t.Fatal(err)
		}
	}
	// Three measurements in one hour, one in the next: the average of both hours is that of the four.
	for i, cpu := range []float64{10, 10, 40} {
		host(day.Add(time.Duration(i)*20*time.Minute), cpu)
	}
	host(day.Add(time.Hour), 80)
	container("before the deploy", day, 1)
	container("after the deploy", day.Add(time.Hour), 3)

	due := func() {
		t.Helper()
		if _, err := system.DeleteOld(ctx, 7*24*time.Hour); err != nil {
			t.Fatal(err)
		}
		if _, err := otel.DeleteOlderThan(ctx, time.Now().AddDate(0, 0, -7)); err != nil {
			t.Fatal(err)
		}
	}
	due()
	if points, _, err := system.GetHistory("a", day, day.Add(3*time.Hour), time.Minute); err != nil || len(points) != 0 {
		t.Fatalf("measurements left = %v, %v", points, err)
	}
	// One that arrives after the others are gone does not take the place of its hour.
	host(day.Add(30*time.Minute), 99)
	due()

	points, summary, disks, err := system.GetLongHistory("a", day, day.Add(3*time.Hour), 3*time.Hour)
	if err != nil || len(points) != 1 {
		t.Fatalf("points = %+v, %v", points, err)
	}
	if p := points[0]; p.CPU != 35 || p.Max.CPU != 80 || p.DiskUsage != 80 || *p.NetIn != 3.5 || *p.Max.NetIn != 8 || p.NetOut != nil {
		t.Errorf("point = %+v, max %+v", p, p.Max)
	}
	if summary.CPU.Avg != 35 || summary.CPU.Max != 80 || summary.NetOut != nil {
		t.Errorf("summary = %+v", summary)
	}
	if d := disks["/data"]; len(disks) != 2 || len(d) != 1 || d[0].Average != 20 {
		t.Errorf("disks = %+v", disks)
	}
	points, _, _, _ = system.GetLongHistory("a", day, day.Add(3*time.Hour), time.Hour)
	if len(points) != 2 || points[0].CPU != 20 || points[1].CPU != 80 {
		t.Errorf("points of an hour each = %+v", points)
	}
	usage, err := otel.ContainerLongUsage("a", "api", day, day.Add(3*time.Hour), 3*time.Hour)
	if err != nil || len(usage.CPU) != 1 || usage.CPU[0][1] != 2 || usage.CPU[0][2] != 3 || len(usage.Memory) != 0 {
		t.Errorf("container = %+v, %v: a deploy goes on in the same line", usage, err)
	}

	count := func() (n int) {
		t.Helper()
		if err := database.DB.QueryRow(`SELECT COUNT(*) FROM hour_values`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	before := count()
	if n, err := database.DeleteUsageHours(ctx, day.Add(time.Hour)); err != nil || n == 0 || count() != before-int(n) {
		t.Errorf("deleted %d of %d, %v", n, before, err)
	}
	if err := agents.DeactivateAgent("a"); err != nil {
		t.Fatal(err)
	}
	if _, err := database.DeleteUsageHours(ctx, day); err != nil || count() != 0 {
		t.Errorf("%d hours left of a removed server, %v", count(), err)
	}
}
