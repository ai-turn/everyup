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
// say nothing about its app: they do not mean that the app sends metrics.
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
		if response.StatusCode >= 300 {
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
	get := func(path string, out any) {
		t.Helper()
		_, result := ts.doRequest(t, "GET", "/api/v1/agents/"+agent.ID+path, nil, auth...)
		if err := json.Unmarshal(result.Data, out); err != nil {
			t.Fatalf("%s: %v", path, err)
		}
	}
	appMetrics := func() (containers []string, received bool) {
		t.Helper()
		get("/metric-containers", &containers)
		receipts, err := (&database.ConnectionSetupRepository{}).Receipts("agent", agent.ID)
		if err != nil {
			t.Fatal(err)
		}
		for _, receipt := range receipts {
			received = received || receipt.Signal == "metrics"
		}
		return containers, received
	}

	send("container.cpu.usage", "container.memory.usage", "container.cpu.throttled")
	if containers, received := appMetrics(); len(containers) != 0 || received {
		t.Fatalf("the Collector's own metrics alone: containers %v, app metrics received %v", containers, received)
	}
	names, err := database.NewOtelMetricRepository().ListNames(&models.OtelMetricFilter{AgentID: agent.ID, ServiceName: "shop/api"})
	if err != nil || len(names) != 3 {
		t.Fatalf("the container's metrics = %+v, %v", names, err)
	}

	if err := database.NewAgentRepository().UpdateCapabilityReport(agent.ID, models.CapabilityReport{CheckedAt: time.Now(), Host: models.HostCompatibility{CPUCores: 8, MemoryTotal: 16 << 30}}); err != nil {
		t.Fatal(err)
	}
	var list struct {
		Cores       int                           `json:"cores"`
		MemoryTotal int64                         `json:"memoryTotal"`
		Containers  []database.ContainerUsageLine `json:"containers"`
		From        int64                         `json:"from"`
		StepSeconds int                           `json:"stepSeconds"`
	}
	get("/container-usage", &list)
	lines := list.Containers
	if list.Cores != 8 || list.MemoryTotal != 16<<30 {
		t.Fatalf("host = %d cores, %d bytes", list.Cores, list.MemoryTotal)
	}
	if len(lines) != 1 || lines[0].ServiceName != "shop/api" || lines[0].CPU == nil || lines[0].CPU.Now == nil || *lines[0].CPU.Now != 0.5 ||
		len(lines[0].CPU.Values) != 72 || lines[0].CPU.Values[0] != nil || *lines[0].Memory.Values[71] != 0.5 {
		t.Fatalf("usage lines = %+v", lines)
	}
	get("/container-usage?range=1h", &list)
	if line := list.Containers[0].CPU; line.Now == nil || *line.Now != 0.5 || line.UsageSummary == nil || line.Avg != 0.5 {
		t.Fatalf("usage of a window that ends now = %+v", line)
	}
	if start := time.Since(time.UnixMilli(list.From)); list.StepSeconds != 180 || start < time.Hour-time.Second || start > time.Hour+time.Minute {
		t.Fatalf("the steps are %d s from %v ago", list.StepSeconds, start)
	}
	var health models.OtelMetricHealth
	if get("/services/shop:api/otel-metrics/health", &health); health.Cores != 8 {
		t.Fatalf("cores = %d, want those of the host", health.Cores)
	}
	if response, _ := ts.doRequest(t, "GET", "/api/v1/agents/"+agent.ID+"/container-usage?from=yesterday", nil, auth...); response.StatusCode != 400 {
		t.Fatalf("a window that cannot be read: %d", response.StatusCode)
	}
	var usage database.ContainerUsage
	get("/services/shop:api/usage?range=1h", &usage)
	if len(usage.CPU) != 1 || len(usage.Memory) != 1 || usage.CPU[0][1] != 0.5 || time.Since(time.UnixMilli(int64(usage.CPU[0][0]))) > time.Minute {
		t.Fatalf("usage = %+v", usage)
	}

	send("container.memory.usage", "process.cpu.utilization")
	if containers, received := appMetrics(); len(containers) != 1 || containers[0] != "shop/api" || !received {
		t.Fatalf("with an app metric: containers %v, received %v", containers, received)
	}
}
