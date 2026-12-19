package handlers_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
)

// The catalog also lists Docker container metrics with the same health scan,
// so the server list can flag a Docker server's metrics tab.
func TestMetricCatalogIncludesContainerMetricsAndTheirBreach(t *testing.T) {
	ts := setupTestServer(t)
	token := ts.setupAdmin(t, "admin", "testpass123")
	auth := authHeader(token)
	_, agentCreated := ts.doRequest(t, "POST", "/api/v1/agents", map[string]string{"name": "docker"}, auth...)
	var agent struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(agentCreated.Data, &agent); err != nil {
		t.Fatal(err)
	}
	if err := database.NewAgentRepository().UpsertServices(agent.ID, time.Now(), []models.AgentService{
		{AgentID: agent.ID, Key: "shop:notify", Name: "notify", CheckType: "http", Endpoint: "http://x"},
		{AgentID: agent.ID, Key: "shop:quiet", Name: "quiet", CheckType: "http", Endpoint: "http://y"},
	}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Second)
	if _, err := database.NewOtelMetricRepository().CreateBatch([]models.OtelMetric{
		{AgentID: agent.ID, ServiceName: "notify", MetricName: "queue.depth", MetricType: "gauge", Value: 260, CreatedAt: now},
		{AgentID: agent.ID, ServiceName: "notify", MetricName: "jobs.done", MetricType: "gauge", Value: 1, CreatedAt: now},
		// A container the Collector no longer reports is not in the catalog.
		{AgentID: agent.ID, ServiceName: "gone", MetricName: "queue.depth", MetricType: "gauge", Value: 999, CreatedAt: now},
	}); err != nil {
		t.Fatal(err)
	}
	if _, rule := ts.doRequest(t, "POST", "/api/v1/alert-rules", map[string]interface{}{
		"name": "queue backlog", "type": "service", "agentId": agent.ID, "serviceKey": "shop:notify", "metric": "otel_metric",
		"metricName": "queue.depth", "operator": "gt", "threshold": 200,
	}, auth...); !rule.Success {
		t.Fatalf("create rule: %+v", rule.Error)
	}

	_, result := ts.doRequest(t, "GET", "/api/v1/observed-services/metric-catalog", nil, auth...)
	if !result.Success {
		t.Fatalf("catalog failed: %+v", result.Error)
	}
	var names []models.ObservedServiceMetricName
	if err := json.Unmarshal(result.Data, &names); err != nil {
		t.Fatal(err)
	}
	seen := map[string]models.ObservedServiceMetricName{}
	for _, name := range names {
		if name.ServiceID != "" || name.AgentID != agent.ID {
			t.Fatalf("container metric scope=%+v, want agent %s and no service id", name, agent.ID)
		}
		seen[name.ServiceKey+":"+name.MetricName] = name
	}
	if len(names) != 2 {
		t.Fatalf("catalog=%+v, want the two metrics of the reported container", names)
	}
	if got := seen["shop:notify:queue.depth"]; !got.Breached {
		t.Fatalf("container metric over its rule not flagged: %+v", got)
	}
	if got := seen["shop:notify:jobs.done"]; got.Breached || got.MetricName == "" {
		t.Fatalf("other container metric missing or flagged: %+v", got)
	}
}
