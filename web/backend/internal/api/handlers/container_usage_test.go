package handlers_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/aiturn/everyup/internal/database"
	"github.com/aiturn/everyup/internal/models"
	collectormetricspb "go.opentelemetry.io/proto/otlp/collector/metrics/v1"
	commonpb "go.opentelemetry.io/proto/otlp/common/v1"
	metricspb "go.opentelemetry.io/proto/otlp/metrics/v1"
	resourcepb "go.opentelemetry.io/proto/otlp/resource/v1"
)

// The Docker Collector sends CPU and memory of every container. They show in the container's metrics, but
// say nothing about its app: neither its metric on the card nor that the app's own metrics arrive.
func TestContainerUsageIsNotTheAppsMetric(t *testing.T) {
	ts := setupTestServer(t)
	auth := authHeader(ts.setupAdmin(t, "admin", "testpass123"))
	_, created := ts.doRequest(t, "POST", "/api/v1/agents", map[string]string{"name": "docker-host"}, auth...)
	var agent struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(created.Data, &agent); err != nil {
		t.Fatal(err)
	}
	key := revealAgentAPIKey(t, ts, agent.ID, auth...)

	sync := func(limits map[string]any) models.AgentService {
		t.Helper()
		service := map[string]any{"key": "shop:api", "name": "shop/api", "checkType": "docker", "healthy": true, "seen": true}
		for name, value := range limits {
			service[name] = value
		}
		response, _ := ts.doRequest(t, "POST", "/api/v1/agents/"+agent.ID+"/services", map[string]any{
			"observedAt": time.Now(), "services": []any{service},
		}, authHeader(key)...)
		if response.StatusCode != 204 {
			t.Fatalf("sync: %d", response.StatusCode)
		}
		_, listed := ts.doRequest(t, "GET", "/api/v1/agents/services/all", nil, auth...)
		var services []models.AgentService
		if err := json.Unmarshal(listed.Data, &services); err != nil || len(services) != 1 {
			t.Fatalf("services = %s, %v", listed.Data, err)
		}
		return services[0]
	}
	if got := sync(map[string]any{"cpuLimit": 1.5, "memoryLimit": 536870912}); got.CPULimit != 1.5 || got.MemoryLimit != 536870912 {
		t.Fatalf("limits = %+v", got)
	}
	if got := sync(nil); got.CPULimit != 0 || got.MemoryLimit != 0 { // an older Collector, or a limit taken off
		t.Fatalf("limits = %+v, want none", got)
	}

	send := func(names ...string) {
		var metrics []*metricspb.Metric
		for _, name := range names {
			metrics = append(metrics, &metricspb.Metric{Name: name, Data: &metricspb.Metric_Gauge{Gauge: &metricspb.Gauge{DataPoints: []*metricspb.NumberDataPoint{{
				TimeUnixNano: uint64(time.Now().UnixNano()), Value: &metricspb.NumberDataPoint_AsDouble{AsDouble: 0.5},
			}}}}})
		}
		postOTLP(t, ts, "/api/v1/otlp/v1/metrics", key, &collectormetricspb.ExportMetricsServiceRequest{ResourceMetrics: []*metricspb.ResourceMetrics{{
			Resource:     &resourcepb.Resource{Attributes: []*commonpb.KeyValue{{Key: "service.name", Value: stringValue("shop/api")}}},
			ScopeMetrics: []*metricspb.ScopeMetrics{{Metrics: metrics}},
		}}})
	}
	read := func() (representative []models.OtelServiceMetric, received bool) {
		t.Helper()
		_, result := ts.doRequest(t, "GET", "/api/v1/agents/"+agent.ID+"/service-metrics", nil, auth...)
		if err := json.Unmarshal(result.Data, &representative); err != nil {
			t.Fatal(err)
		}
		receipts, err := (&database.ConnectionSetupRepository{}).Receipts("agent", agent.ID)
		if err != nil {
			t.Fatal(err)
		}
		for _, receipt := range receipts {
			received = received || receipt.Signal == "metrics"
		}
		return representative, received
	}

	send("container.cpu.usage", "container.memory.usage")
	if representative, received := read(); len(representative) != 0 || received {
		t.Fatalf("usage alone: representative %+v, app metrics received %v", representative, received)
	}
	names, err := database.NewOtelMetricRepository().ListNames(&models.OtelMetricFilter{AgentID: agent.ID, ServiceName: "shop/api"})
	if err != nil || len(names) != 2 {
		t.Fatalf("the container's metrics = %+v, %v", names, err)
	}
	send("container.memory.usage", "process.cpu.utilization")
	if representative, received := read(); len(representative) != 1 || representative[0].MetricName != "process.cpu.utilization" || !received {
		t.Fatalf("with an app metric: representative %+v, received %v", representative, received)
	}
}
