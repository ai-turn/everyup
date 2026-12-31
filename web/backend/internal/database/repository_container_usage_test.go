package database_test

import (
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

// Until V94 the Docker Collector's container.cpu.throttled counted as the app's metrics having arrived.
func TestMigrateV94_ForgetsReceiptsOfTheCollectorsOwnMetrics(t *testing.T) {
	path := t.TempDir() + "/v94.db"
	if err := database.Connect(path); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { database.Close() })
	receipts := &database.ConnectionSetupRepository{}
	var rows []models.OtelMetric
	for name, metrics := range map[string][]string{
		"collector-only": {"container.cpu.throttled", "container.cpu.usage"},
		"app":            {"container.cpu.throttled", "http.server.duration"},
		"app-expired":    {}, // its points are past their retention
	} {
		if err := receipts.Record("agent", "a", name, "metrics"); err != nil {
			t.Fatal(err)
		}
		for _, metric := range metrics {
			rows = append(rows, models.OtelMetric{AgentID: "a", ServiceName: name, MetricName: metric, MetricType: "gauge", CreatedAt: time.Now().UTC()})
		}
	}
	if _, err := database.NewOtelMetricRepository().CreateBatch(rows); err != nil {
		t.Fatal(err)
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
