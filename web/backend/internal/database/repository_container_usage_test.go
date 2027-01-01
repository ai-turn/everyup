package database_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

func TestContainerUsageLines(t *testing.T) {
	openTestDB(t)
	now := time.Now().UTC()
	agents := database.NewAgentRepository()
	if err := agents.UpsertAgent(models.Agent{ID: "a", Name: "a", LastSeenAt: now}); err != nil {
		t.Fatal(err)
	}
	if err := agents.UpsertServices("a", now, []models.AgentService{{Key: "api", Name: "api"}, {Key: "db", Name: "db"}, {Key: "old", Name: "old"}}); err != nil {
		t.Fatal(err)
	}
	point := func(agent, name, metric string, ago time.Duration, value float64) models.OtelMetric {
		at := now.Add(-ago)
		return models.OtelMetric{AgentID: agent, ServiceName: name, MetricName: metric, MetricType: "gauge", Value: value, TimeUnixNano: uint64(at.UnixNano()), CreatedAt: at}
	}
	repo := database.NewOtelMetricRepository()
	if _, err := repo.CreateBatch([]models.OtelMetric{
		point("a", "api", "container.cpu.usage", 7*time.Hour, 9),   // before the line
		point("a", "api", "container.cpu.usage", 4*time.Minute, 2), // the highest of the last step
		point("a", "api", "container.cpu.usage", time.Minute, 1),
		point("a", "api", "container.cpu.throttled", time.Minute, 50),
		point("a", "db", "container.memory.usage", 30*time.Minute, 100), // stopped since
		point("b", "db", "container.memory.usage", time.Minute, 7),      // another Collector's
	}); err != nil {
		t.Fatal(err)
	}
	lines, err := repo.ContainerUsageLines("a", now.Add(-6*time.Hour), now)
	if err != nil || len(lines) != 2 {
		t.Fatalf("lines = %+v, %v; want api and db", lines, err)
	}
	api, db := lines[0], lines[1]
	if api.Memory != nil || *api.CPU.Now != 1 || *api.CPU.Values[71] != 2 || api.CPU.Values[70] != nil {
		t.Errorf("api = %+v", api.CPU)
	}
	if db.CPU != nil || db.Memory.Now != nil || *db.Memory.Values[65] != 100 {
		t.Errorf("db = %+v: a container without a recent sample has a line but no value now", db.Memory)
	}
}

func TestContainerUsageWindow(t *testing.T) {
	openTestDB(t)
	hour := time.Now().UTC().Truncate(time.Hour).Add(-5 * time.Hour)
	agents := database.NewAgentRepository()
	if err := agents.UpsertAgent(models.Agent{ID: "a", Name: "a", LastSeenAt: hour}); err != nil {
		t.Fatal(err)
	}
	if err := agents.UpsertServices("a", hour, []models.AgentService{{Key: "api", Name: "api"}, {Key: "db", Name: "db"}}); err != nil {
		t.Fatal(err)
	}
	point := func(name, metric, image string, minute int, value float64) models.OtelMetric {
		at := hour.Add(time.Duration(minute) * time.Minute)
		return models.OtelMetric{AgentID: "a", ServiceName: name, MetricName: metric, MetricType: "gauge", Attributes: json.RawMessage(image), Value: value, TimeUnixNano: uint64(at.UnixNano()), CreatedAt: at}
	}
	repo := database.NewOtelMetricRepository()
	if _, err := repo.CreateBatch([]models.OtelMetric{
		point("api", "container.cpu.usage", `{"v":"1"}`, 0, 1),
		point("api", "container.cpu.usage", `{"v":"1"}`, 11, 3),
		point("api", "container.cpu.usage", `{"v":"2"}`, 12, 5), // made again: another series
		point("api", "container.cpu.usage", `{"v":"2"}`, 59, 90),
		point("api", "container.memory.usage", "", 1, 100),
		point("db", "container.cpu.usage", "", 59, 7), // only after the window
	}); err != nil {
		t.Fatal(err)
	}
	read := func(from, to time.Time, step time.Duration, hourly bool) []*database.ContainerUsageLine {
		t.Helper()
		lines, err := repo.ContainerUsageWindow("a", from, to, step, hourly)
		if err != nil {
			t.Fatal(err)
		}
		return lines
	}
	lines := read(hour, hour.Add(30*time.Minute), 10*time.Minute, false)
	if len(lines) != 1 || lines[0].ServiceName != "api" {
		t.Fatalf("lines = %+v, want api alone", lines)
	}
	cpu := lines[0].CPU
	if cpu.Now != nil || cpu.Avg != 3 || cpu.Max != 5 || *cpu.Values[0] != 1 || *cpu.Values[1] != 5 || cpu.Values[2] != nil {
		t.Errorf("cpu = %+v %+v: want the average and the highest of both series", cpu, cpu.UsageSummary)
	}
	if memory := lines[0].Memory; memory == nil || memory.Avg != 100 {
		t.Errorf("memory = %+v", memory)
	}

	if err := database.CountUsageHoursForTest(hour, hour.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	lines = read(hour.Add(20*time.Minute), hour.Add(3*time.Hour), time.Hour, true)
	if len(lines) != 2 || lines[0].CPU.Avg != 24.75 || *lines[0].CPU.Values[0] != 90 || lines[1].CPU.Max != 7 {
		t.Errorf("from the hours = %+v, want the whole hour the window starts in", lines)
	}
}

// Until V95 the Docker Collector's container.cpu.throttled counted as the app's metrics having arrived.
func TestMigrateV95_ForgetsReceiptsOfTheCollectorsOwnMetrics(t *testing.T) {
	path := t.TempDir() + "/v95.db"
	if err := database.Connect(path); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })
	receipts := &database.ConnectionSetupRepository{}
	if err := database.MigrateV37ForTest(); err != nil { // the table as an older version left it
		t.Fatal(err)
	}
	for name, metrics := range map[string][]string{
		"collector-only": {"container.cpu.throttled", "container.cpu.usage"},
		"app":            {"container.cpu.throttled", "http.server.duration"},
		"app-expired":    {}, // its points are past their retention
	} {
		if err := receipts.Record("agent", "a", name, "metrics"); err != nil {
			t.Fatal(err)
		}
		for _, metric := range metrics {
			if _, err := database.DB.Exec(`INSERT INTO otel_metrics (agent_id, service_name, metric_name, metric_type, created_at) VALUES ('a', ?, ?, 'gauge', ?)`, name, metric, time.Now().UTC()); err != nil {
				t.Fatal(err)
			}
		}
	}
	database.Close()
	if err := database.Connect(path); err != nil {
		t.Fatal(err)
	}
	left, err := receipts.Receipts("agent", "a")
	if err != nil || len(left) != 2 || left[0].ServiceName != "app" || left[1].ServiceName != "app-expired" {
		t.Fatalf("receipts = %+v, %v; want app and app-expired", left, err)
	}
}
